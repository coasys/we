/**
 * ad4m's identity programs, for the tests that make tenants on a host: a real `identity-store` on a
 * fresh database, and the test holder (`ad4m-identity-client/examples/holder.rs`: the identity
 * client's flows over JSON lines, with the person's master key in its memory). A host has no email
 * and password sign-up: a tenant is a person's identity that joins with a key, and these are the
 * two programs that make one.
 *
 * Where they are: `AD4M_TARGET_DIR`, a `target/debug` or `target/release` folder of an ad4m build
 * that has `identity-store` and `examples/holder` (CI's `ad4m-identity-tools` action writes one); or
 * `AD4M_IDENTITY_STORE` and `AD4M_HOLDER` for each program. Nothing is built or fetched here.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { within } from './waits.mjs';

/** The prefix of the store's data directory; like `DATA_PREFIX` of the executors, it is how a leftover is found and cleaned. */
export const STORE_PREFIX = 'we-live-web-store-';

/** The path of `name` (`identity-store` or `holder`), or an error that says how to point at it. */
export function identityProgram(name, env = process.env) {
  const own = name === 'holder' ? env.AD4M_HOLDER : env.AD4M_IDENTITY_STORE;
  const target = env.AD4M_TARGET_DIR;
  const found = own || (target ? (name === 'holder' ? join(target, 'examples', 'holder') : join(target, name)) : '');
  if (!found || !existsSync(found)) {
    throw new Error(
      `No ${name}${found ? ` at ${found}` : ''}. Set AD4M_TARGET_DIR to a target/debug or target/release folder of an ` +
        'ad4m build that has identity-store and the holder example, or AD4M_IDENTITY_STORE and AD4M_HOLDER to the programs.',
    );
  }
  return found;
}

/** Stops a child: SIGTERM, then SIGKILL once it has not gone in `ms`. */
async function stopChild(child, ms = 10_000) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise((done) => child.once('exit', () => done()));
  child.kill('SIGTERM');
  await Promise.race([gone, new Promise((done) => setTimeout(done, ms))]);
  if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  await gone;
}

/**
 * A running identity-store on a database of its own, listening on `port`. Resolves with its `url`,
 * its `key` and `executorEnv()`, the settings that point an executor at it.
 */
export async function startIdentityStore(port, { env = process.env } = {}) {
  const dir = mkdtempSync(join(tmpdir(), STORE_PREFIX));
  const output = [];
  const child = spawn(identityProgram('identity-store', env), ['serve'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...env,
      IDENTITY_STORE_DB: join(dir, 'store.sqlite'),
      IDENTITY_STORE_KEY: join(dir, 'store-key'),
      IDENTITY_STORE_LISTEN: `127.0.0.1:${port}`,
      // A cheap proof of work, and a bucket that does not throttle a test's quick writes.
      POW_BITS: '8',
      IDENTITY_BURST: '100',
    },
  });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  const orphanGuard = () => child.kill('SIGKILL');
  process.once('exit', orphanGuard);
  let ready;
  try {
    ready = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('identity-store did not start in 30 s')), 30_000);
      createInterface({ input: child.stdout }).on('line', (line) => {
        const match = line.match(/listening on (\S+) store-key (\S+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match);
        }
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`identity-store exited with ${code}`));
      });
    });
  } catch (error) {
    await stopChild(child);
    process.off('exit', orphanGuard);
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`${error.message}\n--- identity-store output ---\n${output.join('').slice(-4_000)}`);
  }
  const [, url, key] = ready;
  return {
    url,
    key,
    executorEnv: () => ({ AD4M_IDENTITY_STORE_URL: url, AD4M_IDENTITY_STORE_KEYS: key }),
    async stop() {
      await stopChild(child);
      process.off('exit', orphanGuard);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The test holder: the identity client's flows over JSON lines. */
export class Holder {
  #child;
  #answers = [];
  #waiting = [];

  constructor(env = process.env) {
    this.#child = spawn(identityProgram('holder', env), [], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface({ input: this.#child.stdout }).on('line', (line) => {
      const next = this.#waiting.shift();
      if (next) next(line);
      else this.#answers.push(line);
    });
  }

  /** Sends one command; resolves with its answer, rejects with its `error`. */
  async send(command, ms = 120_000) {
    this.#child.stdin.write(`${JSON.stringify(command)}\n`);
    const line = this.#answers.length
      ? this.#answers.shift()
      : await within(new Promise((resolve) => this.#waiting.push(resolve)), ms, `holder ${command.cmd}`);
    const answer = JSON.parse(line);
    if (answer?.error) throw new Error(`holder ${command.cmd}: ${answer.error}`);
    return answer;
  }

  async stop() {
    this.#child.stdin.end();
    await stopChild(this.#child);
  }
}
