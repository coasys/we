/**
 * `main.js` and the launcher's port. The app's window loads from `http://localhost:9080`, with the
 * app's preload, and that origin may ask for the executor's credential. So no window exists until
 * the launcher holds the port: with a port another program holds, none is ever made. An external
 * executor is the case where nothing else makes the start wait.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({}));

vi.mock('electron-context-menu', () => ({ default: () => {} }));
vi.mock('./seed-servers.js', () => ({ setupSeedServers: () => {} }));
vi.mock('./tray.js', () => ({
  closeHides: () => false,
  createTray: () => null,
  trayHostPresent: () => false,
}));

// The launcher's server, whose bind the test answers when it chooses. No port is opened.
vi.mock('express', () => {
  const express = () => ({ use: () => {}, listen: (port, done) => (state.bind = { port, done }) });
  express.static = () => () => {};
  return { default: express };
});

vi.mock('electron', () => {
  const app = {
    isPackaged: true,
    requestSingleInstanceLock: () => true,
    on: (event, fn) => (state.handlers[event] ??= []).push(fn),
    getPath: (name) => join(state.root, name),
    getName: () => 'WE',
    setName: () => {},
    whenReady: () => state.ready,
    quit() {
      state.quits += 1;
      for (const fn of state.handlers['before-quit'] ?? []) fn({ preventDefault: () => {} });
    },
  };
  class BrowserWindow {
    constructor() {
      this.loads = [];
      this.webContents = {
        setWindowOpenHandler: () => {},
        on: () => {},
        session: {
          setDisplayMediaRequestHandler: () => {},
          setPermissionRequestHandler: () => {},
          setPermissionCheckHandler: () => {},
          webRequest: { onHeadersReceived: () => {} },
        },
      };
      state.windows.push(this);
    }
    on() {}
    once() {}
    loadURL(url) {
      this.loads.push(url);
    }
  }
  return {
    app,
    BrowserWindow,
    Tray: class {},
    desktopCapturer: { getSources: async () => [] },
    dialog: { showErrorBox: (...args) => state.errorBoxes.push(args) },
    ipcMain: { handle: () => {}, on: () => {}, removeListener: () => {} },
    Menu: { buildFromTemplate: (template) => template, setApplicationMenu: () => {} },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    net: { fetch: async () => ({}) },
    protocol: { registerSchemesAsPrivileged: () => {} },
    session: { fromPartition: () => ({}) },
    shell: { openExternal: () => {} },
  };
});

const here = dirname(fileURLToPath(import.meta.url));
const turns = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Loads `main.js` afresh against a packaged app with an external executor, and makes it ready. */
async function start() {
  let ready;
  Object.assign(state, { handlers: {}, windows: [], errorBoxes: [], quits: 0, bind: null });
  state.ready = new Promise((resolve) => (ready = resolve));
  vi.resetModules();
  await import('./main.js');
  ready();
  await turns();
}

describe.skipIf(!existsSync(join(here, 'seed-csp.json')))('the launcher’s port', () => {
  const env = ['WE_AD4M_DATA_PATH', 'VITE_DEV_SERVER_URL', 'WE_EXTERNAL_AD4M_PORT', 'WE_EXTERNAL_AD4M_TOKEN'];
  const before = Object.fromEntries(env.map((name) => [name, process.env[name]]));
  const resourcesPath = process.resourcesPath;

  beforeAll(() => {
    state.root = mkdtempSync(join(tmpdir(), 'we-launcher-port-'));
    process.resourcesPath = join(state.root, 'resources');
    mkdirSync(join(process.resourcesPath, 'app', 'dist'), { recursive: true });
    mkdirSync(join(state.root, 'data'));
    process.env.WE_AD4M_DATA_PATH = join(state.root, 'data');
    process.env.WE_EXTERNAL_AD4M_PORT = '12000';
    process.env.WE_EXTERNAL_AD4M_TOKEN = 'token';
    delete process.env.VITE_DEV_SERVER_URL;
  });

  afterAll(() => {
    for (const name of env) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
    process.resourcesPath = resourcesPath;
    rmSync(state.root, { recursive: true, force: true });
  });

  it('makes no window while the bind is not answered, and loads it once the launcher holds the port', async () => {
    await start();
    expect(state.bind.port).toBe(9080);
    expect(state.windows).toEqual([]);
    state.bind.done();
    await turns();
    expect(state.windows.map((w) => w.loads)).toEqual([['http://localhost:9080']]);
    expect(state.errorBoxes).toEqual([]);
    expect(state.quits).toBe(0);
  });

  it('makes no window for a port another program holds: it says so and quits', async () => {
    await start();
    expect(state.windows).toEqual([]);
    state.bind.done(new Error('listen EADDRINUSE: address already in use :::9080'));
    await turns();
    expect(state.windows).toEqual([]);
    expect(state.errorBoxes).toHaveLength(1);
    expect(state.errorBoxes[0][1]).toContain('Port 9080 is taken');
    expect(state.quits).toBe(1);
  });
});
