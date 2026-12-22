/**
 * The processes of the live sign-in suite, each the real thing: ad4m's identity-store, two ad4m
 * executors (the host, and the person's own with the custody channel), the test holder that acts as
 * the desktop's custody service, and the web app itself under Vite, built for that store. Nothing
 * here fakes a component under test.
 *
 * What `@we/e2e` already has is used from there: free ports, the waits, the executor binary the
 * rest of WE's tests run. Its `startExecutor` is not: it runs the `local` universe with no identity
 * store, and a person's key login needs the build's own universe, the store and a public origin.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { Ad4mClient } from '@coasys/ad4m';
import { executorBinary } from '@we/e2e/env';
import { freePort } from '@we/e2e/executor';
import { sleep, until as poll, within } from '@we/e2e/waits';

export { sleep, within };

export const APP_DIR = path.resolve(import.meta.dirname, '..');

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

/**
 * Where a program of the pinned ad4m is. `AD4M_TARGET_DIR` is the `target/release` folder of an
 * ad4m build (CI's `ad4m-identity-tools` action writes one); `AD4M_EXECUTOR` names the executor
 * alone, as everywhere else in WE (`@we/e2e`'s `executorBinary` otherwise finds the pinned one).
 * `AD4M_IDENTITY_STORE` and `AD4M_HOLDER` name those two programs alone (the holder must take an
 * `address` in `confirm`, as the `.github/actions/ad4m-identity-tools` build does).
 */
export function program(name: 'ad4m-executor' | 'identity-store' | 'holder'): string {
  const target = process.env.AD4M_TARGET_DIR;
  let found: string | undefined;
  if (name === 'ad4m-executor') {
    found = process.env.AD4M_EXECUTOR || (target ? path.join(target, name) : executorBinary());
  } else if (name === 'holder' && process.env.AD4M_HOLDER) {
    found = process.env.AD4M_HOLDER;
  } else if (name === 'identity-store' && process.env.AD4M_IDENTITY_STORE) {
    found = process.env.AD4M_IDENTITY_STORE;
  } else if (target) {
    found = name === 'holder' ? path.join(target, 'examples', 'holder') : path.join(target, name);
  }
  if (!found || !existsSync(found)) {
    throw new Error(
      `No ${name}${found ? ` at ${found}` : ''}. Set AD4M_TARGET_DIR to the target/release folder of an ad4m build ` +
        'that has the executor, identity-store and the holder example (the .github/actions/ad4m-identity-tools action ' +
        'builds them), or AD4M_EXECUTOR, AD4M_IDENTITY_STORE and AD4M_HOLDER to the programs.',
    );
  }
  return found;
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

export interface Store {
  url: string;
  /** The head key as a multikey, as an executor's `identity.storeKeys` takes it. */
  key: string;
  log(): string;
  stop(): Promise<void>;
}

/** A real identity-store on a fresh database. `appOrigin` is the page that calls it (CORS). */
export async function startStore(appOrigin: string): Promise<Store> {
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
      CORS_ORIGINS: appOrigin,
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
  store: Store;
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
  store,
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

  // The build's default universe, not `local` as the other WE test executors
  // (`packages/e2e/src/executor.mjs`): identity calls go through the agent language, and the local
  // universe's agent language serves no identity capability (`identity-append` and the rest).
  const init = spawnSync(binary, ['init', '--data-path', dataPath], { encoding: 'utf8' });
  if (init.status !== 0) throw new Error(`ad4m-executor init failed: ${init.stderr || init.error}`);

  // prettier-ignore
  const args = [
    'run', '--app-data-path', dataPath, '--port', String(port),
    '--admin-credential', adminCredential, '--run-holochain', 'false', '--run-dapp-server', 'false',
    '--public-origin', url,
    ...(multiUser ? ['--enable-multi-user', 'true'] : []),
  ];
  const child = spawn(binary, args, {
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
 * The test holder: ad4m's identity client run over JSON lines, with master keys in memory. As the
 * custody service does on a desktop, it reaches the person's executor on the custody channel,
 * makes the identity, makes offers and confirms claims. The commands are listed at the top of
 * `ad4m-identity-client/examples/holder.rs`.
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

export interface App {
  /** The page's origin: `localhost` is a secure context, which the browser's key needs. */
  origin: string;
  log(): string;
  stop(): Promise<void>;
}

/**
 * The web app under Vite, built for `store`: `VITE_COASYS_STORE` and `VITE_COASYS_STORE_KEY` are what
 * make the start screen offer "This browser" (`src/connect/config.ts`). `port` is the one the store
 * was told to answer.
 */
export async function startApp(port: number, store: Store): Promise<App> {
  const origin = `http://localhost:${port}`;
  const output: string[] = [];
  const child = spawn('pnpm', ['exec', 'vite', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: APP_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      VITE_COASYS_STORE: store.url,
      VITE_COASYS_STORE_KEY: `did:key:${store.key}`,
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

/** Vite runs under `pnpm exec`: the whole group goes, or the server outlives the run. */
async function stopGroup(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  const gone = new Promise<void>((done) => child.once('exit', () => done()));
  process.kill(-child.pid, 'SIGTERM');
  await Promise.race([gone, sleep(10_000)]);
  if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, 'SIGKILL');
  await gone;
}

/** A port for the app, free a moment ago: the store needs it before the app starts. */
export const appPort = freePort;
