/**
 * The hosting node's own HTTPS/WSS listener and SMTP account, written into the executor's config file
 * (`multi_user_config.tls_config` / `.smtp_config`) and applied by a restart. Part of `RuntimeStore`.
 *
 * The SMTP password never enters this store's signals, the template bag, storage or logs: it is read
 * from the host credential, cleared before any await, and handed to the host, which writes it to an
 * owner-only file and returns that file's path for `smtp_config.password_file`. The executor refuses
 * an inline `smtp_config.password`.
 *
 * A restart on Electron reloads the window, so the reachability re-check after it cannot be awaited.
 * Only a resume intent (public URL, time, config file path, nothing secret) goes to storage; the
 * next composition picks it up once the runtime port is back and it names the same config file.
 */
import type { ExecutorConfig, RuntimeAdminPort } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { Credential } from '../../credential';
import { hostingAgentInstructions } from '../../hosting/agentInstructions';
import { hostingPublicEndpoint } from '../../hosting/reachability';
import type { PlatformStorage, PlatformTimers } from '../../platform/port';
import type { ExecutorHost } from '../../platform/types';
import type { RuntimeStore } from '../RuntimeStore';

export interface HostingServerFields {
  tlsEnabled: boolean;
  tlsCertPath: string;
  tlsKeyPath: string;
  tlsPort: string;
  smtpEnabled: boolean;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  smtpFrom: string;
  smtpPasswordFile: string;
}

export type HostingServerMembers = Pick<
  RuntimeStore,
  | 'hostingCopyAgentInstructions'
  | 'hostingAgentInstructionsCopied'
  | 'hostingServerFields'
  | 'hostingServerSet'
  | 'hostingChooseServerFile'
  | 'hostingSaveServerSettings'
  | 'hostingRestartServer'
  | 'hostingServerBusy'
  | 'hostingServerStatus'
  | 'hostingServerError'
  | 'hostingServerRestartPending'
  | 'canConfigureHostingServer'
  | 'hostingCanChooseServerFile'
  | 'hostingCanSaveSmtpPassword'
  | 'hostingCanRestartServer'
>;

export const DEFAULT_TLS_PORT = 12001;
export const DEFAULT_SMTP_PORT = 587;
export const HOSTING_RESUME_KEY = 'we.hosting.serverRestartResume';
/** A resume intent older than this is dropped: the restart it belonged to is long over. */
export const HOSTING_RESUME_TTL_MS = 5 * 60_000;
const MULTI_USER_KEY = 'multi_user_config';

export const DEFAULT_SERVER_FIELDS: HostingServerFields = {
  tlsEnabled: false,
  tlsCertPath: '',
  tlsKeyPath: '',
  tlsPort: String(DEFAULT_TLS_PORT),
  smtpEnabled: false,
  smtpHost: '',
  smtpPort: String(DEFAULT_SMTP_PORT),
  smtpUser: '',
  smtpFrom: '',
  smtpPasswordFile: '',
};

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The `multi_user_config` object the file holds, or null. */
export function multiUserFrom(config: ExecutorConfig | null): Json | null {
  const entry = config?.entries.find((e) => e.key === MULTI_USER_KEY);
  return isObject(entry?.value) ? entry.value : null;
}

/** Fields from the file's `multi_user_config`; defaults where it says nothing. */
export function fieldsFromConfig(multiUser: Json | null): HostingServerFields {
  const tls = isObject(multiUser?.tls_config) ? multiUser.tls_config : null;
  const smtp = isObject(multiUser?.smtp_config) ? multiUser.smtp_config : null;
  return {
    tlsEnabled: tls?.enabled === true,
    tlsCertPath: str(tls?.cert_file_path),
    tlsKeyPath: str(tls?.key_file_path),
    tlsPort: typeof tls?.tls_port === 'number' ? String(tls.tls_port) : String(DEFAULT_TLS_PORT),
    smtpEnabled: smtp?.enabled === true,
    smtpHost: str(smtp?.host),
    smtpPort: typeof smtp?.port === 'number' ? String(smtp.port) : String(DEFAULT_SMTP_PORT),
    smtpUser: str(smtp?.username),
    smtpFrom: str(smtp?.from_address),
    smtpPasswordFile: str(smtp?.password_file),
  };
}

