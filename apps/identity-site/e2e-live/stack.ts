/**
 * The processes of the live Connect suite, each the real thing: ad4m's identity-store, two ad4m
 * executors (the host, and the person's own with the custody channel), the test holder that acts as
 * the desktop's custody service, and the two built sites. Nothing here fakes a component under test.
 *
 * The one stand-in is the registry (`registryListener`): a static answer in the real format.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { Ad4mClient } from '@coasys/ad4m';

import { listen, siteListener } from '../e2e/servers.ts';
import { parseHeaders } from '../headers.ts';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

/** The same local places as the fake-server suite: the site is built for them (`config/e2e.json`). */
export const PORTS = { site: 4400, registry: 4401, store: 4402, app: 4410 };
export const SITE = `http://127.0.0.1:${PORTS.site}`;
export const REGISTRY = `http://127.0.0.1:${PORTS.registry}`;
export const APP_ORIGIN = `http://localhost:${PORTS.app}`;
/** The id the web app registers under (`apps/we-web/src/platform/endpoints.ts`). */
export const APP_ID = 'coasys-app';

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Resolves with `promise`, or rejects naming `what` once `ms` have passed. */
export function within<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(`${what} took longer than ${ms / 1000} s`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** Polls `read` until it answers something other than `undefined`/`false`; says what it waited for when it does not. */
export async function until<T>(
  what: string,
  read: () => Promise<T | undefined | false> | T | undefined | false,
  timeoutMs = 60_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  for (;;) {
    try {
      const value = await read();
      if (value !== undefined && value !== false) return value;
    } catch (error) {
      last = error;
    }
    if (Date.now() > deadline) throw new Error(`Waited ${timeoutMs / 1000} s for ${what}${last ? `: ${last}` : ''}`);
    await sleep(300);
  }
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => done(port));
    });
  });
}

/**
 * Where a program of the pinned ad4m is. `AD4M_TARGET_DIR` is the `target/release` folder of an
 * ad4m build (CI's `ad4m-identity-tools` action writes one); `AD4M_EXECUTOR` names the executor
 * alone, as everywhere else in WE, and otherwise `scripts/ad4m-executor.mjs` finds the pinned one.
 * `AD4M_IDENTITY_STORE` and `AD4M_HOLDER` name those two programs alone (the holder must take an
 * `address` in `confirm`, as the `.github/actions/ad4m-identity-tools` build does).
 */
export function program(name: 'ad4m-executor' | 'identity-store' | 'holder'): string {
  const target = process.env.AD4M_TARGET_DIR;
  let found: string | undefined;
  if (name === 'ad4m-executor') {
    if (process.env.AD4M_EXECUTOR) found = process.env.AD4M_EXECUTOR;
    else if (target) found = path.join(target, name);
    else {
      const chosen = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'ad4m-executor.mjs'), '--path'], {
        encoding: 'utf8',
      });
      found = chosen.stdout.trim();
    }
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
        'builds them), or AD4M_EXECUTOR for the executor alone.',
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

/** A real identity-store on a fresh database, at the port the site is built for. */
export async function startStore(): Promise<Store> {
  const dir = mkdtempSync(path.join(tmpdir(), 'we-live-web-store-'));
  const output: string[] = [];
  const child = spawn(program('identity-store'), ['serve'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      IDENTITY_STORE_DB: path.join(dir, 'store.sqlite'),
      IDENTITY_STORE_KEY: path.join(dir, 'store-key'),
      IDENTITY_STORE_LISTEN: `127.0.0.1:${PORTS.store}`,
      // A cheap proof of work, and a bucket that does not throttle a test's quick writes.
      POW_BITS: '8',
      IDENTITY_BURST: '100',
      // The frame calls the store from the site's origin.
      CORS_ORIGINS: SITE,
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

const serve = listen;

/**
 * The registry, as a static answer in the real format (`GET /v1/connect/apps/{appId}`): the one
 * stand-in of the suite. The platform's registry is not part of this repository, and the
 * executor no longer reads it; only the Connect site does, to check which page is asking.
 */
export function registryListener(): Promise<http.Server> {
  return serve(PORTS.registry, (req, res) => {
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    const id = decodeURIComponent(new URL(req.url ?? '/', REGISTRY).pathname.split('/').pop() ?? '');
    if (req.method === 'OPTIONS') return void res.writeHead(204, cors).end();
    if (id !== APP_ID) return void res.writeHead(404, cors).end('{}');
    res
      .writeHead(200, { ...cors, 'content-type': 'application/json' })
      .end(JSON.stringify({ appId: APP_ID, name: 'Coasys', origins: [APP_ORIGIN], firstParty: true }));
  });
}

/**
 * Builds the Connect site for the local places of `config/e2e.json`, trusting the store this run
 * started: the key it signs with is new at every start, and the site's `storeKey` is the one it
 * accepts a record from.
 */
export function buildSite(store: Store, outDir: string) {
  const site = path.join(ROOT, 'apps', 'identity-site');
  const built = spawnSync('pnpm', ['exec', 'vite', 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: site,
    encoding: 'utf8',
    env: { ...process.env, COASYS_ENV: 'e2e', COASYS_STORE_KEY: `did:key:${store.key}` },
  });
  if (built.status !== 0) throw new Error(`The site did not build:\n${built.stdout}\n${built.stderr}`);
}

/** The built site on its own origin, with its `_headers` applied. */
export const siteServer = (dist: string) => listen(PORTS.site, siteListener(dist));

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/**
 * The built web app on its own origin, as a deployment serves it: with the headers its build wrote
 * to `_headers`, the production policy of `@we/csp` among them. Its `frame-src` names the two
 * production auth domains; this adds the one local origin of the Connect site, and nothing else
 * changes.
 */
export async function appListener(dist: string): Promise<http.Server> {
  const root = path.resolve(dist);
  if (!existsSync(path.join(root, 'index.html'))) {
    throw new Error(`No web build at ${root}. Build it first: COASYS_ENV=e2e pnpm build:web`);
  }
  const headers = parseHeaders(readFileSync(path.join(root, '_headers'), 'utf8')).find((r) => r.path === '/*')!.headers;
  // The site goes first in the list: in the page's `<meta>` the quotes are entities, and their `;` ends no source.
  const allow = (policy: string) => policy.replace('frame-src ', `frame-src ${SITE} `);
  const csp = allow(headers['Content-Security-Policy']);
  // The page carries the same policy as a `<meta>` tag, and a page answers to both.
  const page = readFileSync(path.join(root, 'index.html'), 'utf8');
  const index = allow(page);
  if (csp === headers['Content-Security-Policy'] || index === page) {
    throw new Error('The web build has no frame-src to add the local Connect site to');
  }
  return serve(PORTS.app, (req, res) => {
    const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url ?? '/', APP_ORIGIN).pathname)));
    const sent = { ...headers, 'Content-Security-Policy': csp };
    if (file.startsWith(root + path.sep) && existsSync(file) && path.extname(file)) {
      res.writeHead(200, { ...sent, 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    } else {
      res.writeHead(200, { ...sent, 'content-type': 'text/html' }).end(index);
    }
  });
}
