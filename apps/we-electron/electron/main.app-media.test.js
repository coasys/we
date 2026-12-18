/**
 * Who may hold the camera, the microphone and the screen, asked of the handlers `main.js` registers.
 *
 * The rule is `navigationPolicy.js`'s and tested there. This is the wiring: that the seed apps'
 * development servers reach it from the generated file, and only in a development run.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const s = {
    handlers: {},
    ipc: {},
    windows: [],
    quits: 0,
    quitDone: false,
    messageBoxes: [],
    errorBoxes: [],
    errors: [],
    readyResolve: null,
    ready: null,
    request: null,
    check: null,
  };
  s.ready = new Promise((resolve) => (s.readyResolve = resolve));
  return s;
});

/*
  The two files the build generates from the seed, as a seed with two embedded apps writes them. Only
  those: everything else `main.js` reads is read.
*/
vi.mock('fs', async (importOriginal) => {
  const fs = await importOriginal();
  const generated = {
    'seed-port-map.json': { flux: 8080, playground: 8081 },
    'seed-runtime.json': {
      ad4mDataPath: '~/.ad4m',
      ad4mExecutorPath: '/nowhere/ad4m-executor',
      appDevServers: [{ port: 3030, host: 'localhost' }],
    },
  };
  return {
    ...fs,
    readFileSync: (path, ...rest) => {
      const name = Object.keys(generated).find((file) => String(path).endsWith(file));
      return name ? JSON.stringify(generated[name]) : fs.readFileSync(path, ...rest);
    },
  };
});

vi.mock('electron-context-menu', () => ({ default: () => {} }));

vi.mock('electron', () => {
  const on = (event, fn) => (state.handlers[event] ??= []).push(fn);
  const app = {
    isPackaged: false,
    requestSingleInstanceLock: () => true,
    on,
    getPath: (name) => join(state.root, name),
    getName: () => 'WE',
    setName: () => {},
    whenReady: () => state.ready,
    quit() {
      state.quits += 1;
      const event = { prevented: false, preventDefault: () => (event.prevented = true) };
      for (const fn of state.handlers['before-quit'] ?? []) fn(event);
      if (!event.prevented) state.quitDone = true;
    },
  };
  class BrowserWindow {
    constructor(options) {
      this.options = options;
      this.loads = [];
      this.destroyed = false;
      this.webContents = {
        mainFrame: { processId: 1, routingId: 1 },
        setWindowOpenHandler: () => {},
        on: () => {},
        send: () => {},
        executeJavaScript: async () => 'rgb(0, 0, 0)',
        session: {
          setDisplayMediaRequestHandler: () => {},
          setPermissionRequestHandler: (fn) => (state.request = fn),
          setPermissionCheckHandler: (fn) => (state.check = fn),
          webRequest: { onHeadersReceived: () => {} },
        },
      };
      state.windows.push(this);
    }
    on() {}
    once() {}
    maximize() {}
    show() {}
    hide() {}
    focus() {}
    restore() {}
    isMinimized() {
      return false;
    }
    isDestroyed() {
      return this.destroyed;
    }
    removeMenu() {}
    setBackgroundColor() {}
    loadURL(url) {
      this.loads.push(url);
    }
  }
  class Tray {
    setToolTip() {}
    setContextMenu() {}
    on() {}
  }
  return {
    app,
    BrowserWindow,
    Tray,
    desktopCapturer: { getSources: async () => [] },
    dialog: {
      showMessageBox: async (...args) => (state.messageBoxes.push(args), { response: 0 }),
      showErrorBox: (...args) => state.errorBoxes.push(args),
      showSaveDialog: async () => ({ canceled: true }),
      showOpenDialog: async () => ({ canceled: true }),
    },
    ipcMain: {
      handle: (channel, fn) => (state.ipc[channel] = fn),
      on: () => {},
      removeListener: () => {},
    },
    Menu: { buildFromTemplate: (template) => template, setApplicationMenu: () => {} },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    net: { fetch: async () => ({}) },
    protocol: { registerSchemesAsPrivileged: () => {} },
    session: {
      fromPartition: () => ({
        protocol: { handle: () => {} },
        setPermissionRequestHandler: () => {},
        setPermissionCheckHandler: () => {},
      }),
    },
    shell: { openExternal: () => {} },
  };
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (check()) return;
  throw new Error('timed out waiting');
}

const APP = 'http://localhost:5173/';

/** What `main.js` answers an embedded frame on `origin` asking for `permission`, both ways Electron asks. */
function answers(permission, origin) {
  const webContents = { getURL: () => APP };
  let requested;
  const details = { isMainFrame: false, requestingUrl: origin };
  state.request(webContents, permission, (allowed) => (requested = allowed), details);
  return [requested, state.check(webContents, permission, origin, { isMainFrame: false })];
}

describe('media permissions for an embedded app', () => {
  beforeAll(async () => {
    state.root = mkdtempSync(join(tmpdir(), 'we-app-media-'));
    const resources = join(state.root, 'resources');
    mkdirSync(resources);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    process.resourcesPath = resources;
    process.env.VITE_DEV_SERVER_URL = 'http://localhost:5173';
    process.env.WE_EXTERNAL_AD4M_PORT = '12000';
    process.env.WE_EXTERNAL_AD4M_TOKEN = 'external-admin';

    await import('./main.js');
    state.readyResolve();
    await until(() => state.check !== null);
  }, 30_000);

  afterAll(async () => {
    delete process.env.VITE_DEV_SERVER_URL;
    delete process.env.WE_EXTERNAL_AD4M_PORT;
    delete process.env.WE_EXTERNAL_AD4M_TOKEN;
    const { app } = await import('electron');
    app.quit();
    await until(() => state.quitDone).catch(() => {});
    vi.restoreAllMocks();
    if (existsSync(state.root)) rmSync(state.root, { recursive: true, force: true });
  });

  afterEach(async () => {
    const { app } = await import('electron');
    app.isPackaged = false;
    process.env.VITE_DEV_SERVER_URL = 'http://localhost:5173';
  });

  it('grants them to a seed app on its own development server', () => {
    for (const permission of ['media', 'display-capture']) {
      expect(answers(permission, 'http://localhost:3030/'), permission).toEqual([true, true]);
    }
  });

  it('refuses every other origin, another local port included', () => {
    for (const origin of ['http://localhost:3031/', 'http://127.0.0.1:3030/', 'https://attacker.example/']) {
      expect(answers('media', origin), origin).toEqual([false, false]);
    }
  });

  it('refuses the development server in a packaged app, even one told of a Vite server', async () => {
    const { app } = await import('electron');
    app.isPackaged = true;
    expect(answers('media', 'http://localhost:3030/')).toEqual([false, false]);
    expect(answers('media', 'http://localhost:8080/')).toEqual([true, true]);
  });

  it('refuses the development server in a run that loads the built app', () => {
    delete process.env.VITE_DEV_SERVER_URL;
    expect(answers('media', 'http://localhost:3030/')).toEqual([false, false]);
  });
});
