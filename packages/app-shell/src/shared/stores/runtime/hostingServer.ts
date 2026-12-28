/**
 * The hosting node's own HTTPS/WSS listener and SMTP account, written into the node's config file and
 * applied by a restart. Part of `RuntimeStore`. Where in the file they live is the backend's to say
 * (`HostingAdminPort.serverSettingsFrom` / `serverSettingsWrite`); this store reads and writes the
 * file through the generic `executorConfig` / `setExecutorConfig`.
 *
 * The SMTP password never enters this store's signals, the template bag, storage or logs: it is read
 * from the host credential, cleared before any await, and handed to the host, which writes it to an
 * owner-only file and returns that file's path, which is all the settings carry.
 *
 * A restart on Electron reloads the window, so the reachability re-check after it cannot be awaited.
 * Only a resume intent (public URL, time, config file path, nothing secret) goes to storage; the
 * next composition picks it up once the runtime port is back and it names the same config file.
 */
import type { ExecutorConfig, HostingAdminPort, HostingServerSettings, RuntimeAdminPort } from '@we/backend-shared';
import type { Accessor, ReactivityPort } from '@we/reactivity';

import type { Credential } from '../../credential';
import type { PlatformStorage, PlatformTimers } from '../../platform/port';
import type { ExecutorHost, HostFileCheck } from '../../platform/types';
import type { RuntimeStore } from '../RuntimeStore';

/** The form, as the backend reads and writes it. */
export type HostingServerFields = HostingServerSettings;

/** The fields that name a file on this machine. */
export type HostingServerFileField = 'tlsCertPath' | 'tlsKeyPath' | 'smtpPasswordFile';

/** The connection-settings editor, as the template reads it. */
export interface HostingServerView {
  /** The form fields, as typed. */
  fields: HostingServerFields;
  /**
   * Why a named file is unusable, by the field that names it — "not found", "not a file",
   * "cannot be read", a missing PEM block. Empty strings where the last check found nothing
   * (or has not run: the host that cannot check files at all says nothing).
   */
  fileErrors: Record<HostingServerFileField, string>;
  /**
   * Why the typed public address will not reach this node's TLS listener as written: an HTTPS
   * address without a port means 443, which the listener only is when the TLS port says so.
   * Empty while it fits (or nowhere to check — web).
   */
  urlHint: string;
  /** Where the last save, restart or resume check stands, in a sentence. */
  status: string;
  /** The last failure, in a sentence. */
  error: string;
  /** A settings call is in flight. */
  busy: boolean;
  /** The node has a config write waiting for the next start. */
  restartPending: boolean;
  /** What this host can do to the node's connection settings. */
  can: {
    /** The backend exposes its config file and server-settings mapping; desktop only. */
    configure: boolean;
    /** The host can open a file chooser for certificate, key and password-file paths. */
    chooseFile: boolean;
    /** The host can store an SMTP password to an owner-only file. */
    saveSmtpPassword: boolean;
    /** The host can restart the node. */
    restart: boolean;
  };
}

export type HostingServerMembers = Pick<
  RuntimeStore,
  | 'hostingCopyAgentInstructions'
  | 'hostingAgentInstructionsCopied'
  | 'hostingServer'
  | 'hostingServerSet'
  | 'hostingChooseServerFile'
  | 'hostingSaveServerSettings'
  | 'hostingRestartServer'
>;

export const DEFAULT_TLS_PORT = 12001;
export const DEFAULT_SMTP_PORT = 587;
/** The config keys that decide whether the listener is loopback-only (ad4m `Ad4mConfig::listens_on_network`). */
const PINNED_LISTENER_KEYS = ['localhost', 'multi_user_config'];
/** The hosts of the executor's own loopback origins (ad4m `key_login.rs` `Audiences::loopback`). */
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const ASK_RESTART_NOTE = 'Restart Coasys so people can sign in at this address.';
export const HOSTING_RESUME_KEY = 'we.hosting.serverRestartResume';
/** A resume intent older than this is dropped: the restart it belonged to is long over. */
export const HOSTING_RESUME_TTL_MS = 5 * 60_000;

/** The fields that name a file on this machine, as their labels read. */
const FILE_FIELD_LABELS: Record<HostingServerFileField, string> = {
  tlsCertPath: 'Certificate file',
  tlsKeyPath: 'Private key file',
  smtpPasswordFile: 'SMTP password file',
};
const EMPTY_FILE_ERRORS: Record<HostingServerFileField, string> = {
  tlsCertPath: '',
  tlsKeyPath: '',
  smtpPasswordFile: '',
};