function parsePort(label: string, raw: string): number {
  const text = raw.trim();
  const n = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(n) || n < 1 || n > 65535)
    throw new Error(`${label} must be a whole number from 1 to 65535.`);
  return n;
}

/**
 * The new `multi_user_config`: the fresh file value with only TLS/SMTP replaced. `enabled` and any key
 * this app does not know are kept as the file has them. Throws a readable reason for invalid input.
 * Never writes an inline password, and removes one should the file somehow hold it.
 */
export function mergeMultiUser(fresh: Json | null, f: HostingServerFields, passwordFile: string): Json {
  const base: Json = fresh ? { ...fresh } : { enabled: false };
  if (typeof base.enabled !== 'boolean') base.enabled = false;
  const oldTls = isObject(base.tls_config) ? base.tls_config : {};
  const oldSmtp = isObject(base.smtp_config) ? base.smtp_config : {};
  const tlsPort = parsePort('TLS port', f.tlsPort || String(DEFAULT_TLS_PORT));
  const smtpPort = parsePort('SMTP port', f.smtpPort || String(DEFAULT_SMTP_PORT));
  if (f.tlsEnabled && (!f.tlsCertPath.trim() || !f.tlsKeyPath.trim()))
    throw new Error('Choose the TLS certificate and key files.');
  if (f.smtpEnabled) {
    if (!f.smtpHost.trim() || !f.smtpUser.trim() || !f.smtpFrom.trim())
      throw new Error('Enter the SMTP host, user name and sender address.');
    if (!passwordFile) throw new Error('Enter the SMTP password or choose a password file.');
  }
  // Only write a section that is on or already present: an absent section stays absent.
  if (f.tlsEnabled || isObject(base.tls_config)) {
    base.tls_config = {
      ...oldTls,
      enabled: f.tlsEnabled,
      cert_file_path: f.tlsCertPath.trim(),
      key_file_path: f.tlsKeyPath.trim(),
      tls_port: tlsPort,
    };
  }
  if (f.smtpEnabled || isObject(base.smtp_config)) {
    const smtp: Json = {
      ...oldSmtp,
      enabled: f.smtpEnabled,
      host: f.smtpHost.trim(),
      port: smtpPort,
      username: f.smtpUser.trim(),
      from_address: f.smtpFrom.trim(),
    };
    delete smtp.password;
    if (passwordFile) smtp.password_file = passwordFile;
    else delete smtp.password_file;
    base.smtp_config = smtp;
  }
  return base;
}

export interface ResumeIntent {
  publicUrl: string;
  at: number;
  file: string;
}

export function readResumeIntent(storage: PlatformStorage | undefined): ResumeIntent | null {
  const raw = storage?.getItem(HOSTING_RESUME_KEY);
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (isObject(v) && typeof v.publicUrl === 'string' && typeof v.at === 'number' && typeof v.file === 'string')
      return { publicUrl: v.publicUrl, at: v.at, file: v.file };
  } catch {
    /* unreadable: treated as none */
  }
  storage?.removeItem(HOSTING_RESUME_KEY);
  return null;
}

