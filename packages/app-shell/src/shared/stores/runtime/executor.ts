/**
 * How the backend is started, over `RuntimeAdminPort` and the host's hold on the executor: its config
 * file, MCP and log levels, the log, a database backup, and restarting it. Part of `RuntimeStore` —
 * see `../RuntimeStore.ts`.
 *
 * Not a runtime call: these are arguments the executor read once, at startup, so changing one is
 * always "write it down, then start over". `executorRestartPending` is what turns that from a
 * setting that silently does nothing into one that says what it is waiting for.
 */
import type { ExecutorConfig, ExecutorLogFilter, RuntimeAdminPort } from '@we/backend-shared';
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
 * What the config file holds, as the rows the settings page draws. A row's control comes from the
 * key's type, not its value, so a key the file leaves to its default — or one just cleared — keeps
 * its control, empty, and can be set.
 *
 * `onThisMachine` false is a server reached by its address: a key only its own machine may write
 * (paths, listeners, ports) is shown, and not offered.
 */
export function executorConfigRows(config: ExecutorConfig | null, onThisMachine = true): ExecutorConfigRow[] {
  return (config?.entries ?? []).map((entry) => {
    const { value } = entry;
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
      editable: !entry.pinned && kind !== 'fixed' && (onThisMachine || !machineOnly),
      note: entry.pinned
        ? 'Set automatically'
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
  | 'setExecutorLogVisible'
  | 'executorLogError'
  | 'canManageExecutorLogs'
  | 'openExecutorLogFolder'
  | 'exportExecutorLogs'
  | 'setLogPreset'
  | 'canSetExecutorLogFilter'
  | 'executorLogFilterStatus'
  | 'executorLogFilterError'
  | 'loadExecutorLogFilter'
  | 'revertExecutorLogFilter'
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
  const [hostLogsAvailable, setHostLogsAvailable] = signal(false);
  const [executorConfig, setExecutorConfig] = signal<ExecutorConfig | null>(null);
  const [executorLogTail, setExecutorLogTail] = signal('');
  const [executorLogError, setExecutorLogError] = signal('');
  const [logFilter, setLogFilter] = signal<ExecutorLogFilter | null>(null);
  type FilterFailure = { source: RuntimeAdminPort; message: string } | null;
  const [filterReadFailure, setFilterReadFailure] = signal<FilterFailure>(null);
  const [filterWriteFailure, setFilterWriteFailure] = signal<FilterFailure>(null);
  const executorLogFilterError = memo(() => {
    const write = filterWriteFailure();
    if (write && write.source === runtime() && write.message) return write.message;
    const read = filterReadFailure();
    return read && read.source === runtime() ? read.message : '';
  });
  const setFilterReadError = (source: RuntimeAdminPort, message: string) => setFilterReadFailure({ source, message });
  const setFilterWriteError = (source: RuntimeAdminPort, message: string) => setFilterWriteFailure({ source, message });
  const executorConfigFile = memo(() => executorConfig()?.file ?? '');

  const executorHost = () => platform.executor;
  /**
   * The backend serving this session is a server reached by its address, not the executor the host
   * starts: its settings are the server's, reached through the port alone, and the host's own
   * controls (its restart, its settings, its file picker) are about the wrong executor.
   */
  const onServer = memo(() => runtime()?.onThisMachine === false);
  /** The server said it restarts only from its own machine, so Restart is no longer offered. */
  const [restartRefused, setRestartRefused] = signal(false);
  const configRows = memo(() => executorConfigRows(executorConfig(), !onServer()));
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

  /** Read the config file, and MCP and log levels out of it. */
  async function loadExecutorConfig(): Promise<void> {
    const loaded = await run('loadExecutorConfig', () => runtime()?.executorConfig?.());
    if (!loaded.ok || !loaded.value) return;
    const config = loaded.value;
    const value = (key: string) => config.entries.find((entry) => entry.key === key)?.value;
    batch(() => {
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
   * the error slot, in its own words, with the key it is about.
   */
  async function writeExecutorConfig(set: Record<string, unknown>, unset: string[] = []): Promise<void> {
    const written = await run('writeExecutorSettings', () => runtime()?.setExecutorConfig?.(set, unset));
    if (!written.ok || !written.value) return;
    const { refused } = written.value;
    await loadExecutorConfig();
    if (refused.length) {
      setError(refused.map(({ key, reason, detail }) => `${key}: ${reason}${detail ? ` (${detail})` : ''}`).join('; '));
    }
  }

  async function setExecutorConfigValue(key: string, value: unknown): Promise<void> {
    const row = configRows().find((r) => r.key === key);
    if (!row?.editable) return;
    const raw: unknown = value && typeof value === 'object' && 'detail' in value ? value.detail : value;
    // Empty, or a true/false key back on Default: the file leaves it to the executor.
    if (raw === '' || raw == null || raw === 'default') return writeExecutorConfig({}, [key]);
    const text = typeof raw === 'string' ? raw.trim() : typeof raw === 'number' ? `${raw}` : '';
    const coerced = row.kind === 'boolean' ? raw === true || raw === 'on' : row.kind === 'number' ? Number(raw) : text;
    if (row.kind === 'number' && !Number.isFinite(coerced)) {
      setError(`Enter a number for ${key}.`);
      return;
    }
    await writeExecutorConfig({ [key]: coerced });
  }

  let filterRequest = 0;
  const filterWrites = new WeakMap<RuntimeAdminPort, number>();
  const filterQueues = new WeakMap<RuntimeAdminPort, Promise<void>>();
  const filterReads = new WeakMap<RuntimeAdminPort, Promise<void>>();
  let filterSource: RuntimeAdminPort | undefined;
  const canSetExecutorLogFilter = memo(() => !!runtime()?.setExecutorLogFilter && !!runtime()?.executorLogFilter);
  const executorLogFilterStatus = memo(() => {
    const state = logFilter();
    if (!state || filterSource !== runtime()) return 'Live log filter has not been read.';
    return state.overrideFilter === null
      ? `Startup filter in use: ${state.startupFilter}. No temporary override.`
      : `Reported live filter: ${state.overrideFilter}. Automatically reverts at ${state.revertsAt ?? 'the executor deadline'} to startup filter: ${state.startupFilter}.`;
  });
  function loadExecutorLogFilter(): Promise<void> {
    const source = runtime();
    if (!source?.executorLogFilter || filterWrites.get(source)) return Promise.resolve();
    const existing = filterReads.get(source);
    if (existing) return existing;
    const request = ++filterRequest;
    const reading = Promise.resolve().then(async () => {
      try {
        const status = await source.executorLogFilter!();
        if (source !== runtime() || request !== filterRequest) return;
        filterSource = source;
        setLogFilter(status);
        setFilterReadError(source, '');
      } catch (error) {
        if (source !== runtime() || request !== filterRequest) return;
        const message = error instanceof Error ? error.message : String(error);
        setFilterReadError(
          source,
          /method.*(?:not found|unavailable)|unsupported|not implemented|-32601/i.test(message)
            ? `This version of Coasys doesn’t support live log filters: ${message}`
            : `Live filter status could not be read: ${message}`,
        );
      } finally {
        if (filterReads.get(source) === reading) filterReads.delete(source);
      }
    });
    filterReads.set(source, reading);
    return reading;
  }
  function applyLogFilter(filter: string): Promise<void> {
    const source = runtime();
    if (!source?.setExecutorLogFilter) return Promise.resolve();
    filterRequest++;
    setFilterWriteError(source, '');
    filterWrites.set(source, (filterWrites.get(source) ?? 0) + 1);
    // Serialize the actual RPC mutations in intent order per backend, not merely their responses.
    // A queued Revert still belongs to that backend if the renderer changes backend meanwhile.
    const writing = (filterQueues.get(source) ?? Promise.resolve()).then(async () => {
      try {
        const status = await source.setExecutorLogFilter!(filter, filter ? 1800 : undefined);
        if (source !== runtime()) return;
        filterSource = source;
        setLogFilter(status);
        setFilterReadError(source, '');
        setFilterWriteError(source, '');
      } catch (error) {
        if (source === runtime()) setFilterWriteError(source, error instanceof Error ? error.message : String(error));
      } finally {
        filterWrites.set(source, (filterWrites.get(source) ?? 1) - 1);
      }
    });
    filterQueues.set(source, writing);
    return writing;
  }
  const revertExecutorLogFilter = () => applyLogFilter('');
  // One scheduler belongs to the store, not one per panel mount. A slow old read cannot overlap
  // a remounted panel or a line-count change. Keep only the newest queued count.
  let logSession = 0;
  let logVisible = false;
  let logQueued = false;
  let logLines = 200;
  let logDrain: Promise<void> | undefined;
  function setExecutorLogVisible(visible: boolean) {
    logSession++;
    logVisible = visible;
    logQueued = false;
  }
  async function drainLogReads() {
    try {
      while (logVisible && logQueued) {
        logQueued = false;
        const session = logSession;
        const source = runtime();
        const count = logLines;
        try {
          const tail = await source?.executorLogTail?.(count);
          if (!logVisible || session !== logSession || source !== runtime()) continue;
          setExecutorLogTail((tail ?? []).join('\n'));
          setExecutorLogError('');
          void loadExecutorLogFilter();
        } catch (error) {
          if (logVisible && session === logSession && source === runtime())
            setExecutorLogError(error instanceof Error ? error.message : String(error));
        }
      }
    } finally {
      logDrain = undefined;
    }
  }
  function loadExecutorLogTail(lines = 200): Promise<void> {
    if (!logVisible) return Promise.resolve();
    logLines = [200, 1000, 2000].includes(lines) ? lines : 200;
    logQueued = true;
    return (logDrain ??= drainLogReads());
  }

  const canManageExecutorLogs = memo(
    () => !onServer() && hostLogsAvailable() && !!executorHost()?.openLogFolder && !!executorHost()?.exportLogs,
  );
  async function openExecutorLogFolder() {
    if (canManageExecutorLogs()) await run('openExecutorLogFolder', () => executorHost()?.openLogFolder?.());
  }
  async function exportExecutorLogs() {
    if (canManageExecutorLogs()) await run('exportExecutorLogs', () => executorHost()?.exportLogs?.());
  }
  async function setLogPreset(preset: string) {
    const network = { kitsune2: 'debug', holochain_p2p: 'debug', iroh: 'info' };
    if (preset === 'default') await writeExecutorSettings({ logLevels: {} });
    else if (preset === 'network') await writeExecutorSettings({ logLevels: network });
    else if (preset === 'debug') await applyLogFilter('debug');
  }

  async function loadExecutorSettings(): Promise<void> {
    void loadExecutorLogFilter();
    const host = executorHost();
    setHostLogsAvailable(false);
    if (!onServer() && host?.canManageLogs) {
      try {
        const available = await host.canManageLogs();
        if (host === executorHost() && !onServer()) setHostLogsAvailable(available);
      } catch {
        /* An older host has no diagnostic capability. */
      }
    }
    if (onServer()) return loadExecutorConfig();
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
      return writeExecutorConfig(set, unset);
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
      setExecutorLogVisible,
      executorLogError,
      canManageExecutorLogs,
      openExecutorLogFolder,
      exportExecutorLogs,
      setLogPreset,
      canSetExecutorLogFilter,
      executorLogFilterStatus,
      executorLogFilterError,
      loadExecutorLogFilter,
      revertExecutorLogFilter,
    },
    loadExecutorSettings,
  };
}