/** Why a file that exists and reads still fails its role: it lacks the PEM block the role needs. */
const PEM_PROBLEM: Record<'certificate' | 'private-key', string> = {
  certificate: 'does not contain a PEM certificate (-----BEGIN CERTIFICATE-----)',
  'private-key': 'does not contain a PEM private key',
};

/**
 * One unusable path, in the words the field's error line says. `undefined` only when the check
 * positively says the path is fine. A host that can check fails closed: a missing result (the
 * check failed wholesale or answered short), an `error` beside otherwise-true flags, or a role's
 * content check that did not answer all count as unusable.
 */
export function fileProblem(
  label: string,
  request: { path: string; expect?: 'certificate' | 'private-key' },
  check: HostFileCheck | undefined,
): string | undefined {
  const { path, expect } = request;
  if (!check) return `${label} could not be checked: ${path}`;
  if (!check.exists)
    return check.error ? `${label} cannot be checked (${check.error}): ${path}` : `${label} not found: ${path}`;
  if (!check.isFile) return `${label} is not a file: ${path}`;
  if (!check.readable || check.error)
    return `${label} cannot be read${check.error ? ` (${check.error})` : ''} — the node runs as your user and needs read access: ${path}`;
  if (expect && check.contentOk === false) return `${label} ${PEM_PROBLEM[expect]}: ${path}`;
  if (expect && check.contentOk !== true) return `${label} could not be checked for its PEM content: ${path}`;
  return undefined;
}

/**
 * The last HTTPS-listener failure in a log tail, minus its `[time LEVEL target]` prefix; `null`
 * when none is there. An unusable certificate or key is not fatal to the executor — it logs the
 * reason and starts without the listener — so the message is where a dead TLS port is explained.
 */
export function tlsListenerError(lines: string[]): string | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].includes('API HTTPS listener')) return lines[i].replace(/^\s*\[[^\]]*\]\s*/, '');
  }
  return null;
}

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
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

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
  verify: (publicUrl: string) => Promise<unknown>;
  verified: Accessor<boolean>;
  reachabilityStatus: Accessor<string>;
  /** hosting.ts's busy flag: its runner silently skips a call while busy. */
  hostingBusy: Accessor<boolean>;
  /** Tell the executor settings part the file changed (refreshes its rows and restart flag). */
  afterWrite?: () => void;
  /** The public address as typed on the reachability step; the port hint checks it against tlsPort. */
  publicUrl?: Accessor<string>;
  /** Re-check and file-check timing, for tests. */
  retry?: { attempts: number; delayMs: number; busyWaitMs: number; fileCheckMs?: number };
}

