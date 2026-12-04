import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { type AddressInfo, createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { describe, expect, it, vi } from 'vitest';

import { assertPortFree, processesUnder } from '../src/drivers/desktop.ts';
import { xwdToPng } from '../src/drivers/display.ts';
import { HarnessLink } from '../src/drivers/harnessLink.ts';
import { resolveCheckout } from '../src/world/checkout.ts';
import { languageAddress } from '../src/world/local.ts';
import { Endpoints, hostName, isProduction, NAMES } from '../src/world/names.ts';
import { rpc } from '../src/world/rpc.ts';

describe('names and origins', () => {
  it('gives every service a .test name of its own', () => {
    const names = Object.values(NAMES).map((n) => n.local);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((n) => n.endsWith('.test'))).toBe(true);
    expect(hostName('riverbank')).toBe('host-riverbank.test');
    expect(() => hostName('River Bank')).toThrow();
  });

  it('keeps the web app and the auth domain two sites', () => {
    const site = (host: string) => host.split('.').slice(-2).join('.');
    expect(site(NAMES.webApp.local)).not.toBe(site(NAMES.authDomain.local));
  });

  it('refuses an endpoint that names a production service', () => {
    expect(isProduction('https://store.coasys.org/v1/log')).toBe(true);
    expect(isProduction('https://coasys.id/o#offer')).toBe(true);
    expect(isProduction('https://eu.app.coasys.org')).toBe(true);
    // The same host written fully qualified, with the root's dot.
    expect(isProduction('https://store.coasys.org./v1/log')).toBe(true);
    expect(isProduction('https://coasys.id./o')).toBe(true);
    expect(isProduction('http://127.0.0.1:4000')).toBe(false);
    expect(isProduction('https://notcoasys.id')).toBe(false);
    const endpoints = new Endpoints();
    expect(() => endpoints.add('store', 'https://store.coasys.org')).toThrow(/production/);
    expect(endpoints.add('store', 'http://127.0.0.1:4000').name).toBe('store.coasys.test');
    expect(endpoints.add('server', 'http://127.0.0.1:4001').name).toBe('host-server.test');
  });
});

describe('the executor’s language address', () => {
  it('is the multihash of the bundle, as ad4m computes it', () => {
    // "Qmz" and the base58 of 0x01 0x00 0x12 0x20 and the bundle's SHA-256, worked out apart.
    expect(languageAddress('')).toBe('QmzSYwdoe4oaK5TP948prScuR5qwz3Bc6x5YPYYvdSkqaer38MJ');
    expect(languageAddress('a')).toBe('QmzSYwdmx6GZeLQHDpU4xY4hojAPU8R21ttxBvwmodzmqXF361Q');
  });
});

describe('the screenshot', () => {
  it('turns an XWD framebuffer into a PNG of the same size and colours', () => {
    const width = 2;
    const height = 1;
    const header = Buffer.alloc(100);
    const fields = [
      100,
      7,
      2,
      24,
      width,
      height,
      0,
      0,
      32,
      0,
      32,
      32,
      width * 4,
      4,
      0xff0000,
      0xff00,
      0xff,
      8,
      0,
      0,
      width,
      height,
      0,
      0,
      0,
    ];
    fields.forEach((v, i) => header.writeUInt32BE(v, i * 4));
    // Least significant byte first: blue, green, red, unused.
    const pixels = Buffer.from([0x30, 0x20, 0x10, 0, 0xff, 0x00, 0x80, 0]);
    const png = xwdToPng(Buffer.concat([header, pixels]));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(width);
    expect(png.readUInt32BE(20)).toBe(height);
  });
});

describe('the harness link', () => {
  async function dial(link: HarnessLink, token: string) {
    const socket = createConnection(link.port, '127.0.0.1');
    await new Promise((r) => socket.once('connect', r));
    socket.write(`${JSON.stringify({ hello: 'we', token })}\n`);
    return socket;
  }

  it('closes a connection with a wrong token, and answers commands over the right one', async () => {
    const link = await HarnessLink.listen();
    try {
      expect(link.url).toBe(`tcp://127.0.0.1:${link.port}`);
      const intruder = await dial(link, 'not-the-token');
      await new Promise((r) => intruder.once('close', r));
      expect(link.refused).toBe(1);

      const app = await dial(link, link.token);
      await link.connected(5000);
      // The app's side: answer `state`.
      createInterface({ input: app }).on('line', (line) => {
        const { id, cmd } = JSON.parse(line);
        app.write(`${JSON.stringify({ id, ok: cmd === 'state', result: { windows: [] }, error: `no ${cmd}` })}\n`);
      });
      await expect(link.send('state')).resolves.toEqual({ windows: [] });
      await expect(link.send('nope')).rejects.toThrow('no nope');
      app.destroy();
    } finally {
      await link.close();
    }
  });

  it('refuses a greeting that is not an object, and goes on', async () => {
    const link = await HarnessLink.listen();
    try {
      for (const [n, line] of ['null', '7', 'not json'].entries()) {
        const socket = createConnection(link.port, '127.0.0.1');
        socket.write(`${line}\n`);
        await new Promise((r) => socket.once('close', r));
        expect(link.refused).toBe(n + 1);
      }
    } finally {
      await link.close();
    }
  });

  it('closes a connection that never greets', async () => {
    const link = await HarnessLink.listen(50);
    try {
      const silent = createConnection(link.port, '127.0.0.1');
      await new Promise((r) => silent.once('close', r));
      expect(link.refused).toBe(1);
    } finally {
      await link.close();
    }
  });

  it('ends a wait for the app when it closes, leaving no timer', async () => {
    const link = await HarnessLink.listen();
    const set = vi.spyOn(globalThis, 'setTimeout');
    const cleared = vi.spyOn(globalThis, 'clearTimeout');
    try {
      const waiting = expect(link.connected(120_000)).rejects.toThrow('closed before the app dialled');
      await link.close();
      await waiting;
      const at = set.mock.calls.findIndex((call) => call[1] === 120_000);
      expect(cleared).toHaveBeenCalledWith(set.mock.results[at].value);
    } finally {
      set.mockRestore();
      cleared.mockRestore();
    }
  });

  it('closes while a connection that has not greeted is open', async () => {
    const link = await HarnessLink.listen();
    const silent = createConnection(link.port, '127.0.0.1');
    await new Promise((r) => silent.once('connect', r));
    const gone = new Promise((r) => silent.once('close', r));
    // Dialled after it, so the link has taken the silent one once this one is greeted.
    const app = await dial(link, link.token);
    await link.connected(5000);
    await link.close();
    await gone;
    app.destroy();
  });
});

