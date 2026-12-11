/**
 * How the backend is started, over `RuntimeAdminPort` and the host's hold on the executor: its config
 * file, MCP and log levels, the log, a database backup, and restarting it. Part of `RuntimeStore` —
 * see `../RuntimeStore.ts`.
 *
 * Not a runtime call: these are arguments the executor read once, at startup, so changing one is
 * always "write it down, then start over". `executorRestartPending` is what turns that from a
 * setting that silently does nothing into one that says what it is waiting for.
 */
import type { ExecutorConfig, RuntimeAdminPort } from '@we/backend-shared';
import type { ReactivityPort } from '@we/reactivity';

import { distinctSignal } from '../../distinctSignal';
import type { ExecutorSettings, PlatformAdapter } from '../../platform/types';
import type { RuntimeStore } from '../RuntimeStore';
import type { RuntimeCalls } from './calls';

/** One key of the backend's config file, ready for a settings row. */
export interface ExecutorConfigRow {
  /** The key, so a row keeps its place while its value changes. */
  id: string;
  key: string;
  value: string;
  kind: 'boolean' | 'number' | 'text' | 'fixed';
  /** A true/false key's choice: `default` while the file leaves it to the executor. */
  choice: 'default' | 'on' | 'off';
  editable: boolean;
  note: string;
}

/**
 * Keys the executor accepts only as a pair, set or unset in one write: the public address of its own
 * SFU service and where that service listens. Each names the other.
 */
const PAIRED_KEYS: Readonly<Record<string, string>> = {
  sfu_service_public_url: 'sfu_service_listen',
  sfu_service_listen: 'sfu_service_public_url',
};

/**
 * What the config file holds, as the rows the settings page draws. A row's control comes from the
 * key's type, not its value, so a key the file leaves to its default — or one just cleared — keeps
 * its control, empty, and can be set.
 *
 * `onThisMachine` false is a server reached by its address: a key only its own machine may write
 * (paths, listeners, ports) is shown, and not offered.
 *
 * `held` is what was typed into a paired key and is not in the file yet: its row shows it, and says
 * what it waits for. `pairSaving` is a write of the pair in flight: until it ends, neither row takes
 * an edit, so nothing typed meanwhile can be lost or undone by it.
 */
export function executorConfigRows(
  config: ExecutorConfig | null,
  onThisMachine = true,
  held: Readonly<Record<string, unknown>> = {},
  pairSaving = false,
): ExecutorConfigRow[] {
  return (config?.entries ?? []).map((entry) => {
    const isHeld = entry.key in held;
    const value = isHeld ? held[entry.key] : entry.value;
    const partner = PAIRED_KEYS[entry.key];
    const saving = pairSaving && partner !== undefined;
    const kind: ExecutorConfigRow['kind'] = entry.kind === 'object' ? 'fixed' : entry.kind;
    const machineOnly = entry.writableFrom === 'this-machine';
    // Every field is optional in the executor's file, so `null` is unset too.
    const shown =
      value == null
        ? kind === 'fixed'
          ? 'Default'
          : ''
        : typeof value === 'string'
          ? value
          : typeof value === 'number' || typeof value === 'boolean'
            ? `${value}`
            : JSON.stringify(value);
    return {
      id: entry.key,
      key: entry.key,
      value: shown,
      kind,
      choice: value == null ? 'default' : value === true ? 'on' : 'off',
      editable: !entry.pinned && !saving && kind !== 'fixed' && (onThisMachine || !machineOnly),
      note: entry.pinned
        ? 'Set automatically'
        : saving
          ? 'Saving…'
          : isHeld
            ? partner in held
              ? 'Not saved'
              : `Saves once ${partner} is set`
            : machineOnly
              ? onThisMachine
                ? "Can't be changed remotely"
                : 'Only on the host'
              : '',
    };
  });
}