export function createHostingServer(deps: HostingServerDeps): HostingServerMembers & {
  /** Read the file into the form (settings opened). */
  loadHostingServer: () => Promise<void>;
  /** Check the named files and set their errors; answers the problems joined, or null when fine. */
  checkServerFiles: () => Promise<string | null>;
  /**
   * Let people sign in at a verified public origin: add it to the executor's `public_origins`
   * (key sign-in works only at the origins listed there), keeping what is listed — and, on a
   * loopback-only listener with an empty list, the executor's own loopback origins the list would
   * otherwise replace. A write (or an earlier one) that waits for a restart starts one only when
   * `options.restart` says a person asked (a Verify press); a background check just says to restart.
   * Answers a sentence for the reachability status, or '' when nothing needs saying: already
   * listed with no restart waiting, nothing here to write to, or a write that needs no restart.
   * `options.current` says the check still stands (the address unchanged, no newer probe); it is
   * asked after the config read and after the write; once it is false nothing more is written, no restart
   * starts and the answer is ''.
   */
  allowPublicOrigin: (
    publicUrl: string,
    origin: string,
    options: { restart: boolean; current: () => boolean },
  ) => Promise<string>;
} {
  const { reactivity: r, credential, timers } = deps;
  const now = deps.now;
  const storage = now ? deps.storage : undefined;
  const retry = deps.retry ?? { attempts: 6, delayMs: 3000, busyWaitMs: 30_000 };
  /** Longest a file check may run before every path it named is reported unusable. */
  const fileCheckDeadlineMs = deps.retry?.fileCheckMs ?? 10_000;
  const [fields, setFieldsSignal] = r.signal<HostingServerFields>({ ...DEFAULT_SERVER_FIELDS });
  /**
   * Bumped on every change to the form (an edit, a chosen file, a load or reset). A file check
   * reads the form, awaits the host, and must not report on a form that has changed meanwhile.
   */
  let formRevision = 0;
  const setFields = (next: HostingServerFields): void => {
    formRevision++;
    setFieldsSignal(next);
  };
  const [copied, setCopied] = r.signal(false);
  const [busy, setBusy] = r.signal(false);
  const [status, setStatus] = r.signal('');
  const [error, setError] = r.signal('');
  const [restartPending, setRestartPending] = r.signal(false);
  const [fileErrors, setFileErrors] = r.signal<Record<HostingServerFileField, string>>({ ...EMPTY_FILE_ERRORS });
  const [configFile, setConfigFile] = r.signal('');
  let generation = 0;
  let disposed = false;
  /** A restart this window awaits itself; a resume must not run a second check beside it. */
  let restartInFlight = false;

  const canConfigure = r.memo(() => {
    const port = deps.runtime();
    return (
      deps.desktop &&
      !!port?.executorConfig &&
      !!port.setExecutorConfig &&
      !!port.hosting?.serverSettingsFrom &&
      !!port.hosting.serverSettingsWrite &&
      port.onThisMachine !== false
    );
  });
  /** The backend's reading of its config file; there whenever `canConfigure` is. */
  const settingsOf = (port: RuntimeAdminPort) =>
    port.hosting as Required<Pick<HostingAdminPort, 'serverSettingsFrom' | 'serverSettingsWrite'>>;
  const canChoose = r.memo(() => canConfigure() && !!deps.executorHost()?.chooseFile);
  const canSavePassword = r.memo(() => canConfigure() && !!deps.executorHost()?.saveHostingSmtpPassword);
  const canRestart = r.memo(() => canConfigure() && !!deps.executorHost()?.restart);

  /**
   * An HTTPS public address without a port means 443 — a node whose TLS port is anything else is
   * unreachable at it. Said live as a hint rather than refused: the address may be a tunnel's,
   * which terminates its own TLS on 443 and forwards to wherever the node actually listens.
   */
  const urlHint = r.memo(() => {
    if (!canConfigure()) return '';
    const raw = (deps.publicUrl?.() ?? '').trim();
    if (!raw) return '';
    const tlsPort = fields().tlsPort.trim() || String(DEFAULT_TLS_PORT);
    if (tlsPort === '443') return '';
    let url: URL;
    try {
      url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    } catch {
      return '';
    }
    if (url.protocol !== 'https:' && url.protocol !== 'wss:') return '';
    if (url.port) return '';
    return (
      `The public address has no port, so it means 443 — the node listens on ${tlsPort}. ` +
      `Use ${url.protocol}//${url.host}:${tlsPort}, or check the address a tunnel gave you.`
    );
  });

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

  /** The file a field names may have been fixed elsewhere or the path retyped; its word is stale. */
  function clearFileError(field: string): void {
    const current = r.untrack(fileErrors);
    if (!(field in FILE_FIELD_LABELS) || !current[field as HostingServerFileField]) return;
    setFileErrors({ ...current, [field]: '' });
  }

  /**
   * Check every file the form names, on the machine the executor runs on, and set the per-field
   * errors; answers the same errors so the caller can refuse. A host without `checkFiles` checks
   * nothing — it cannot look, so it must not pretend. A host that has it fails closed: a check
   * that rejects or answers short marks every path it did not vouch for as unusable.
   */
  async function checkFormFiles(includeSmtpFile: boolean): Promise<Record<HostingServerFileField, string> | null> {
    // An edit while the host looks makes the answer obsolete: check the new form instead, a few
    // times at most; a form still changing after that answers null (stale) and sets nothing.
    for (let attempt = 0; attempt < 3; attempt++) {
      const revision = formRevision;
      const port = deps.runtime();
      const errors = await checkFormFilesOnce(includeSmtpFile);
      if (revision !== formRevision || port !== deps.runtime()) continue;
      setFileErrors(errors);
      return errors;
    }
    return null;
  }

  async function checkFormFilesOnce(includeSmtpFile: boolean): Promise<Record<HostingServerFileField, string>> {
    const errors = { ...EMPTY_FILE_ERRORS };
    const host = deps.executorHost();
    const form = r.untrack(fields);
    const requests: { field: HostingServerFileField; path: string; expect?: 'certificate' | 'private-key' }[] = [];
    if (form.tlsEnabled) {
      if (form.tlsCertPath.trim())
        requests.push({ field: 'tlsCertPath', path: form.tlsCertPath.trim(), expect: 'certificate' });
      if (form.tlsKeyPath.trim())
        requests.push({ field: 'tlsKeyPath', path: form.tlsKeyPath.trim(), expect: 'private-key' });
    }
    // The retained password file is the mail section's to name: settings that switch SMTP off
    // do not fail a save on a file nothing will read.
    if (includeSmtpFile && form.smtpEnabled && form.smtpPasswordFile.trim())
      requests.push({ field: 'smtpPasswordFile', path: form.smtpPasswordFile.trim() });
    if (!host?.checkFiles || !requests.length) return errors;
    let results: (HostFileCheck | undefined)[] = [];
    let failure = '';
    // A named path on a stalled mount can hold this call forever: the deadline fails the check
    // instead, releasing the caller, and whatever the host answers after it lands nowhere.
    let deadline: unknown;
    try {
      const answered = await Promise.race([
        host.checkFiles(requests.map(({ path, expect }) => ({ path, expect }))),
        new Promise<'timed-out'>((resolve) => {
          deadline = timers.setTimeout(() => resolve('timed-out'), fileCheckDeadlineMs);
        }),
      ]);
      if (answered === 'timed-out') failure = 'timed out';
      else results = Array.isArray(answered) ? answered : [];
    } catch (e) {
      failure = message(e);
    } finally {
      timers.clearTimeout(deadline);
    }
    requests.forEach((request, i) => {
      const label = FILE_FIELD_LABELS[request.field];
      errors[request.field] = failure
        ? `${label} could not be checked (${failure}): ${request.path}`
        : (fileProblem(label, request, results[i]) ?? '');
    });
    return errors;
  }

  /**
   * Why the restarted node's HTTPS listener did not come up, when the run's log says. A bad
   * certificate path or PEM block is not fatal to the executor — it serves its loopback port and
   * logs the reason — so a reachability failure is otherwise unexplained. A host that keeps no
   * such log (the tail call fails or is not there) says nothing.
   */
  async function tlsStartupProblem(): Promise<string> {
    try {
      const lines = await deps.runtime()?.executorLogTail?.(100);
      return tlsListenerError(lines ?? []) ?? '';
    } catch {
      return '';
    }
  }

  async function load(): Promise<void> {
    await guarded(async (port, current) => {
      const config = await readConfig(port);
      if (!current()) return;
      setFields(settingsOf(port).serverSettingsFrom(config));
      setFileErrors({ ...EMPTY_FILE_ERRORS });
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
      // The paths the settings name are checked before a write: an unusable one otherwise only
      // surfaces at the next start, as a listener that never opened. A typed password is what is
      // saved, so the password file is not checked then.
      const checked = await checkFormFiles(!password);
      if (!current()) return;
      if (!checked) throw new Error('The settings changed while their files were being checked. Save again.');
      const problems = Object.values(checked).filter(Boolean);
      if (problems.length) throw new Error(problems.join('\n'));
      let passwordFile = form.smtpPasswordFile.trim();
      settingsOf(port).serverSettingsWrite(fresh, {
        ...form,
        smtpPasswordFile: password ? '/pending-smtp-secret' : passwordFile,
      });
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
      const set = settingsOf(port).serverSettingsWrite(fresh, { ...form, smtpPasswordFile: passwordFile });
      const written = await port.setExecutorConfig!(set);
      if (!current()) return;
      const refused = written.refused.find((x) => x.key in set) ?? written.refused[0];
      if (refused)
        throw new Error(
          `The node refused the server settings (${refused.reason}${refused.detail ? `: ${refused.detail}` : ''}). Review this refusal before restarting.`,
        );
      setConfigFile(fresh.file);
      // Every config write waits for the next start, whatever the backend flag says.
      setRestartPending(true);
      setStatus('Saved. Restart the node to apply them.');
      deps.afterWrite?.();
    });
  }

  /** Re-check reachability with hosting.ts's probe; bounded retries for a node still starting. */
  async function reverify(publicUrl: string, current: () => boolean, resumed = false): Promise<void> {
    for (let attempt = 1; attempt <= retry.attempts; attempt++) {
      let waited = 0;
      while (r.untrack(deps.hostingBusy) && waited < retry.busyWaitMs) {
        await sleep(250);
        waited += 250;
      }
      if (!current()) return;
      // Verify saves the address it is asked about, and the field is editable again while a
      // retry waits — the old address is owed another attempt only while it is still the one
      // the field names, never after the operator cleared or replaced it.
      // After a reload the field may still be empty or hold an older saved address: the first
      // resumed attempt carries the validated same-node intent once (Verify then puts it in the
      // field), and every later attempt is held to the field as above.
      if (!(resumed && attempt === 1) && deps.publicUrl && deps.publicUrl().trim() !== publicUrl) {
        setStatus('Restarted.');
        return;
      }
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
    const tlsProblem = await tlsStartupProblem();
    // The log read awaited too: a manual Verify may have run meanwhile, and its result wins.
    if (!current() || r.untrack(deps.verified)) return;
    setStatus('');
    setError(
      `Restarted, but the public URL did not verify: ${r.untrack(deps.reachabilityStatus)}` +
        (tlsProblem ? ` The node started without TLS: ${tlsProblem}` : ''),
    );
  }

  async function restart(publicUrl: string): Promise<void> {
    const url = publicUrl.trim();
    await guarded(async (port, current) => {
      // Reject URL credentials before a resume intent can persist anything from this field.
      if (url) port.hosting?.publicEndpoint(url);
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

  async function allowPublicOrigin(
    publicUrl: string,
    origin: string,
    options: { restart: boolean; current: () => boolean },
  ): Promise<string> {
    const port = deps.runtime();
    if (!deps.desktop || !port?.executorConfig || !port.setExecutorConfig || port.onThisMachine === false) return '';
    // A write waiting for a restart: a Verify press restarts, a background check only says so.
    const settle = (): string => {
      if (!options.restart || !r.untrack(canRestart)) return ASK_RESTART_NOTE;
      void restart(publicUrl);
      return 'Restarting Coasys so people can sign in at this address.';
    };
    try {
      const config = await port.executorConfig();
      if (!options.current()) return '';
      const entry = (key: string) => config.entries.find((e) => e.key === key)?.value;
      const value = entry('public_origins');
      const listed = Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
      // The executor compares normalised origins: a trailing slash or a different case is the same one.
      const sameOrigin = (item: string) => {
        try {
          return new URL(item).origin === origin;
        } catch {
          return item === origin;
        }
      };
      // The desktop apps take the first free port at each start, so loopback origins written on an
      // earlier start can name an old port. When none names the port this app dialled, replace them all
      // with the three on that port. A list without loopback origins is the operator's and stays.
      const loopback = (item: string) => {
        try {
          const url = new URL(item);
          return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname);
        } catch {
          return false;
        }
      };
      const listedLoopback = listed.filter(loopback);
      const stale =
        port.apiPort !== undefined &&
        listedLoopback.length > 0 &&
        !listedLoopback.some((item) => new URL(item).port === String(port.apiPort));
      const has = listed.some(sameOrigin);
      if (has && !stale) return config.restartPending ? settle() : '';
      // `public_origins` replaces the executor's own default audiences. An empty list on a loopback-only
      // listener means its own loopback origins (ad4m key_login.rs `Audiences::new`), which this app's
      // local sign-in needs, so they stay. A listener the network reaches (TLS on, or `localhost` off)
      // has no default to keep.
      let base = stale
        ? [...LOOPBACK_HOSTS.map((host) => `http://${host}:${port.apiPort}`), ...listed.filter((x) => !loopback(x))]
        : listed;
      if (!listed.length) {
        // What runs is the file's value only where no flag or variable sets the key. A pinned
        // `localhost` or TLS, or a port this app did not dial, leaves the default unknowable: writing
        // loopback origins on a guess could lock this app's own sign-in out, so nothing is written.
        const pinned = config.entries.some((e) => e.pinned && PINNED_LISTENER_KEYS.includes(e.key));
        const networkListener =
          port.hosting?.serverSettingsFrom?.(config).tlsEnabled === true || entry('localhost') === false;
        if (!networkListener) {
          if (pinned || port.apiPort === undefined)
            return `People can't sign in at ${origin} yet. Coasys can't tell which local address this computer signs in at, so it changed nothing. In Settings, add ${origin} and this computer's local address to public_origins, then restart Coasys.`;
          base = LOOPBACK_HOSTS.map((host) => `http://${host}:${port.apiPort}`);
        } else if (pinned)
          return `People can't sign in at ${origin} yet. This host's listener is set when Coasys starts, so Coasys left the sign-in addresses alone. Add ${origin} there, then restart Coasys.`;
      }
      const written = await port.setExecutorConfig({ public_origins: has ? base : [...base, origin] });
      if (written.refused.some((x) => x.key === 'public_origins'))
        return `People can't sign in at ${origin} yet. This host's sign-in addresses are set when Coasys starts. Add ${origin} there, then restart Coasys.`;
      deps.afterWrite?.();
      if (!options.current()) return '';
      return written.restartPending ? settle() : '';
    } catch (e) {
      return `Coasys couldn't allow sign-in at ${origin} (${message(e).replace(/\.$/, '')}). Verify again to try once more.`;
    }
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
          await reverify(intent.publicUrl, current, true);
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
      setFileErrors({ ...EMPTY_FILE_ERRORS });
      setRestartPending(false);
    });
  });
  r.onCleanup(() => {
    generation++;
    disposed = true;
  });

  return {
    hostingAgentInstructionsCopied: copied,
    // Answers whether the instructions made it onto the clipboard: the "copied" tick is the
    // template's own UI state, so the result comes back rather than a signal the store keeps.
    hostingCopyAgentInstructions: async (publicUrl) => {
      setCopied(false);
      setError('');
      const form = r.untrack(fields);
      const hosting = deps.runtime()?.hosting;
      if (!hosting?.setupGuide) {
        setError('This node offers no setup instructions.');
        return false;
      }
      const text = hosting.setupGuide({
        platform: deps.platformName,
        tlsPort: form.tlsPort,
        publicUrl,
        certificateSet: !!form.tlsCertPath.trim(),
        privateKeySet: !!form.tlsKeyPath.trim(),
      });
      try {
        if (!(await deps.copyText?.(text))) throw new Error('Could not copy. Allow clipboard access and try again.');
        setCopied(true);
        return true;
      } catch {
        setError('Could not copy. Allow clipboard access and try again.');
        return false;
      }
    },
    hostingServer: r.memo((): HostingServerView => ({
      fields: fields(),
      fileErrors: fileErrors(),
      urlHint: urlHint(),
      status: status(),
      error: error(),
      busy: busy(),
      restartPending: restartPending(),
      can: {
        configure: canConfigure(),
        chooseFile: canChoose(),
        saveSmtpPassword: canSavePassword(),
        restart: canRestart(),
      },
    })),
    hostingServerSet: (field, value) => {
      if (!Object.prototype.hasOwnProperty.call(DEFAULT_SERVER_FIELDS, field)) return;
      const next = { ...r.untrack(fields) };
      const isBool = field === 'tlsEnabled' || field === 'smtpEnabled';
      (next as unknown as Json)[field] = isBool ? value === true || value === 'true' : String(value);
      setFields(next);
      setCopied(false);
      clearFileError(field);
    },
    hostingChooseServerFile: (kind) =>
      guarded(async (_, current) => {
        const host = deps.executorHost();
        if (!host?.chooseFile) throw new Error('This app cannot open a file chooser.');
        const path = await host.chooseFile({ save: false, kind: kind === 'smtp-password' ? 'any' : 'tls' });
        if (!current() || !path) return;
        const key = kind === 'cert' ? 'tlsCertPath' : kind === 'key' ? 'tlsKeyPath' : 'smtpPasswordFile';
        setFields({ ...r.untrack(fields), [key]: path });
        clearFileError(key);
      }),
    hostingSaveServerSettings: save,
    hostingRestartServer: restart,
    allowPublicOrigin,
    loadHostingServer: load,
    /**
     * hosting.ts's Verify checks the same files a save would, and reports the same way the
     * fields do — the per-field errors are set here, the joined problems answered for the
     * reachability step to show where its probe's result would go.
     */
    checkServerFiles: async () => {
      // The credential is not part of the form revision the check retries on, so whether a
      // password was entered is re-read after the await: one typed mid-check replaces the file
      // the check was just asked about, which is then checked again without it.
      const includeSmtpFile = !credential?.entered();
      let checked = await checkFormFiles(includeSmtpFile);
      if (checked && includeSmtpFile !== !credential?.entered()) checked = await checkFormFiles(!includeSmtpFile);
      // A form that kept changing during the check has no answer: refuse, as a save does.
      if (!checked) return 'The settings changed while their files were being checked. Verify again.';
      const problems = Object.values(checked).filter(Boolean);
      return problems.length ? problems.join('\n') : null;
    },
  };
}
