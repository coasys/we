/**
 * The processes of the live sign-in suite, each the real program: ad4m's identity-store, the identity
 * services (a Cloudflare Worker, run by `wrangler dev`), the identity site (the `/create` page and the `/connect` popup),
 * two ad4m executors (the host and the person's own desktop one with its custody channel), the
 * desktop's custody service, a link server for spaces and the web app itself under Vite. Nothing here
 * fakes a component under test.
 *
 * What `@we/e2e` already has is used from there: free ports, the waits, the executor binary the rest of
 * WE's tests run. Its `startExecutor` is not: a person's key login needs a public origin and this run's
 * store, and the desktop one needs its custody channel and a seed that names this run's identity services.
 *
 * Nothing is a stand-in: the identity site lists the page under test in its own build (`apps`).
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

import { Ad4mClient } from '@coasys/ad4m';
import { executorBinary } from '@we/e2e/env';
import { freePort } from '@we/e2e/executor';
import { sleep, until as poll, within } from '@we/e2e/waits';

export { freePort, sleep, within };

export const APP_DIR = path.resolve(import.meta.dirname, '..');
const ROOT = path.resolve(APP_DIR, '..', '..');

/** One rule of the site's `_headers` file: a path and the headers served on it. */
interface HeaderRule {
  path: string;
  headers: Record<string, string>;
}

/** Reads a Cloudflare Pages `_headers` file: a path on a line of its own, its headers indented below it. */
function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (!line.startsWith(' ')) rules.push({ path: line.trim(), headers: {} });
    else {
      const at = line.indexOf(':');
      rules[rules.length - 1].headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return rules;
}

/** Polls `read` until it answers something other than `undefined`/`false`; says what it waited for when it does not. */
export async function until<T>(
  what: string,
  read: () => Promise<T | undefined | false> | T | undefined | false,
  timeout = 60_000,
): Promise<T> {
  const value = await poll(
    async () => {
      try {
        return await read();
      } catch {
        return undefined;
      }
    },
    (answer) => answer !== undefined && answer !== false,
    { timeout, interval: 300, what },
  );
  return value as T;
}

type Program = 'ad4m-executor' | 'identity-store' | 'ad4m-custody' | 'holder';

/**
 * Where a program of ad4m is. `AD4M_TARGET_DIR` is a `target/debug` or `target/release` folder of an
 * ad4m build (CI's `ad4m-identity-tools` action writes one); each program has a variable of its own
 * that wins: `AD4M_EXECUTOR` (as everywhere in WE: `@we/e2e`'s `executorBinary` finds the pinned one
 * otherwise), `AD4M_IDENTITY_STORE`, `AD4M_CUSTODY` and `AD4M_HOLDER`.
 */
export function program(name: Program): string {
  const target = process.env.AD4M_TARGET_DIR;
  const own: Record<Program, string | undefined> = {
    'ad4m-executor': process.env.AD4M_EXECUTOR,
    'identity-store': process.env.AD4M_IDENTITY_STORE,
    'ad4m-custody': process.env.AD4M_CUSTODY,
    holder: process.env.AD4M_HOLDER,
  };
  let found = own[name];
  if (!found && target) found = name === 'holder' ? path.join(target, 'examples', 'holder') : path.join(target, name);
  if (!found && name === 'ad4m-executor') found = executorBinary();
  if (!found || !existsSync(found)) {
    throw new Error(
      `No ${name}${found ? ` at ${found}` : ''}. Set AD4M_TARGET_DIR to a target/debug or target/release folder of an ` +
        'ad4m build that has the executor, identity-store, ad4m-custody and the holder example, or ' +
        'AD4M_EXECUTOR, AD4M_IDENTITY_STORE, AD4M_CUSTODY and AD4M_HOLDER to the programs.',
    );
  }
  // Absolute: an executor starts in a folder of its own.
  return path.resolve(found);
}

/** A child's output, kept for the artifact a failure leaves. */
function keep(child: ChildProcess, output: string[]) {
  child.stdout?.on('data', (chunk) => output.push(String(chunk)));
  child.stderr?.on('data', (chunk) => output.push(String(chunk)));
}

/** Stops a child: SIGTERM, then SIGKILL once it has not gone in `ms`. */
async function stopChild(child: ChildProcess, ms = 10_000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise<void>((done) => child.once('exit', () => done()));
  child.kill('SIGTERM');
  await Promise.race([gone, sleep(ms)]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await gone;
}

/** A child started under `pnpm exec` or `wrangler`: the whole process group goes, or a server outlives the run. */
async function stopGroup(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const gone = new Promise<void>((done) => child.once('exit', () => done()));
  process.kill(-child.pid, 'SIGTERM');
  await Promise.race([gone, sleep(10_000)]);
  if (child.exitCode === null && child.signalCode === null) {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      /* gone already */
    }
  }
  await gone;
}