/** The runtime store's members this part provides. */
export type ExecutorAdmin = Pick<
  RuntimeStore,
  | 'canConfigureExecutor'
  | 'executorOnServer'
  | 'canBackUp'
  | 'logLevels'
  | 'backupStatus'
  | 'mcpEnabled'
  | 'mcpPort'
  | 'executorRestartPending'
  | 'executorConfigFile'
  | 'executorConfigRows'
  | 'executorLogTail'
  | 'canRestartExecutor'
  | 'setMcpEnabled'
  | 'setMcpPort'
  | 'setLogLevel'
  | 'removeLogLevel'
  | 'exportDatabase'
  | 'importDatabase'
  | 'restartExecutor'
  | 'setExecutorConfigValue'
  | 'loadExecutorLogTail'
>;

export interface ExecutorAdminDeps {
  reactivity: ReactivityPort;
  calls: Pick<RuntimeCalls, 'run' | 'setError'>;
  /** The running backend's admin port, when it has one. */
  runtime: () => RuntimeAdminPort | undefined;
  /** The host's hold on the backend it starts, where it starts one. */
  platform: Pick<PlatformAdapter, 'executor'>;
}

export function createExecutorAdmin(deps: ExecutorAdminDeps): {
  members: ExecutorAdmin;
  /** Read how the backend is started — what opening the settings does. Not a member. */
  loadExecutorSettings: () => Promise<void>;
} {
  const { reactivity, runtime, platform } = deps;
  const { memo, batch } = reactivity;
  const { run, setError } = deps.calls;
  // Every write skips a value the signal already holds, so a reader wakes only for a change.
  const signal = <T>(initial: T) => distinctSignal(reactivity, initial);

  const [mcpEnabled, setMcpEnabledSignal] = signal(false);
  const [mcpPort, setMcpPortSignal] = signal(3001);
  const [executorRestartPending, setExecutorRestartPending] = signal(false);
  const [logLevelMap, setLogLevelMap] = signal<Record<string, string>>({});
  const [backupStatus, setBackupStatus] = signal('');
  const [executorConfig, setExecutorConfig] = signal<ExecutorConfig | null>(null);
  const [executorLogTail, setExecutorLogTail] = signal('');
  const executorConfigFile = memo(() => executorConfig()?.file ?? '');
  /** Paired keys typed but not written: see {@link PAIRED_KEYS}. */
  const [heldValues, setHeldValues] = signal<Record<string, unknown>>({});
  /** The backend the held values were typed for. */
  let heldFor: ReturnType<typeof runtime>;
  const [pairSaving, setPairSaving] = signal(false);
  /**
   * The writes a backend acknowledged that no read has shown yet, in order. `read` is the count of
   * reads begun when the write was acknowledged: every read begun after it covers it.
   */
  const [acknowledged, setAcknowledged] = signal<
    { read: number; target: ReturnType<typeof runtime>; set: Record<string, unknown>; unset: string[] }[]
  >([]);
  /**
   * The config as the file holds it: the last read, with every write of this backend acknowledged
   * since then on top, in order. The rows and their edits go by this, so a saved key never shows
   * as unsaved while its read back is overtaken or fails (and clearing it unsets it).
   */
  const shownConfig = memo(() => {
    const config = executorConfig();
    const writes = acknowledged().filter((write) => write.target === runtime());
    if (!config || !writes.length) return config;
    const values = new Map(config.entries.map(({ key, value }) => [key, value]));
    for (const { set, unset } of writes) {
      for (const key of unset) values.set(key, null);
      for (const [key, value] of Object.entries(set)) values.set(key, value);
    }
    return { ...config, entries: config.entries.map((entry) => ({ ...entry, value: values.get(entry.key) })) };
  });

  const executorHost = () => platform.executor;
  /**
   * The backend serving this session is a server reached by its address, not the executor the host
   * starts: its settings are the server's, reached through the port alone, and the host's own
   * controls (its restart, its settings, its file picker) are about the wrong executor.
   */
  const onServer = memo(() => runtime()?.onThisMachine === false);
  /** The server said it restarts only from its own machine, so Restart is no longer offered. */
  const [restartRefused, setRestartRefused] = signal(false);
  const configRows = memo(() => executorConfigRows(shownConfig(), !onServer(), heldValues(), pairSaving()));
  const canConfigureExecutor = memo(() => (onServer() ? !!runtime()?.executorConfig : !!executorHost()));
  /**
   * Whether the backend keeps its settings in its own config file, written through the port. Where
   * it does, MCP and log levels are that file's keys; where the host keeps them instead (Tauri), they
   * go through the host.
   */
  const configInFile = () => onServer() || (!executorHost()?.setSettings && !!runtime()?.setExecutorConfig);
  const canRestartExecutor = memo(() =>
    onServer() ? !!runtime()?.restartExecutor && !restartRefused() : !!executorHost(),
  );
  // Both halves are needed: the backend writes the file, the host is what can name one. Neither is
  // any use alone, which is why this is one flag rather than two.
  const canBackUp = memo(() => !!runtime()?.exportDatabase && !!executorHost()?.chooseFile);

  // Sorted, so adding an override does not reorder the rows under the cursor.
  const logLevels = memo(() =>
    Object.entries(logLevelMap())
      .map(([crate, level]) => ({ crate, level }))
      .sort((a, b) => a.crate.localeCompare(b.crate)),
  );

  /** Counts the config reads, so a read that a newer one overtook is dropped. */
  let configLoad = 0;

  /**
   * Read the config file, and MCP and log levels out of it. The result of a read that a newer read
   * overtook, or that ends after the settings moved to another backend, is dropped. A failure of
   * such a read still reaches `run`'s error, as every call does.
   */
  async function loadExecutorConfig(): Promise<void> {
    const load = ++configLoad;
    const target = runtime();
    const loaded = await run('loadExecutorConfig', () => target?.executorConfig?.());
    if (load !== configLoad || runtime() !== target) return;
    if (!loaded.ok || !loaded.value) return;
    const config = loaded.value;
    const value = (key: string) => config.entries.find((entry) => entry.key === key)?.value;
    batch(() => {
      setAcknowledged(acknowledged().filter((write) => write.target === target && write.read >= load));
      // A held value waits for its partner; once the file holds the partner, it waits for nothing.
      setHeldValues(
        Object.fromEntries(Object.entries(heldValues()).filter(([key]) => value(PAIRED_KEYS[key]) == null)),
      );
      setExecutorConfig(config);
      setMcpEnabledSignal(value('mcp_enabled') === true);
      setMcpPortSignal(typeof value('mcp_port') === 'number' ? (value('mcp_port') as number) : 3001);
      const levels = value('log_config');
      setLogLevelMap(levels && typeof levels === 'object' ? { ...(levels as Record<string, string>) } : {});
      setExecutorRestartPending(config.restartPending);
    });
  }

  /**
   * Write keys to the config file, then read it back. A key the backend will not write is said in
   * the error slot, in its own words, with the key it is about. True when every key was written.
   *
   * The rows show the write as soon as the backend acknowledges it (see `shownConfig`), and the
   * restart notice follows it. A write that ends after the settings moved to another backend changes
   * nothing there, and says nothing there.
   */
  async function writeExecutorConfig(set: Record<string, unknown>, unset: string[] = []): Promise<boolean> {
    const target = runtime();
    const written = await run('writeExecutorSettings', () => target?.setExecutorConfig?.(set, unset));
    if (!written.ok || !written.value) return false;
    const { refused, restartPending } = written.value;
    // The settings moved to another backend meanwhile: nothing of this write belongs on screen.
    if (runtime() !== target) return !refused.length;
    const refusedKeys = new Set(refused.map(({ key }) => key));
    batch(() => {
      setAcknowledged([
        ...acknowledged(),
        {
          read: configLoad,
          target,
          set: Object.fromEntries(Object.entries(set).filter(([key]) => !refusedKeys.has(key))),
          unset: unset.filter((key) => !refusedKeys.has(key)),
        },
      ]);
      setExecutorRestartPending(restartPending);
    });
    await loadExecutorConfig();
    if (runtime() !== target) return !refused.length;
    if (refused.length) {
      setError(refused.map(({ key, reason, detail }) => `${key}: ${reason}${detail ? ` (${detail})` : ''}`).join('; '));
    }
    return !refused.length;
  }

  /** A write of the pair: its rows take no edit until it ends (see `executorConfigRows`). */
  async function writePair(set: Record<string, unknown>, unset: string[] = []): Promise<boolean> {
    setPairSaving(true);
    try {
      return await writeExecutorConfig(set, unset);
    } finally {
      setPairSaving(false);
    }
  }

  async function setExecutorConfigValue(key: string, value: unknown): Promise<void> {
    const row = configRows().find((r) => r.key === key);
    if (!row?.editable) return;
    const raw: unknown = value && typeof value === 'object' && 'detail' in value ? value.detail : value;
    const partner = PAIRED_KEYS[key];
    const other = shownConfig()?.entries.find((entry) => entry.key === partner);
    const { [key]: held, ...rest } = heldValues();
    // Empty, or a true/false key back on Default: the file leaves it to the executor.
    if (raw === '' || raw == null || raw === 'default') {
      // A held value was never written, so dropping it is all there is to do.
      if (held !== undefined) {
        setHeldValues(rest);
        return;
      }
      // The executor keeps neither of a pair alone.
      if (partner) await writePair({}, other?.value != null && !other.pinned ? [key, partner] : [key]);
      else await writeExecutorConfig({}, [key]);
      return;
    }
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? `${raw}` : '';
    const coerced = row.kind === 'boolean' ? raw === true || raw === 'on' : row.kind === 'number' ? Number(raw) : text;
    if (row.kind === 'number' && !Number.isFinite(coerced)) {
      setError(`Enter a number for ${key}.`);
      return;
    }
    // The first of a pair waits for the second, and both go in one write.
    if (other && other.value == null && !other.pinned) {
      const pending = { ...rest, [key]: coerced };
      setHeldValues(pending);
      if (!(partner in pending)) return;
      // Nothing edits the pair while this runs, so the held values are still these two at its end.
      if (!(await writePair({ [key]: coerced, [partner]: pending[partner] }))) return;
      const { [key]: _written, [partner]: _partner, ...left } = heldValues();
      setHeldValues(left);
      return;
    }
    // Written alone, the key is no draft any more.
    if (held !== undefined) setHeldValues(rest);
    if (partner) await writePair({ [key]: coerced });
    else await writeExecutorConfig({ [key]: coerced });
  }

  async function loadExecutorLogTail(): Promise<void> {
    const tail = await run('loadExecutorLogTail', () => runtime()?.executorLogTail?.(200));
    if (tail.ok) setExecutorLogTail((tail.value ?? []).join('\n'));
  }

  async function loadExecutorSettings(): Promise<void> {
    // Reopening the settings of the same backend keeps what was typed; another backend's rows start empty.
    if (runtime() !== heldFor) setHeldValues({});
    heldFor = runtime();
    if (onServer()) return loadExecutorConfig();
    const host = executorHost();
    if (!host) return;
    if (configInFile()) return loadExecutorConfig();
    if (!host.getSettings) return;
    try {
      const settings = await host.getSettings();
      setMcpEnabledSignal(settings.mcpEnabled);
      setMcpPortSignal(settings.mcpPort);
      setLogLevelMap(settings.logLevels ?? {});
    } catch (err) {
      console.error('RuntimeStore: could not read the executor settings', err);
    }
  }

  async function writeExecutorSettings(update: Partial<ExecutorSettings>): Promise<void> {
    const host = executorHost();
    if (!host && !onServer()) return;
    if (configInFile()) {
      const set: Record<string, unknown> = {};
      const unset: string[] = [];
      if (update.mcpEnabled !== undefined) set.mcp_enabled = update.mcpEnabled;
      if (update.mcpPort !== undefined) set.mcp_port = update.mcpPort;
      if (update.logLevels !== undefined) {
        if (Object.keys(update.logLevels).length) set.log_config = update.logLevels;
        else unset.push('log_config');
      }
      await writeExecutorConfig(set, unset);
      return;
    }
    if (!host?.setSettings) return;
    const setSettings = host.setSettings.bind(host);
    const applied = await run('writeExecutorSettings', () => setSettings(update));
    if (!applied.ok || !applied.value) return;
    setMcpEnabledSignal(applied.value.mcpEnabled);
    setMcpPortSignal(applied.value.mcpPort);
    setLogLevelMap(applied.value.logLevels ?? {});
    setExecutorRestartPending(true);
  }

  async function setLogLevel(crate: string, level: string): Promise<void> {
    const trimmed = crate.trim();
    if (!trimmed) return;
    await writeExecutorSettings({ logLevels: { ...logLevelMap(), [trimmed]: level } });
  }

  async function removeLogLevel(crate: string): Promise<void> {
    const next = { ...logLevelMap() };
    delete next[crate];
    await writeExecutorSettings({ logLevels: next });
  }

  /**
   * Export and import both come down to naming a file and handing the path over.
   *
   * The status line is the whole feedback: an export writes somewhere the app cannot then read, and
   * an import's effect is spread across data the user has to go and look at, so neither has a
   * visible result of its own.
   */
  async function exportDatabase(): Promise<void> {
    const path = await run('exportDatabase', () =>
      executorHost()?.chooseFile?.({ save: true, defaultName: 'we-backup.json' }),
    );
    if (!path.ok || !path.value) return;
    setBackupStatus('Exporting…');
    const done = await run('exportDatabase', () => runtime()?.exportDatabase?.(path.value as string));
    setBackupStatus(done.ok ? `Exported to ${path.value}` : '');
  }

  async function importDatabase(): Promise<void> {
    const path = await run('importDatabase', () => executorHost()?.chooseFile?.({ save: false }));
    if (!path.ok || !path.value) return;
    setBackupStatus('Importing…');
    const done = await run('importDatabase', () => runtime()?.importDatabase?.(path.value as string));
    // Restart rather than reload: what was imported reaches the app through the backend, and the
    // backend read it into a process that has been running since before the file existed.
    setBackupStatus(done.ok ? 'Imported. Restart the data layer to see it.' : '');
    if (done.ok) setExecutorRestartPending(true);
  }

  async function setMcpEnabled(enabled: boolean): Promise<void> {
    await writeExecutorSettings({ mcpEnabled: enabled });
  }

  async function setMcpPort(port: number): Promise<void> {
    // The field reports whatever was typed, including nothing at all; the host is the one that
    // decides what is a usable port, and its refusal lands in the shared error slot.
    await writeExecutorSettings({ mcpPort: Number(port) });
  }

  /**
   * Where the backend keeps a config file, ask it to restart (`restartExecutor`: it stops, and the
   * host starts it again with the same arguments and reloads the window). Otherwise the host starts
   * it over itself.
   */
  async function restartExecutor(): Promise<void> {
    const port = runtime();
    // A server restarts through its own supervisor, if it lets this caller ask; never through the
    // host, which would restart this computer's executor instead.
    if (onServer()) {
      const done = await run('restartExecutor', () => port?.restartExecutor?.());
      if (!done.ok) return;
      if (done.value?.refused === 'off-machine') {
        setRestartRefused(true);
        setError("You can't restart the host from here. Changes apply at its next start.");
        return;
      }
      setExecutorRestartPending(false);
      return;
    }
    const host = executorHost();
    if (!host) return;
    setExecutorRestartPending(false);
    if (configInFile() && port?.restartExecutor) {
      const restarted = await run('restartExecutor', () => port.restartExecutor?.());
      // Refused: the settings have still not taken effect, so "Restart now" stays.
      if (!restarted.ok) setExecutorRestartPending(true);
      return;
    }
    await host.restart();
  }

  return {
    members: {
      canConfigureExecutor,
      executorOnServer: onServer,
      canBackUp,
      logLevels,
      backupStatus,
      mcpEnabled,
      mcpPort,
      executorRestartPending,
      executorConfigFile,
      executorConfigRows: configRows,
      executorLogTail,
      canRestartExecutor,
      setMcpEnabled,
      setMcpPort,
      setLogLevel,
      removeLogLevel,
      exportDatabase,
      importDatabase,
      restartExecutor,
      setExecutorConfigValue,
      loadExecutorLogTail,
    },
    loadExecutorSettings,
  };
}