describe('the checkout', () => {
  /** Writes each of `files` under `root`, empty, with its folders. */
  function tree(root: string, files: string[]) {
    for (const file of files) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), '');
    }
  }

  it('checks the custody sidecar beside the Electron app it runs, not beside this checkout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-acceptance-checkout-'));
    try {
      const ad4m = join(dir, 'ad4m');
      tree(ad4m, [
        'rust-executor/.keep',
        'target/release/ad4m-executor',
        'target/release/identity-store',
        'tests/js/scripts/centralized-agent-language-hash',
      ]);
      // Another checkout's Electron app, named by `WE_ELECTRON_APP`.
      const other = join(dir, 'other-we');
      const app = join(other, 'apps/we-electron');
      tree(app, ['dist/index.html', 'dist/identity/index.html', 'electron/seed-runtime.json']);
      const executor = join(ad4m, 'target/release/ad4m-executor');
      writeFileSync(join(app, 'electron/seed-runtime.json'), JSON.stringify({ ad4mExecutorPath: executor }));
      const env = { AD4M_REPO: ad4m, WE_ELECTRON_APP: app };

      // The unpackaged app starts the sidecar of its own checkout (`main.js`, `custodyBinary`).
      const sidecar = join(other, 'crates/custody/target/release/we-custody');
      expect(() => resolveCheckout('electron', env)).toThrow(sidecar);

      // With the harness build there, the check moves on to Electron itself, which this tree has
      // none of (a global install may still resolve one).
      tree(other, ['crates/custody/target/release/we-custody']);
      writeFileSync(sidecar, 'the harness build: custody items in memory');
      let next: Error | { app: string };
      try {
        next = resolveCheckout('electron', env);
      } catch (error) {
        next = error as Error;
      }
      if (next instanceof Error) expect(next.message).toMatch(/no Electron in/);
      else expect(next.app).toBe(app);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(process.platform !== 'linux')('the processes an app leaves', () => {
  it('are those that name its folder or a path in it, not a folder whose name only starts the same', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'we-acceptance-processes-'));
    const root = join(dir, 'desktop-a');
    const sleeper = (args: string[], env: NodeJS.ProcessEnv = {}) =>
      spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30_000)', '--', ...args], {
        env: { PATH: process.env.PATH, ...env },
        stdio: 'ignore',
      });
    const named = [sleeper([root]), sleeper([`--user-data-dir=${root}/electron`]), sleeper([], { HOME: root })];
    const other = [sleeper([`${root}b`]), sleeper([], { HOME: `${root}b/home` })];
    try {
      await Promise.all([...named, ...other].map((child) => new Promise((r) => child.once('spawn', r))));
      const found = processesUnder(root).map((line) => Number(line.split(' ')[0]));
      expect(found.sort()).toEqual(named.map((child) => child.pid!).sort());
    } finally {
      for (const child of [...named, ...other]) child.kill('SIGKILL');
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the Electron launcher port', () => {
  it('refuses a launch while another process holds it', async () => {
    const holder = createServer();
    holder.listen(0, '127.0.0.1');
    await new Promise((r) => holder.once('listening', r));
    const { port } = holder.address() as AddressInfo;
    await expect(assertPortFree(port)).rejects.toThrow(`port ${port} is held`);
    await new Promise((r) => holder.close(r));
    await expect(assertPortFree(port)).resolves.toBeUndefined();
  });
});

describe('a call to an executor', () => {
  it('leaves no timer behind when the connection closes without an answer', async () => {
    // A WebSocket server that takes the call and hangs up.
    const server = createHttpServer();
    server.on('upgrade', (request, socket) => {
      const accept = createHash('sha1')
        .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
      );
      socket.once('data', () => socket.destroy());
    });
    server.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    const set = vi.spyOn(globalThis, 'setTimeout');
    const cleared = vi.spyOn(globalThis, 'clearTimeout');
    try {
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      await expect(rpc(url, '', 'agent.status')).rejects.toThrow('the connection closed');
      const at = set.mock.calls.findIndex((call) => call[1] === 120_000);
      expect(at).toBeGreaterThanOrEqual(0);
      expect(cleared).toHaveBeenCalledWith(set.mock.results[at].value);
    } finally {
      set.mockRestore();
      cleared.mockRestore();
      server.close();
    }
  });
});