// ───────────────────────────── identity services (the vouching Worker) ─────────────────────────────

/** What the store takes from the services: `wrangler.toml`'s `[vars]` of the Worker, which are dev values. */
export const VOUCH_STORE_CREDENTIAL = 'dev-store-credential';
/** The multikey of the store's public TEST vouching key, whose seed the Worker's `VOUCH_SIGNING_KEY` holds. */
export const VOUCH_KEY = 'z6MkkerCtVWDv6pzz5RYY8QW953r8ifCBtQ9m9QxkTcNQ9q2';

export interface Services {
  /** `http://127.0.0.1:<port>`: the Worker, with its routes under `/api`. */
  url: string;
  port: number;
  log(): string;
  /** The six-digit code the Worker mailed to `email` (to its log: `EMAIL_SENDER=log`), newest first wins. */
  codeFor(email: string, timeout?: number): Promise<string>;
  stop(): Promise<void>;
}

/** Where the Worker's checkout is: `IDENTITY_SERVICES_DIR`, else the sibling checkout of the vouching branch. */
export function servicesDir() {
  const dir = process.env.IDENTITY_SERVICES_DIR || path.resolve(ROOT, '..', 'identity-services-vouch');
  if (!existsSync(path.join(dir, 'wrangler.toml'))) {
    throw new Error(
      `No identity services at ${dir}: set IDENTITY_SERVICES_DIR to a checkout of coasys/identity-services (pnpm install run in it).`,
    );
  }
  return dir;
}

/** The Worker under `wrangler dev` on its own local database. Its mail goes to its log, where the codes are read. */
export async function startServices(): Promise<Services> {
  const cwd = servicesDir();
  const state = mkdtempSync(path.join(tmpdir(), 'we-live-services-'));
  const env = { ...process.env, NODE_ENV: undefined, WRANGLER_SEND_METRICS: 'false', CI: '1' };
  const migrate = spawnSync(
    'pnpm',
    ['exec', 'wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', state],
    { cwd, env, encoding: 'utf8' },
  );
  if (migrate.status !== 0) {
    rmSync(state, { recursive: true, force: true });
    throw new Error(`identity services: the local migrations failed:\n${migrate.stdout}\n${migrate.stderr}`);
  }
  const port = await freePort();
  const output: string[] = [];
  const child = spawn(
    'pnpm',
    // `CAPTCHA` has no default. The services take `off` only in development with the log mail sender.
    [
      'exec',
      'wrangler',
      'dev',
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--persist-to',
      state,
      '--var',
      'CAPTCHA:off',
    ],
    { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true },
  );
  keep(child, output);
  const url = `http://127.0.0.1:${port}`;
  const stop = async () => {
    await stopGroup(child);
    rmSync(state, { recursive: true, force: true });
  };
  try {
    await until(
      'the identity services to answer',
      async () => {
        if (child.exitCode !== null) throw new Error(`wrangler exited with ${child.exitCode}`);
        return (await fetch(`${url}/api/vouch/key`)).ok;
      },
      120_000,
    );
  } catch (error) {
    await stop();
    throw new Error(`${(error as Error).message}\n--- identity services output ---\n${output.join('').slice(-4_000)}`);
  }
  const mails = () =>
    output
      .join('')
      .split('\n')
      .flatMap((line) => {
        const start = line.indexOf('{"level"');
        if (start < 0 || !line.includes('email (log sender')) return [];
        try {
          const mail = JSON.parse(line.slice(start)) as { to: string; text: string };
          const code = mail.text.match(/\b(\d{6})\b/)?.[1];
          return code ? [{ to: mail.to, code }] : [];
        } catch {
          return [];
        }
      });
  return {
    url,
    port,
    log: () => output.join(''),
    codeFor: (email, timeout = 30_000) =>
      until(
        `the code mailed to ${email}`,
        () =>
          mails()
            .filter((m) => m.to === email)
            .at(-1)?.code,
        timeout,
      ),
    stop,
  };
}

// ───────────────────────────── identity store ─────────────────────────────

export interface Store {
  url: string;
  /** The head key as a multikey, as an executor's `identity.storeKeys` takes it. */
  key: string;
  log(): string;
  stop(): Promise<void>;
}

export interface StoreOptions {
  /** The pages that call it from a browser (CORS): the app's and the identity site's origins. */
  origins: string[];
  services: Services;
}

/**
 * A real identity-store on a fresh database. It admits a new key log only with a vouching token that
 * the services redeem: `VOUCH_REQUIRED=true`, the services' own (http) origin, the store's credential
 * there and the vouching key it takes notes from.
 */
