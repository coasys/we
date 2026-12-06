/**
 * The run's own desktop session: a D-Bus session bus (`dbus-run-session`) and a runtime folder
 * (`XDG_RUNTIME_DIR`) made for the run. Every service the bus starts on demand (a keyring, a desktop
 * portal) starts in that folder, so none of them finds the person's own keyring and serves it to
 * the app under test.
 *
 * Each app a scenario launches gets a session bus of its own inside that (`startAppBus`), in the
 * app's own runtime folder: what one app's bus starts on demand (the portal, a Secret Service) is
 * gone with it, so the next app, or a keyring the driver starts, never meets it. A keyring the driver
 * starts on it (`startKeyring`) is searched there too (`secretServiceItems`).
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Proc } from './world/proc.ts';

const INSIDE = 'WE_ACCEPTANCE_SESSION';

/**
 * Inside the run's session, answers true. Outside it, runs this same command again inside a new one,
 * waits for it, exits with its status, and answers false.
 */
export async function inSession(): Promise<boolean> {
  if (process.env[INSIDE] === '1') return true;
  const runtime = mkdtempSync(join(tmpdir(), 'we-acceptance-run-'));
  const child = spawn('dbus-run-session', ['--', process.execPath, ...process.execArgv, ...process.argv.slice(1)], {
    stdio: 'inherit',
    env: { ...process.env, [INSIDE]: '1', XDG_RUNTIME_DIR: runtime },
  });
  const status = await new Promise<number>((resolve) => {
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    child.on('error', (error) => {
      console.error(`dbus-run-session: ${error.message}`);
      resolve(2);
    });
  });
  unmountUnder(runtime);
  rmSync(runtime, { recursive: true, force: true });
  process.exitCode = status;
  return false;
}

/**
 * Services the bus started mount FUSE file systems in the runtime folder (the desktop portal's
 * `doc`, gvfs). They outlive the bus as stale mounts, and a removal through one fails, so this
 * detaches each mount under `dir` first.
 */
export function unmountUnder(dir: string): void {
  let mounts: string[];
  try {
    mounts = readFileSync('/proc/self/mounts', 'utf8')
      .split('\n')
      .map((line) => (line.split(' ')[1] ?? '').replace(/\\040/g, ' '))
      .filter((point) => point.startsWith(`${dir}/`));
  } catch {
    return;
  }
  for (const point of mounts) {
    spawnSync('fusermount3', ['-u', '-z', point], { stdio: 'ignore' });
  }
}

/** What starts a process that stops with its owner: `LocalWorld.spawn`, or a `Proc` in a test. */
export type SpawnProc = (
  label: string,
  command: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv },
) => Proc;

export interface AppBus {
  /** The bus's `DBUS_SESSION_BUS_ADDRESS`. */
  address: string;
  proc: Proc;
}

/**
 * A D-Bus session bus of one app's own, listening in `runtime` and started with `env` — so the
 * services it starts on demand get that app's home and runtime folder. Answers once it is accepting
 * connections.
 */
export async function startAppBus(
  spawnProc: SpawnProc,
  label: string,
  runtime: string,
  env: NodeJS.ProcessEnv,
): Promise<AppBus> {
  const proc = spawnProc(
    label,
    'dbus-daemon',
    [
      '--session',
      '--nofork',
      '--nopidfile',
      '--nosyslog',
      `--address=unix:path=${join(runtime, 'bus')}`,
      '--print-address=1',
    ],
    { env },
  );
  const address = (await proc.waitFor((line) => line.startsWith('unix:'), 10_000, 'bus address')).trim();
  return { address, proc };
}

/** A Secret Service on a bus of `env`'s, unlocked as a login would unlock it. */
export async function startKeyring(spawnProc: SpawnProc, env: NodeJS.ProcessEnv): Promise<Proc> {
  if (!env.DBUS_SESSION_BUS_ADDRESS) {
    throw new Error('vault "os" needs a D-Bus session: run the acceptance world under dbus-run-session');
  }
  const keyring = spawnProc(
    'gnome-keyring',
    'sh',
    [
      '-c',
      'printf "%s" "$KEYRING_PASSWORD" | exec gnome-keyring-daemon --foreground --replace --unlock --components=secrets',
    ],
    {
      env: { ...env, KEYRING_PASSWORD: 'acceptance-keyring' },
    },
  );
  // Ready when the Secret Service owns its name on the bus: the daemon prints no line for that.
  const deadline = Date.now() + 15_000;
  while (!secretServiceOnBus(env)) {
    if (keyring.exit) {
      // What is still in its pipes is read first: the last lines say why it ended.
      await keyring.done();
      throw new Error(`the keyring exited before it served secrets; last lines:\n${keyring.tail(30)}`);
    }
    if (Date.now() > deadline) {
      await keyring.stop();
      throw new Error(`the keyring did not serve secrets within 15 s; last lines:\n${keyring.tail(30)}`);
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return keyring;
}

function secretServiceOnBus(env: NodeJS.ProcessEnv): boolean {
  const reply = spawnSync(
    'dbus-send',
    [
      '--session',
      '--print-reply',
      '--dest=org.freedesktop.DBus',
      '/org/freedesktop/DBus',
      'org.freedesktop.DBus.NameHasOwner',
      'string:org.freedesktop.secrets',
    ],
    { env, encoding: 'utf8' },
  );
  return reply.status === 0 && reply.stdout.includes('boolean true');
}

/**
 * The object paths of the items in a bus's Secret Service that carry these attributes, locked or
 * not. It searches only: it reads no secret and unlocks nothing. Neither a name nor a value may
 * hold a comma, which is how `dbus-send` separates them.
 */
export function secretServiceItems(address: string, attributes: Record<string, string>): string[] {
  const reply = spawnSync(
    'dbus-send',
    [
      `--bus=${address}`,
      '--print-reply',
      '--dest=org.freedesktop.secrets',
      '/org/freedesktop/secrets',
      'org.freedesktop.Secret.Service.SearchItems',
      `dict:string:string:${Object.entries(attributes).flat().join(',')}`,
    ],
    { encoding: 'utf8', timeout: 10_000 },
  );
  if (reply.status !== 0) {
    throw new Error(`the Secret Service did not answer a search: ${reply.stderr?.trim() || reply.error?.message}`);
  }
  return [...reply.stdout.matchAll(/object path "([^"]+)"/g)].map((m) => m[1]);
}
