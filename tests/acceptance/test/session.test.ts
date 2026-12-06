import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { secretServiceItems, startAppBus, startKeyring } from '../src/session.ts';
import { groupAlive, Proc } from '../src/world/proc.ts';

const hasDbus = spawnSync('dbus-daemon', ['--version']).status === 0;
const hasKeyring = hasDbus && spawnSync('gnome-keyring-daemon', ['--version']).status === 0;
/** GLib's Python binding, with which a test can put an item in a keyring. */
const hasGio = spawnSync('python3', ['-I', '-c', 'from gi.repository import Gio']).status === 0;

/** Creates an item with one attribute in the default collection of a bus's Secret Service. */
const CREATE_ITEM = `
import sys
from gi.repository import Gio, GLib
address, name, value = sys.argv[1:]
flags = Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION
bus = Gio.DBusConnection.new_for_address_sync(address, flags, None, None)
def call(path, name, args):
    interface, method = name.rsplit('.', 1)
    return bus.call_sync('org.freedesktop.secrets', path, interface, method, args, None, 0, 10000, None).unpack()
session = call('/org/freedesktop/secrets', 'org.freedesktop.Secret.Service.OpenSession',
               GLib.Variant('(sv)', ('plain', GLib.Variant('s', ''))))[1]
properties = {
    'org.freedesktop.Secret.Item.Label': GLib.Variant('s', 'test'),
    'org.freedesktop.Secret.Item.Attributes': GLib.Variant('a{ss}', {name: value}),
}
secret = (session, b'', b'a test value', 'text/plain')
item = call('/org/freedesktop/secrets/aliases/default', 'org.freedesktop.Secret.Collection.CreateItem',
            GLib.Variant('(a{sv}(oayays)b)', (properties, secret, False)))[0]
assert item != '/', 'the keyring asked for a prompt'
`;

/** Asks a bus a question of the bus itself, and answers its reply, or null when it does not answer. */
function ask(address: string, method: string, ...args: string[]): string | null {
  const reply = spawnSync(
    'dbus-send',
    [
      `--bus=${address}`,
      '--print-reply',
      '--dest=org.freedesktop.DBus',
      '/org/freedesktop/DBus',
      `org.freedesktop.DBus.${method}`,
      ...args,
    ],
    { encoding: 'utf8', timeout: 5000 },
  );
  return reply.status === 0 ? reply.stdout : null;
}

describe.skipIf(!hasDbus)('an app’s own session bus', () => {
  const dirs: string[] = [];
  const procs: Proc[] = [];
  afterEach(async () => {
    await Promise.all(procs.splice(0).map((p) => p.stop()));
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  const start = (name: string) => {
    const runtime = mkdtempSync(join(tmpdir(), `we-acceptance-bus-${name}-`));
    dirs.push(runtime);
    return startAppBus(
      (label, command, args, options) => {
        const proc = new Proc(label, command, args, { ...options, log: join(runtime, `${label}.log`) });
        procs.push(proc);
        return proc;
      },
      `dbus-${name}`,
      runtime,
      { ...process.env, XDG_RUNTIME_DIR: runtime },
    );
  };

  it('listens in the app’s runtime folder, apart from every other app’s', async () => {
    const [a, b] = await Promise.all([start('a'), start('b')]);
    expect(a.address).toMatch(/^unix:path=.*we-acceptance-bus-a-[^/]+\/bus/);
    expect(a.address).not.toBe(b.address);
    const idA = ask(a.address, 'GetId');
    const idB = ask(b.address, 'GetId');
    expect(idA).not.toBeNull();
    expect(idB).not.toBeNull();
    expect(idA).not.toBe(idB);
  });

  it('is gone once it is stopped', async () => {
    const bus = await start('c');
    await bus.proc.stop();
    expect(groupAlive(bus.proc.pid!)).toBe(false);
    expect(ask(bus.address, 'GetId')).toBeNull();
  });
});

describe.skipIf(!hasKeyring)('the keyring a driver starts', () => {
  const dirs: string[] = [];
  const procs: Proc[] = [];
  afterEach(async () => {
    // The keyring before the bus it serves on.
    for (const proc of procs.splice(0).reverse()) await proc.stop();
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** A bus and a keyring of their own, in a home made for the test. */
  async function keyring() {
    const root = mkdtempSync(join(tmpdir(), 'we-acceptance-keyring-'));
    dirs.push(root);
    const runtime = join(root, 'run');
    mkdirSync(runtime, { mode: 0o700 });
    const env = { ...process.env, HOME: root, XDG_DATA_HOME: join(root, 'data'), XDG_RUNTIME_DIR: runtime };
    const spawn = (label: string, command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
      const proc = new Proc(label, command, args, { ...options, log: join(root, `${label}.log`) });
      procs.push(proc);
      return proc;
    };
    const bus = await startAppBus(spawn, 'dbus', runtime, env);
    await startKeyring(spawn, { ...env, DBUS_SESSION_BUS_ADDRESS: bus.address });
    return bus.address;
  }

  const attribute = { 'coasys-identity': 'coasys.identity/abc123' };

  it('holds no item for an identity nothing has stored', async () => {
    expect(secretServiceItems(await keyring(), attribute)).toEqual([]);
  }, 30_000);

  it.skipIf(!hasGio)(
    'finds the item stored with an identity’s attribute, and no other',
    async () => {
      const address = await keyring();
      const made = spawnSync('python3', ['-I', '-c', CREATE_ITEM, address, ...Object.entries(attribute).flat()], {
        encoding: 'utf8',
        timeout: 20_000,
      });
      expect(made.status, made.stderr).toBe(0);
      expect(secretServiceItems(address, attribute)).toHaveLength(1);
      expect(secretServiceItems(address, { 'coasys-identity': 'coasys.identity/other' })).toEqual([]);
    },
    30_000,
  );

  it('says when no Secret Service answers a search', async () => {
    const root = mkdtempSync(join(tmpdir(), 'we-acceptance-nokeyring-'));
    dirs.push(root);
    expect(() => secretServiceItems(`unix:path=${join(root, 'none')}`, attribute)).toThrow(/did not answer/);
  });
});

describe.skipIf(process.platform !== 'linux')('a keyring that ends before it serves secrets', () => {
  it('fails with the last lines it wrote, those still in the pipes too', async () => {
    const root = mkdtempSync(join(tmpdir(), 'we-acceptance-deadkeyring-'));
    let proc: Proc | undefined;
    try {
      // In the daemon's place: it ends at once, and its reason is still on the way.
      const spawn = () =>
        (proc = new Proc('gnome-keyring', 'sh', ['-c', '(sleep 0.6; echo no-keyring-here) & exit 1'], {
          log: join(root, 'keyring.log'),
        }));
      await expect(
        startKeyring(spawn, { ...process.env, DBUS_SESSION_BUS_ADDRESS: `unix:path=${join(root, 'none')}` }),
      ).rejects.toThrow(/exited before it served secrets; last lines:\nno-keyring-here/);
    } finally {
      await proc?.stop();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