export async function startStore({ origins, services }: StoreOptions): Promise<Store> {
  const dir = mkdtempSync(path.join(tmpdir(), 'we-live-web-store-'));
  const output: string[] = [];
  const child = spawn(program('identity-store'), ['serve'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      IDENTITY_STORE_DB: path.join(dir, 'store.sqlite'),
      IDENTITY_STORE_KEY: path.join(dir, 'store-key'),
      IDENTITY_STORE_LISTEN: `127.0.0.1:${await freePort()}`,
      // A cheap proof of work, and a bucket that does not throttle a test's quick writes.
      POW_BITS: '8',
      IDENTITY_BURST: '100',
      CORS_ORIGINS: origins.join(','),
      IDENTITY_SERVICES: services.url,
      VOUCH_CREDENTIAL: VOUCH_STORE_CREDENTIAL,
      VOUCH_KEYS: VOUCH_KEY,
      VOUCH_REQUIRED: 'true',
    },
  });
  keep(child, output);
  const ready = await new Promise<RegExpMatchArray>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`identity-store did not start in 30 s:\n${output.join('')}`)),
      30_000,
    );
    const lines = readline.createInterface({ input: child.stdout! });
    lines.on('line', (line) => {
      const match = line.match(/listening on (\S+) store-key (\S+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match);
      }
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`identity-store exited with ${code}:\n${output.join('')}`));
    });
  });
  return {
    url: ready[1],
    key: ready[2],
    log: () => output.join(''),
    stop: async () => {
      await stopChild(child);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** A key log's page as the store serves it: the events (their `add` lists the device keys) and the note of the vouching. */
export interface LogPage {
  head: { seq: number };
  events: Array<{ op: string; add?: Array<{ id: string; sign: string; enc: string }> }>;
  note?: unknown;
  vouched?: boolean;
}

export async function readLog(store: Store, scid: string): Promise<LogPage> {
  const response = await fetch(`${store.url}/v1/logs/${encodeURIComponent(scid)}`);
  if (!response.ok) throw new Error(`GET /v1/logs/${scid}: ${response.status} ${await response.text()}`);
  return (await response.json()) as LogPage;
}

/** The device keys a log lists (an `incept` or `add` event names them). */
export function deviceKeys(page: LogPage) {
  return page.events.flatMap((event) => event.add ?? []);
}

/** One call as a stranger, past the client, which has no function for a call that is gone: the refusal, or null. */
export async function refusalOf(executor: Executor, type: string, params: unknown) {
  const socket = new WebSocket(`${executor.url.replace('http', 'ws')}/api/v1/ws`);
  try {
    const answer = new Promise<{ error?: { code: number; message: string } }>((resolve, reject) => {
      socket.onerror = () => reject(new Error(`no socket to ${executor.url}`));
      socket.onopen = () => socket.send(JSON.stringify({ id: type, type, params }));
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(String(data));
        if (message.id === type) resolve(message);
      };
    });
    return (await within(answer, 10_000, type)).error ?? null;
  } finally {
    socket.close();
  }
}

/** What the test build of `@coasys/identity-wasm` can do and the package cannot: sign any statement with the master key. */
export interface Forgery {
  signKeyStatement(words: string[], statement: Record<string, unknown>): unknown;
}

/**
 * That build, from the folder `AD4M_IDENTITY_WASM_TEST` names: `identity-wasm/pkg-test` of an ad4m checkout, after
 * `pnpm --filter @coasys/identity-wasm build:test-forgery` there. Undefined when it is not there.
 */
export async function loadForgery(): Promise<Forgery | undefined> {
  const dir = process.env.AD4M_IDENTITY_WASM_TEST;
  if (!dir || !existsSync(path.join(dir, 'identity.js'))) return undefined;
  const built = (await import(pathToFileURL(path.join(dir, 'identity.js')).href)) as Forgery & {
    default(from: { module_or_path: Buffer }): Promise<unknown>;
  };
  await built.default({ module_or_path: readFileSync(path.join(dir, 'identity_bg.wasm')) });
  return built;
}

/** The scid of a `did:scid:...` (or the last segment of any DID the executor reports). */
export const scidOf = (did: string) => did.split(':').at(-1)!;

// ───────────────────────────── executors ─────────────────────────────

/**
 * The universe of every executor here: `local` names services on this computer only. The build's own
 * universe (`development`) names deployed ones: its first run would mail through the live identity services.
 */
const UNIVERSE = 'local';

/** What the executors of one run share. */
export interface Universe {
  /** The local seed, which names no identity services: its custody service asks for no email. */
  seed: string;
  /** The same seed with this run's identity services, as a deployed universe's seed names its own. */
  seedWithServices: string;
  /** The executors' working folder. The local languages may keep files there, which is how one finds what the other published. */
  shared: string;
  /** The settings of those languages, by address. */
  languageSettings: Record<string, { storagePath: string }>;
  stop(): void;
}

/** The address of a language bundle: the executor's, of which a seed gives the text and not the address. */
function languageAddress(bundle: string): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const cid = Buffer.concat([Buffer.from([1, 0, 0x12, 0x20]), createHash('sha256').update(bundle).digest()]);
  let text = '';
  for (let rest = BigInt(`0x${cid.toString('hex')}`); rest > 0n; rest /= 58n)
    text = alphabet[Number(rest % 58n)] + text;
  return `Qmz${text}`;
}