export interface HostingServerDeps {
  reactivity: ReactivityPort;
  runtime: () => RuntimeAdminPort | undefined;
  /** Same gate as hosting: desktop host only. */
  desktop: boolean;
  executorHost: () => ExecutorHost | undefined;
  credential?: Credential;
  copyText?: (text: string) => Promise<boolean>;
  platformName?: 'electron' | 'tauri' | 'web';
  storage?: PlatformStorage;
  timers: PlatformTimers;
  /** The host clock; without it no resume intent is kept (the re-check then needs no reload). */
  now?: () => number;
  /** hosting.ts's probe and its result; this module never claims reachability itself. */
  verify: (publicUrl: string) => Promise<void>;
  verified: Accessor<boolean>;
  reachabilityStatus: Accessor<string>;
  /** hosting.ts's busy flag: its runner silently skips a call while busy. */
  hostingBusy: Accessor<boolean>;
  /** Tell the executor settings part the file changed (refreshes its rows and restart flag). */
  afterWrite?: () => void;
  /** Re-check tuning, for tests. */
  retry?: { attempts: number; delayMs: number; busyWaitMs: number };
}

export function createHostingServer(deps: HostingServerDeps): HostingServerMembers & {
  /** Read the file into the form (settings opened). */
  loadHostingServer: () => Promise<void>;
} {
  const { reactivity: r, credential, timers } = deps;
  const now = deps.now;
  const storage = now ? deps.storage : undefined;
  const retry = deps.retry ?? { attempts: 6, delayMs: 3000, busyWaitMs: 30_000 };
  const [fields, setFields] = r.signal<HostingServerFields>({ ...DEFAULT_SERVER_FIELDS });
  const [copied, setCopied] = r.signal(false);
  const [busy, setBusy] = r.signal(false);
  const [status, setStatus] = r.signal('');
  const [error, setError] = r.signal('');
  const [restartPending, setRestartPending] = r.signal(false);
  const [configFile, setConfigFile] = r.signal('');
  let generation = 0;
  let disposed = false;
  /** A restart this window awaits itself; a resume must not run a second check beside it. */
  let restartInFlight = false;

  const canConfigure = r.memo(() => {
    const port = deps.runtime();
    return deps.desktop && !!port?.executorConfig && !!port.setExecutorConfig && port.onThisMachine !== false;
  });
  const canChoose = r.memo(() => canConfigure() && !!deps.executorHost()?.chooseFile);
  const canSavePassword = r.memo(() => canConfigure() && !!deps.executorHost()?.saveHostingSmtpPassword);
  const canRestart = r.memo(() => canConfigure() && !!deps.executorHost()?.restart);

  const sleep = (ms: number) => new Promise<void>((resolve) => timers.setTimeout(resolve, ms));

  const readConfig = (port: RuntimeAdminPort): Promise<ExecutorConfig> => port.executorConfig!();

  async function guarded(fn: (port: RuntimeAdminPort, current: () => boolean) => Promise<void>): Promise<void> {
    if (r.untrack(busy) || !r.untrack(canConfigure)) return;
    const port = deps.runtime()!;
    const epoch = generation;
    const current = () => epoch === generation && deps.runtime() === port;
    setBusy(true);
    setError('');
    try {
      await fn(port, current);
    } catch (e) {
      if (current()) {
        setError(message(e));
        setStatus('');
      }
    } finally {
      if (current()) setBusy(false);
    }
  }

  async function load(): Promise<void> {
    await guarded(async (port, current) => {
      const config = await readConfig(port);
      if (!current()) return;
      setFields(fieldsFromConfig(multiUserFrom(config)));
      setConfigFile(config.file ?? '');
      setRestartPending(config.restartPending);
    });
  }

  async function save(): Promise<void> {
    // Consume the password before anything awaits: the shared credential may hold newer input later.
    const password = credential?.entered() ? credential.read() : '';
    if (password) credential?.clear();
    await guarded(async (port, current) => {
      if (!r.untrack(configFile))
        throw new Error('Refresh connection settings before saving this node’s configuration.');
      const form = r.untrack(fields);
      // Validate and read the target before replacing a stored secret: a typo in a port/path
      // must not change the SMTP password file of an otherwise untouched configuration.
      const fresh = await readConfig(port);
      if (!current()) return;
      if (!fresh.file) throw new Error('This node has no configuration file to save connection settings.');
      let passwordFile = form.smtpPasswordFile.trim();
      mergeMultiUser(multiUserFrom(fresh), form, password ? '/pending-smtp-secret' : passwordFile);
      if (password) {
        const host = deps.executorHost();
        if (!host?.saveHostingSmtpPassword)
          throw new Error('This app cannot store the SMTP password. Choose a private password file instead.');
        setStatus('Saving the SMTP password…');
        passwordFile = await host.saveHostingSmtpPassword(password);
        if (!current()) return;
        setFields({ ...r.untrack(fields), smtpPasswordFile: passwordFile });
      }
      setStatus('Writing the connection settings…');
      const merged = mergeMultiUser(multiUserFrom(fresh), { ...form, smtpPasswordFile: passwordFile }, passwordFile);
      const written = await port.setExecutorConfig!({ [MULTI_USER_KEY]: merged });
      if (!current()) return;
      const refused = written.refused.find((x) => x.key === MULTI_USER_KEY) ?? written.refused[0];
      if (refused)
        throw new Error(
          `The executor refused the server settings (${refused.reason}${refused.detail ? `: ${refused.detail}` : ''}). Review this refusal before restarting.`,
        );
      setConfigFile(fresh.file);
      // Every config write waits for the next start, whatever the backend flag says.
      setRestartPending(true);
      setStatus('Saved. Restart the node to apply them.');
      deps.afterWrite?.();
    });
  }

  /** Re-check reachability with hosting.ts's probe; bounded retries for a node still starting. */
  async function reverify(publicUrl: string, current: () => boolean): Promise<void> {
    for (let attempt = 1; attempt <= retry.attempts; attempt++) {
      let waited = 0;
      while (r.untrack(deps.hostingBusy) && waited < retry.busyWaitMs) {
        await sleep(250);
        waited += 250;
      }
      if (!current()) return;
      setStatus(`Checking HTTPS and WSS after the restart (attempt ${attempt} of ${retry.attempts})…`);
      try {
        await deps.verify(publicUrl);
      } catch {
        /* reported through the reachability status */
      }
      if (!current()) return;
      if (r.untrack(deps.verified)) {
        setStatus('Restarted. HTTPS and WSS answer at the public URL.');
        setError('');
        return;
      }
      if (attempt < retry.attempts) await sleep(retry.delayMs);
      if (!current()) return;
    }
    setStatus('');
    setError(`Restarted, but the public URL did not verify: ${r.untrack(deps.reachabilityStatus)}`);
  }

  async function restart(publicUrl: string): Promise<void> {
    const url = publicUrl.trim();
    await guarded(async (port, current) => {
      // Reject URL credentials before a resume intent can persist anything from this field.
      if (url) hostingPublicEndpoint(url);
      const host = deps.executorHost();
      if (!host?.restart) throw new Error('This app cannot restart the node.');
      const file = r.untrack(configFile) || (await readConfig(port)).file || '';
      if (!current()) return;
      if (url && storage) storage.setItem(HOSTING_RESUME_KEY, JSON.stringify({ publicUrl: url, at: now!(), file }));
      setStatus('Restarting the node…');
      restartInFlight = true;
      try {
        await host.restart();
      } catch (e) {
        storage?.removeItem(HOSTING_RESUME_KEY);
        throw e;
      } finally {
        restartInFlight = false;
      }
      // Still here: this host restarted without a reload. Clear the intent and check ourselves.
      storage?.removeItem(HOSTING_RESUME_KEY);
      setRestartPending(false);
      deps.afterWrite?.();
      if (!url) {
        setStatus('Restarted.');
        return;
      }
      // The restart replaces the port, so only disposal stops this check; hosting.ts's probe
      // refuses while no port is there, which the bounded retries absorb.
      await reverify(url, () => !disposed);
      setBusy(false);
    });
  }

  // After a reload: resume a pending re-check once the runtime port is back and names the same file.
  let resumedFor: RuntimeAdminPort | undefined;
  r.effect(() => {
    const port = deps.runtime();
    const ok = canConfigure();
    if (port === undefined || !ok || resumedFor === port) return;
    resumedFor = port;
    r.untrack(() => {
      const intent = readResumeIntent(storage);
      if (!intent) return;
      const t = now!();
      if (t - intent.at > HOSTING_RESUME_TTL_MS || intent.at > t + 60_000) {
        storage?.removeItem(HOSTING_RESUME_KEY);
        return;
      }
      // Port identity, not the generation: the port-change effect may run after this one.
      const current = () => !disposed && deps.runtime() === port;
      void (async () => {
        let config: ExecutorConfig;
        try {
          config = await readConfig(port);
        } catch {
          return; // keep the intent for the next port, until it expires
        }
        if (!current() || restartInFlight) return;
        if ((config.file ?? '') !== intent.file) {
          storage?.removeItem(HOSTING_RESUME_KEY);
          return;
        }
        // Clear before probing: a probe that reloads or crashes must not loop.
        storage?.removeItem(HOSTING_RESUME_KEY);
        setConfigFile(config.file ?? '');
        setRestartPending(config.restartPending);
        setBusy(true);
        try {
          await reverify(intent.publicUrl, current);
        } finally {
          if (current()) setBusy(false);
        }
      })();
    });
  });

  // A new port voids an in-flight call; the form is reread on the next load.
  let heldPort: RuntimeAdminPort | undefined;
  r.effect(() => {
    const port = deps.runtime();
    if (port === heldPort) return;
    heldPort = port;
    generation++;
    r.untrack(() => {
      setBusy(false);
      setError('');
      setConfigFile('');
      setFields({ ...DEFAULT_SERVER_FIELDS });
      setRestartPending(false);
    });
  });
  r.onCleanup(() => {
    generation++;
    disposed = true;
  });

  return {
    hostingAgentInstructionsCopied: copied,
    hostingCopyAgentInstructions: async (publicUrl) => {
      setCopied(false);
      setError('');
      const form = r.untrack(fields);
      const text = hostingAgentInstructions({
        platform: deps.platformName,
        tlsPort: form.tlsPort,
        publicUrl,
        certificateSet: !!form.tlsCertPath.trim(),
        privateKeySet: !!form.tlsKeyPath.trim(),
      });
      try {
        if (!(await deps.copyText?.(text))) throw new Error('Could not copy. Allow clipboard access and try again.');
        setCopied(true);
      } catch {
        setError('Could not copy. Allow clipboard access and try again.');
      }
    },
    hostingServerFields: fields,
    hostingServerSet: (field, value) => {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_SERVER_FIELDS, field)) return;
      const next = { ...r.untrack(fields) };
      const isBool = field === 'tlsEnabled' || field === 'smtpEnabled';
      (next as unknown as Json)[field] = isBool ? value === true || value === 'true' : String(value);
      setFields(next);
      setCopied(false);
    },
    hostingChooseServerFile: (kind) =>
      guarded(async (_, current) => {
        const host = deps.executorHost();
        if (!host?.chooseFile) throw new Error('This app cannot open a file chooser.');
        const path = await host.chooseFile({ save: false });
        if (!current() || !path) return;
        const key = kind === 'cert' ? 'tlsCertPath' : kind === 'key' ? 'tlsKeyPath' : 'smtpPasswordFile';
        setFields({ ...r.untrack(fields), [key]: path });
      }),
    hostingSaveServerSettings: save,
    hostingRestartServer: restart,
    hostingServerBusy: busy,
    hostingServerStatus: status,
    hostingServerError: error,
    hostingServerRestartPending: restartPending,
    canConfigureHostingServer: canConfigure,
    hostingCanChooseServerFile: canChoose,
    hostingCanSaveSmtpPassword: canSavePassword,
    hostingCanRestartServer: canRestart,
    loadHostingServer: load,
  };
}
