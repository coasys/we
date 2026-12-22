/**
 * The real programs the link test runs against, on fresh data: ad4m's identity-store and a multi-user
 * ad4m-executor that takes people from it. `AD4M_IDENTITY_STORE` and `AD4M_EXECUTOR` name the binaries.
 */
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

import { Ad4mClient } from '@coasys/ad4m';

export interface Program {
  url: string;
  stop(): Promise<void>;
}

async function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const gone = new Promise<void>((done) => child.once('exit', () => done()));
  child.kill('SIGTERM');
  const timer = setTimeout(() => child.kill('SIGKILL'), 10_000);
  await gone;
  clearTimeout(timer);
}

export async function startStore(binary: string, port: number, origin: string): Promise<Program & { key: string }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'identity-site-store-'));
  const child = spawn(binary, ['serve'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: {
      ...process.env,
      IDENTITY_STORE_DB: path.join(dir, 'store.sqlite'),
      IDENTITY_STORE_KEY: path.join(dir, 'store-key'),
      IDENTITY_STORE_LISTEN: `127.0.0.1:${port}`,
      POW_BITS: '8',
      IDENTITY_BURST: '1000',
      CORS_ORIGINS: origin,
    },
  });
  const [, url, key] = await new Promise<RegExpMatchArray>((resolve, reject) => {
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      const match = /listening on (\S+) store-key (\S+)/.exec(line);
      if (match) resolve(match);
    });
    child.once('exit', (code) => reject(new Error(`identity-store exited with ${code}`)));
  });
  return {
    url,
    key,
    stop: async () => {
      await stopChild(child);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export async function startHost(
  binary: string,
  port: number,
  store: { url: string; key: string },
  displayName = 'Test Host',
): Promise<Program & { log(): string }> {
  const dir = mkdtempSync(path.join(tmpdir(), 'identity-site-host-'));
  const data = path.join(dir, 'data');
  const secret = path.join(dir, 'storage-secret');
  writeFileSync(secret, `${randomBytes(32).toString('hex')}\n`, { mode: 0o600 });
  const init = spawnSync(binary, ['init', '--data-path', data], { encoding: 'utf8' });
  if (init.status !== 0) throw new Error(`ad4m-executor init failed: ${init.stderr}`);
  const url = `http://127.0.0.1:${port}`;
  const admin = randomUUID();
  // prettier-ignore
  const args = [
    'run', '--app-data-path', data, '--port', String(port), '--admin-credential', admin,
    '--run-holochain', 'false', '--run-dapp-server', 'false', '--public-origin', url,
    '--enable-multi-user', 'true',
  ];
  const output: string[] = [];
  const child = spawn(binary, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      AD4M_STORAGE_SECRET_FILE: secret,
      AD4M_ALLOW_SECRET_ON_DATA_DISK: 'true',
      AD4M_IDENTITY_STORE_URL: store.url,
      AD4M_IDENTITY_STORE_KEYS: store.key,
      AD4M_EXIT_WITH_PARENT: 'true',
    },
  });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));
  const stop = async () => {
    await stopChild(child);
    rmSync(dir, { recursive: true, force: true });
  };
  const until = Date.now() + 120_000;
  for (;;) {
    // A client whose first socket was refused never recovers, so each try has its own.
    const client = new Ad4mClient(url, admin);
    try {
      const status = await Promise.race([
        client.agent.status(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('no answer')), 3000)),
      ]);
      if (!status.isInitialized) await client.agent.generate('link-test');
      await client.host.setPolicy({ signup: 'anyone', displayName } as never);
      client.close();
      return { url, stop, log: () => output.join('') };
    } catch (failure) {
      client.close();
      if (child.exitCode !== null || Date.now() > until) {
        await stop();
        throw new Error(`the host did not start (${String(failure)}):\n${output.join('').slice(-4000)}`);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}