/** The local seed as the executor itself writes it, and a copy of it with the identity services of this run. */
export function startUniverse(services: Services): Universe {
  // The executor's working folder must have its real name: a language's files are checked against it.
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'we-live-universe-')));
  const init = spawnSync(
    program('ad4m-executor'),
    ['init', '--data-path', path.join(dir, 'init'), '--universe', UNIVERSE],
    { encoding: 'utf8' },
  );
  if (init.status !== 0) throw new Error(`ad4m-executor init failed: ${init.stderr || init.error}`);
  const seed = path.join(dir, 'init', 'mainnet_seed.seed');
  const content = JSON.parse(readFileSync(seed, 'utf8'));
  const seedWithServices = path.join(dir, 'seed-with-services.json');
  writeFileSync(seedWithServices, JSON.stringify({ ...content, identityServices: services.url }));
  const shared = path.join(dir, 'shared');
  const folder = (name: string) => {
    const storagePath = path.join(shared, name);
    mkdirSync(storagePath, { recursive: true });
    return { storagePath };
  };
  return {
    seed,
    seedWithServices,
    shared,
    languageSettings: {
      [languageAddress(content.languageLanguageBundle)]: folder('languages'),
      [content.neighbourhoodLanguage]: folder('neighbourhoods'),
      [content.agentLanguage]: folder('agents'),
    },
    stop: () => rmSync(dir, { recursive: true, force: true }),
  };
}

export interface Executor {
  url: string;
  port: number;
  adminCredential: string;
  /** The operator's client: the admin credential. */
  admin: Ad4mClient;
  log(): string;
  stop(): Promise<void>;
}

export interface ExecutorOptions {
  universe: Universe;
  store: Store;
  /** The universe names this run's identity services, so that a first run asks for the email. */
  identityServices?: boolean;
  /** A host takes more than one person: multi-user. */
  multiUser?: boolean;
  /** The desktop's custody channel, opened with this credential (the first line of stdin). */
  custodyCredential?: string;
}

/**
 * A real executor with no Holochain, on its own data folder, signed to the store. It answers on
 * `127.0.0.1` and names that origin as its own (`--public-origin`), which a key login's audience
 * must match.
 */
