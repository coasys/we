/**
 * The supervisor in `main.js`, driven end to end as in `main.supervisor.test.js`, for the first start
 * and for a quit while a crash restart waits.
 *
 * Scenario: the first executor exits 80 (the port was taken between choosing it and binding it);
 * the app tries another, with no error box, and opens its window on it. Then that executor is
 * killed; the app waits its backoff before starting another, and a quit during the wait starts
 * nothing and leaves nothing running.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const s = {
    handlers: {},
    ipc: {},
    windows: [],
    quits: 0,
    quitDone: false,
    messageBoxes: [],
    errorBoxes: [],
    // What the main process told the window of its executor (`executor-state`), in order.
    executorStates: [],
    readyResolve: null,
    ready: null,
  };
  s.ready = new Promise((resolve) => (s.readyResolve = resolve));
  return s;
});

vi.mock('electron-context-menu', () => ({ default: () => {} }));

vi.mock('electron', () => {
  const on = (event, fn) => (state.handlers[event] ??= []).push(fn);
  const app = {
    isPackaged: true,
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
        send: (channel, payload) => channel === 'executor-state' && state.executorStates.push(payload),
        executeJavaScript: async () => 'rgb(0, 0, 0)',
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
    shell: {
      openExternal: () => {},
      openPath: async (path) => {
        state.openedLogFolder = path;
        return '';
      },
    },
  };
});

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, ms = 20_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (check()) return;
  throw new Error('timed out waiting');
}

const dataDir = () => join(state.root, 'data');
const executorLog = () =>
  existsSync(join(dataDir(), 'fake-executor.log')) ? readFileSync(join(dataDir(), 'fake-executor.log'), 'utf8') : '';
const starts = () =>
  executorLog()
    .split('\n')
    .filter((line) => / start /.test(line));
const pids = () => starts().map((line) => Number(line.match(/pid=(\d+)/)[1]));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe.skipIf(process.platform === 'win32' || !existsSync(join(here, 'seed-csp.json')))(
  'the supervisor, from the first start to a quit during a backoff',
  () => {
    beforeAll(async () => {
      state.root = mkdtempSync(join(tmpdir(), 'we-supervisor-'));
      const resources = join(state.root, 'resources');
      mkdirSync(resources);
      mkdirSync(dataDir());
      const fake = `#!${process.execPath}\n${readFileSync(join(here, 'fixtures', 'fake-executor.cjs'), 'utf8')}`;
      writeFileSync(join(resources, 'ad4m-executor'), fake);
      chmodSync(join(resources, 'ad4m-executor'), 0o755);
      // The first start exits 80; every later start serves.
      writeFileSync(join(dataDir(), 'fake-executor.plan.json'), JSON.stringify({ steps: [80] }));

      process.resourcesPath = resources;
      process.env.WE_AD4M_DATA_PATH = dataDir();
      process.env.VITE_DEV_SERVER_URL = 'http://localhost:5173';
      delete process.env.WE_EXTERNAL_AD4M_PORT;
      delete process.env.WE_EXTERNAL_AD4M_TOKEN;

      await import('./main.js');
      state.readyResolve();
      // The window opens before the executor starts; it is up once the window hears it is ready.
      await until(() => state.windows.length === 1 && state.windows[0].loads.length === 1);
      await until(() => state.executorStates.at(-1)?.phase === 'ready');
    }, 60_000);

    afterAll(async () => {
      for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL');
      await sleep(200);
      rmSync(state.root, { recursive: true, force: true });
    });

    it('opens the window before the executor is up, and tells it the executor is starting', () => {
      expect(state.executorStates[0]).toEqual({ phase: 'starting' });
      expect(state.executorStates.filter((s) => s.phase === 'failed')).toEqual([]);
    });

    it('tries another port when the first start exits 80, and opens the window on it', async () => {
      const log = executorLog();
      expect(log).toMatch(/^1 exit 80$/m);
      expect(log).toMatch(/^2 ready$/m);
      expect(starts()).toHaveLength(2);
      expect(state.errorBoxes).toEqual([]);
      expect(state.messageBoxes).toEqual([]);
    });

    it('keeps file actions bound to the managed launch while a different path is pending', async () => {
      const event = {
        sender: state.windows[0].webContents,
        senderFrame: { ...state.windows[0].webContents.mainFrame, url: 'http://localhost:5173/' },
      };
      process.env.WE_AD4M_DATA_PATH = join(state.root, 'pending-account');
      try {
        expect(state.ipc['executor-can-manage-logs'](event)).toBe(true);
        await state.ipc['executor-open-log-folder'](event, '/arbitrary');
        expect(state.openedLogFolder).toBe(join(dataDir(), 'logs'));
        expect(existsSync(join(state.root, 'pending-account'))).toBe(false);
      } finally {
        process.env.WE_AD4M_DATA_PATH = dataDir();
      }
    });

    it('starts nothing when the app quits while a crash restart waits, and leaves nothing running', async () => {
      const { app } = await import('electron');
      const crashed = pids()[1];
      process.kill(crashed, 'SIGKILL');
      await until(() => !alive(crashed));
      // The exit handler has now queued a restart after the backoff (1 s). Quit before it fires.
      await sleep(100);
      app.quit();
      await until(() => state.quitDone);
      await sleep(2_000);
      expect(starts()).toHaveLength(2);
      expect(pids().every((pid) => !alive(pid))).toBe(true);
    }, 30_000);
  },
);