export async function startExecutor({
  universe,
  store,
  identityServices = false,
  multiUser = false,
  custodyCredential,
}: ExecutorOptions): Promise<Executor> {
  const binary = program('ad4m-executor');
  const dataPath = mkdtempSync(path.join(tmpdir(), 'we-live-web-'));
  const secretDir = mkdtempSync(path.join(tmpdir(), 'we-live-web-secret-'));
  const secretFile = path.join(secretDir, 'storage-secret');
  writeFileSync(secretFile, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const adminCredential = randomUUID();
  const output: string[] = [];

  const seed = identityServices ? universe.seedWithServices : universe.seed;
  const init = spawnSync(binary, ['init', '--data-path', dataPath, '--universe', UNIVERSE, '--bootstrap-seed', seed], {
    encoding: 'utf8',
  });
  if (init.status !== 0) throw new Error(`ad4m-executor init failed: ${init.stderr || init.error}`);
  for (const [address, settings] of Object.entries(universe.languageSettings)) {
    const language = path.join(dataPath, 'ad4m', 'languages', address);
    mkdirSync(language, { recursive: true });
    writeFileSync(path.join(language, 'settings.json'), JSON.stringify(settings));
  }

  // prettier-ignore
  const args = [
    'run', '--app-data-path', dataPath, '--universe', UNIVERSE, '--port', String(port),
    '--admin-credential', adminCredential, '--run-holochain', 'false', '--run-dapp-server', 'false',
    '--public-origin', url,
    ...(multiUser ? ['--enable-multi-user', 'true'] : []),
  ];
  const child = spawn(binary, args, {
    cwd: universe.shared,
    stdio: [custodyCredential ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      AD4M_STORAGE_SECRET_FILE: secretFile,
      AD4M_ALLOW_SECRET_ON_DATA_DISK: 'true',
      AD4M_IDENTITY_STORE_URL: store.url,
      AD4M_IDENTITY_STORE_KEYS: store.key,
      AD4M_EXIT_WITH_PARENT: 'true',
      ...(custodyCredential ? { AD4M_CUSTODY_CHANNEL: 'true' } : {}),
    },
  });
  if (custodyCredential) child.stdin!.end(`${custodyCredential}\n`);
  keep(child, output);
  let admin: Ad4mClient | undefined;
  const stop = async () => {
    admin?.close();
    await stopChild(child);
    rmSync(dataPath, { recursive: true, force: true });
    rmSync(secretDir, { recursive: true, force: true });
  };
  try {
    // Ready means the API answers: a client whose first socket was refused never recovers, so each
    // attempt has a client of its own.
    const deadline = Date.now() + 120_000;
    for (;;) {
      if (child.exitCode !== null) throw new Error(`the executor exited with ${child.exitCode}`);
      const client = new Ad4mClient(url, adminCredential);
      try {
        await within(Promise.resolve(client.agent.status()), 3_000, 'agent.status');
        admin = client;
        break;
      } catch {
        client.close();
        if (Date.now() > deadline) throw new Error('the executor did not answer within 120 s');
        await sleep(1_000);
      }
    }
    if (!(await admin.agent.status()).isInitialized)
      await within(admin.agent.generate('we-live'), 120_000, 'agent.generate');
  } catch (error) {
    await stop();
    throw new Error(`${(error as Error).message}\n--- executor output ---\n${output.join('').slice(-6_000)}`);
  }
  return { url, port, adminCredential, admin, log: () => output.join(''), stop };
}

/**
 * The build of ad4m's server link language (`bootstrap-languages/server-link-language/build/bundle.js`), from
 * the commit of the executor: `AD4M_SERVER_LINK_LANGUAGE`. The local universe has none, and its own link
 * language keeps a space on one executor, so two of them share a space only with this one.
 */
export const SERVER_LINK_LANGUAGE =
  process.env.AD4M_SERVER_LINK_LANGUAGE && path.resolve(process.env.AD4M_SERVER_LINK_LANGUAGE);

/** Publishes that build where every executor of the run finds it, and offers it on `executor` for new spaces. */
export async function offerServerLinkLanguage({ admin }: Executor, bundle: string) {
  const { address } = await admin.languages.publish(bundle, {
    name: 'server-link-language',
    description: 'Syncs a space through a link server',
    possibleTemplateParams: ['SERVER_URL', 'UID'],
  } as never);
  await admin.runtime.addKnownLinkLanguageTemplates([address]);
}

// ───────────────────────────── the desktop's custody ─────────────────────────────

/** A screen of the custody service, as `ad4m-custody`'s sidecar answers a step (`ad4m-custody/src/service.rs`, `Screen`). */
export interface CustodyScreen {
  screen: string;
  [key: string]: unknown;
}

export interface CustodyAnswer {
  screen: CustodyScreen;
  outcome: 'done' | 'failed' | null;
}

/**
 * The desktop app's custody service, the real `ad4m-custody` sidecar: it holds the person's master key
 * (in its own folder), reaches the person's executor on the custody channel, and walks the first run's
 * screens. Lines of JSON on stdin and stdout; the first stdin line is the custody credential.
 */
export class Custody {
  private readonly child: ChildProcess;
  private readonly dir = mkdtempSync(path.join(tmpdir(), 'we-live-custody-'));
  /** The file the stand-in browser writes the addresses it was asked to open to, one per line. */
  private readonly opened = path.join(this.dir, 'opened-urls');
  private readonly answers = new Map<number, (line: { result?: unknown; error?: unknown }) => void>();
  private nextId = 1;
  readonly stderr: string[] = [];

  constructor(executor: Executor, credential: string, universe = UNIVERSE) {
    // The email check opens a page in the system browser (`xdg-open`). A run has no browser to give it
    // to: an opener of its own, first on the PATH, writes the address down for `answerEmailPage`.
    const bin = path.join(this.dir, 'bin');
    mkdirSync(bin);
    // Single-quoted for the shell, with any quote in the path closed, escaped and reopened.
    const openedArg = `'${this.opened.replaceAll("'", `'\\''`)}'`;
    writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh\nprintf '%s\\n' "$1" >> ${openedArg}\n`, { mode: 0o755 });
    this.child = spawn(
      program('ad4m-custody'),
      ['--executor-port', String(executor.port), '--universe', universe, '--custody-dir', this.dir],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        // Where there is no Secret Service the vault is a file in `--custody-dir`. The run must neither
        // wait on the keyring of whoever runs it (it asks them to unlock it) nor leave a key in it.
        env: {
          ...process.env,
          DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent',
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
        },
      },
    );
    this.child.stderr!.on('data', (chunk) => this.stderr.push(String(chunk)));
    this.child.stdin!.write(`${credential}\n`);
    readline.createInterface({ input: this.child.stdout! }).on('line', (line) => {
      try {
        const answer = JSON.parse(line) as { id: number; result?: unknown; error?: unknown };
        this.answers.get(answer.id)?.(answer);
        this.answers.delete(answer.id);
      } catch {
        this.stderr.push(`not JSON: ${line}\n`);
      }
    });
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}, ms = 120_000): Promise<T> {
    const id = this.nextId++;
    const answer = new Promise<{ result?: unknown; error?: unknown }>((resolve) => this.answers.set(id, resolve));
    this.child.stdin!.write(`${JSON.stringify({ id, method, params })}\n`);
    const done = await within(answer, ms, `custody ${method}`);
    if (done.error) throw new Error(`custody ${method}: ${JSON.stringify(done.error)}`);
    return done.result as T;
  }

  /**
   * The first run as the desktop app walks it: make a new identity from 12 words, with the email check.
   * Each screen is answered the way a person would (write the words down, type the two asked for, give
   * the email check on the identity services' page, choose a passphrase), until the identity is ready or
   * a screen ends the step without one. `shot` is called with every screen, for the report.
   *
   * The check is on a page in the system browser, which a run has none of: this answers the page itself
   * (`answerEmailPage`), with the same calls the identity site's page makes to the services. The page
   * itself (its form, its look) is not driven here.
   */
  async createIdentity({
    email,
    servicesUrl,
    codeFor,
    shot,
  }: {
    email: string;
    /** `http://127.0.0.1:<port>`: the identity services, whose `/api/vouch` routes the page calls. */
    servicesUrl: string;
    codeFor: (email: string) => Promise<string>;
    shot?: (screen: CustodyScreen) => Promise<void>;
  }): Promise<{ did: string; keyId: string; words: string[]; screens: string[] }> {
    let words: string[] = [];
    const screens: string[] = [];
    let answer = await this.call<CustodyAnswer>('start', { step: { kind: 'create' } });
    for (let guard = 0; guard < 20; guard++) {
      const screen = answer.screen;
      screens.push(screen.screen);
      await shot?.(screen);
      let input: Record<string, unknown>;
      switch (screen.screen) {
        case 'show-words':
          words = screen.words as string[];
          input = { kind: 'words-written' };
          break;
        case 'confirm-words': {
          const positions = screen.positions as number[];
          input = { kind: 'words', answers: positions.map((position) => words[position - 1]) };
          break;
        }
        case 'check-email-in-browser': {
          // The window holds this call until the page is answered; its answer is the next screen. Both
          // promises are watched at once: a held call that fails (or times out) ends the step at once,
          // without waiting on the page, and the step is cancelled so no call is left hanging.
          const held = this.call<CustodyAnswer>('step', { input: { kind: 'wait-email-check' } });
          const page = this.answerEmailPage({ email, servicesUrl, codeFor });
          try {
            [answer] = await Promise.all([held, page]);
          } catch (error) {
            void this.call('cancel').catch(() => undefined);
            await held.catch(() => undefined);
            throw error;
          }
          if (answer.outcome === 'failed') {
            throw new Error(
              `the custody step failed on "${answer.screen.screen}" after ${screens.join(' → ')}: ${JSON.stringify(answer.screen)}\n${this.stderr.join('').slice(-1500)}`,
            );
          }
          continue;
        }
        case 'set-passphrase':
          input = { kind: 'passphrase', passphrase: 'we-live-passphrase', confirm: 'we-live-passphrase' };
          break;
        case 'identity-ready':
          return { did: screen.did as string, keyId: screen.keyId as string, words, screens };
        default:
          throw new Error(`the custody service showed "${screen.screen}": ${JSON.stringify(screen)}`);
      }
      answer = await this.call<CustodyAnswer>('step', { input });
      if (answer.outcome === 'failed') {
        throw new Error(
          `the custody step failed on "${answer.screen.screen}" after ${screens.join(' → ')}: ${JSON.stringify(answer.screen)}\n${this.stderr.join('').slice(-1500)}`,
        );
      }
    }
    throw new Error(`the first run did not end in 20 screens: ${screens.join(' → ')}`);
  }

  /**
   * Does what the identity services' page does for the person: reads the address custody opened (its
   * `did`, `state` and `return`), has the services mail a code to `email`, trades the code from the
   * mail for the one-use token, and sends the token to `return`, where custody listens.
   */
  async answerEmailPage({
    email,
    servicesUrl,
    codeFor,
  }: {
    email: string;
    servicesUrl: string;
    codeFor: (email: string) => Promise<string>;
  }) {
    const opened = await until('custody to open the email page', () => {
      const lines = readFileSync(this.opened, 'utf8').split('\n').filter(Boolean);
      return lines.at(-1);
    });
    const page = new URL(opened);
    // Custody must open the email page of the universe's identity services, not only an address with
    // the right query.
    const expected = new URL('email', servicesUrl.endsWith('/') ? servicesUrl : `${servicesUrl}/`);
    if (page.origin !== expected.origin || page.pathname !== expected.pathname) {
      throw new Error(`custody opened ${page.origin}${page.pathname}, not the email page ${expected.href}`);
    }
    const did = page.searchParams.get('did');
    const state = page.searchParams.get('state');
    const back = page.searchParams.get('return');
    if (!did || !state || !back) throw new Error(`the email page address is missing a part: ${page.search}`);
    const post = (route: string, body: unknown) =>
      fetch(`${servicesUrl}/api/vouch/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const started = await post('email/start', { email, did });
    if (started.status !== 202) throw new Error(`email/start answered ${started.status}`);
    const verified = await post('email/verify', { email, did, code: await codeFor(email) });
    if (verified.status !== 200) throw new Error(`email/verify answered ${verified.status}`);
    const { token } = (await verified.json()) as { token: string };
    const returned = new URL(back);
    returned.searchParams.set('state', state);
    returned.searchParams.set('token', token);
    const sent = await fetch(returned);
    if (!sent.ok) throw new Error(`custody answered the page with ${sent.status}`);
  }

  async stop() {
    this.child.stdin!.end();
    await stopChild(this.child, 5_000);
    rmSync(this.dir, { recursive: true, force: true });
  }
}

// ───────────────────────────── the test holder ─────────────────────────────

/**
 * ad4m's test holder (`ad4m-identity-client/examples/holder.rs`): its identity client over JSON lines, with
 * master keys in memory. It makes an identity the way the executor's own client does, with no email
 * check, which is what the refusal of a new log without a vouching token needs. The commands are listed
 * at the top of the example.
 */
export class Holder {
  private readonly child: ChildProcess;
  private readonly answers: string[] = [];
  private readonly waiting: ((line: string) => void)[] = [];
  readonly stderr: string[] = [];

  constructor() {
    this.child = spawn(program('holder'), [], { stdio: ['pipe', 'pipe', 'pipe'] });
    this.child.stderr!.on('data', (chunk) => this.stderr.push(String(chunk)));
    readline.createInterface({ input: this.child.stdout! }).on('line', (line) => {
      const next = this.waiting.shift();
      if (next) next(line);
      else this.answers.push(line);
    });
  }

  /** One command; resolves with its answer, rejects with its `error`. */
  async send<T = Record<string, unknown>>(command: Record<string, unknown>, ms = 120_000): Promise<T> {
    this.child.stdin!.write(`${JSON.stringify(command)}\n`);
    const line = this.answers.length
      ? this.answers.shift()!
      : await within(new Promise<string>((resolve) => this.waiting.push(resolve)), ms, `holder ${String(command.cmd)}`);
    const answer = JSON.parse(line);
    if (answer?.error) throw new Error(`holder ${String(command.cmd)}: ${answer.error}`);
    return answer as T;
  }

  async stop() {
    this.child.stdin!.end();
    await stopChild(this.child, 3_000);
  }
}

// ───────────────────────────── link server ─────────────────────────────

export const LINK_SERVER = process.env.WE_LINK_SERVER ?? 'http://127.0.0.1:3456';

/**
 * The link server spaces sync through. It is a program of its own (ad4m's `link-server`, run in Docker
 * as `ad4m-test-link-server`, or by the `ad4m-link-server` action in CI): the suite checks it answers and
 * does not start it, because it has state of its own and other runs may use it.
 */
export async function checkLinkServer(url = LINK_SERVER) {
  const answer = await fetch(`${url}/health`).catch((error) => {
    throw new Error(`The link server at ${url} does not answer (${error}). Start it, or set WE_LINK_SERVER.`);
  });
  if (!answer.ok) throw new Error(`The link server at ${url} answered ${answer.status} to /health`);
  return url;
}

/** A copy of the seed whose new shared spaces sync through `linkServerUrl`, as the `ad4m-link-server` action writes. */
export function seedWithLinkServer(linkServerUrl: string): string {
  const from = process.env.WE_SEED ?? path.join(ROOT, 'we-seed.json');
  const seed = JSON.parse(readFileSync(from, 'utf8'));
  seed.ad4m = { ...seed.ad4m, linkServerUrl };
  const dir = mkdtempSync(path.join(tmpdir(), 'we-live-seed-'));
  const to = path.join(dir, path.basename(from));
  writeFileSync(to, JSON.stringify(seed, null, 2));
  return to;
}

// ───────────────────────────── identity site, web app ─────────────────────────────────

export interface Served {
  origin: string;
  stop(): Promise<void>;
}

export function listen(port: number, handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

const closing = (server: http.Server) => () =>
  new Promise<void>((done) => {
    server.closeAllConnections();
    server.close(() => done());
  });

export interface SiteOptions {
  port: number;
  appOrigin: string;
  store: Store;
  services: Services;
}

/**
 * The identity site (`apps/identity-site` in the identity services checkout, `servicesDir()`): built with `COASYS_ENV=e2e` for these origins (the build takes
 * them from `COASYS_E2E_ENDPOINTS`), and served as Cloudflare Pages serves it: its `_headers` applied, and
 * `/api/*` routed to the identity services, as the deployment routes it to the Worker. The app's origin
 * is the one allowed to embed `/connect`.
 */
export async function startSite({ port, appOrigin, store, services }: SiteOptions): Promise<Served> {
  const origin = `http://127.0.0.1:${port}`;
  const dist = mkdtempSync(path.join(tmpdir(), 'we-live-site-'));
  const endpoints = {
    authDomain: origin,
    store: store.url,
    storeKey: `did:key:${store.key}`,
    identityServices: origin,
    apps: { [appOrigin]: 'Coasys' },
    // The popup talks to the host the person picks, on this computer.
    connectExtra: ['http://127.0.0.1:*', 'ws://127.0.0.1:*'],
  };
  const build = spawnSync('pnpm', ['exec', 'vite', 'build', '--outDir', dist, '--emptyOutDir'], {
    cwd: path.join(servicesDir(), 'apps', 'identity-site'),
    env: { ...process.env, NODE_ENV: undefined, COASYS_ENV: 'e2e', COASYS_E2E_ENDPOINTS: JSON.stringify(endpoints) },
    encoding: 'utf8',
  });
  if (build.status !== 0) {
    rmSync(dist, { recursive: true, force: true });
    throw new Error(`the identity site did not build:\n${build.stdout}\n${build.stderr}`);
  }
  const rules = parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8'));
  const matches = (rule: string, url: string) =>
    rule.endsWith('/*') ? url.startsWith(rule.slice(0, -1)) : rule === url;
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.svg': 'image/svg+xml',
  };
  const server = await listen(port, (request, response) => {
    const url = new URL(request.url ?? '/', origin);
    if (url.pathname.startsWith('/api/')) {
      // The deployment routes `/api/*` to the Worker: so does this.
      const forward = http.request(
        `${services.url}${url.pathname}${url.search}`,
        { method: request.method, headers: { ...request.headers, host: new URL(services.url).host } },
        (upstream) => {
          response.writeHead(upstream.statusCode ?? 502, upstream.headers);
          upstream.pipe(response);
        },
      );
      forward.on('error', () => response.writeHead(502).end());
      request.pipe(forward);
      return;
    }
    let file = path.join(dist, url.pathname);
    if (!existsSync(file) || !path.extname(url.pathname)) file = path.join(dist, url.pathname, 'index.html');
    if (!existsSync(file)) return void response.writeHead(404).end();
    const headers = Object.assign(
      { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' },
      ...rules.filter((r) => matches(r.path, url.pathname.replace(/\/$/, '') || '/')).map((r) => r.headers),
    );
    response.writeHead(200, headers).end(readFileSync(file));
  });
  return {
    origin,
    stop: async () => {
      await closing(server)();
      rmSync(dist, { recursive: true, force: true });
    },
  };
}

export interface App {
  /** The page's origin: `localhost` is a secure context. */
  origin: string;
  log(): string;
  stop(): Promise<void>;
}

export interface AppOptions {
  port: number;
  identityOrigin: string;
  /** The seed: its `ad4m.linkServerUrl` is where new shared spaces sync. */
  seed: string;
}

/**
 * The web app under Vite, built for these services: `COASYS_ENV=e2e` takes its two origins from
 * `COASYS_E2E_ENDPOINTS` (`apps/we-web/config/endpoints.mjs`), so Connect opens the identity site that
 * this run serves.
 */
export async function startApp({ port, identityOrigin, seed }: AppOptions): Promise<App> {
  const origin = `http://localhost:${port}`;
  const output: string[] = [];
  const child = spawn('pnpm', ['exec', 'vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: APP_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      NODE_ENV: undefined,
      COASYS_ENV: 'e2e',
      COASYS_E2E_ENDPOINTS: JSON.stringify({
        appOrigin: origin,
        identityOrigin,
      }),
      WE_SEED: seed,
    },
    detached: true,
  });
  keep(child, output);
  try {
    await until(
      'the web app to answer',
      async () => {
        if (child.exitCode !== null) throw new Error(`vite exited with ${child.exitCode}:\n${output.join('')}`);
        return (await fetch(origin)).ok;
      },
      120_000,
    );
  } catch (error) {
    await stopGroup(child);
    throw new Error(`${(error as Error).message}\n--- vite output ---\n${output.join('').slice(-4_000)}`);
  }
  return { origin, log: () => output.join(''), stop: () => stopGroup(child) };
}

/** A port for the app, free a moment ago: the store and the site need it before the app starts. */
export const appPort = freePort;
