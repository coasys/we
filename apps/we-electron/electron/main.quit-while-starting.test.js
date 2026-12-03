/**
 * `main.js` with a quit that comes while the first start is still choosing the executor's port, as a
 * taken launcher port quits it: nothing is started after the quit, no window opens, and no second
 * error box says the app couldn't start.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => {
  const s = { handlers: {}, windows: 0, quitDone: false, errorBoxes: [], readyResolve: null, ready: null };
  s.ready = new Promise((resolve) => (s.readyResolve = resolve));
  return s;
});

vi.mock('electron-context-menu', () => ({ default: () => {} }));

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
      const event = { prevented: false, preventDefault: () => (event.prevented = true) };
      for (const fn of state.handlers['before-quit'] ?? []) fn(event);
      if (!event.prevented) state.quitDone = true;
    },
  };
  class BrowserWindow {
    constructor() {
      state.windows += 1;
      throw new Error('no window is expected after a quit');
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe.skipIf(process.platform === 'win32' || !existsSync(join(here, 'seed-csp.json')))(
  'a quit while the first start is choosing a port',
  () => {
    const log = () => join(state.root, 'data', 'fake-executor.log');

    beforeAll(async () => {
      state.root = mkdtempSync(join(tmpdir(), 'we-quit-starting-'));
      const resources = join(state.root, 'resources');
      mkdirSync(resources);
      mkdirSync(join(state.root, 'data'));
      const fake = `#!${process.execPath}\n${readFileSync(join(here, 'fixtures', 'fake-executor.cjs'), 'utf8')}`;
      writeFileSync(join(resources, 'ad4m-executor'), fake);
      chmodSync(join(resources, 'ad4m-executor'), 0o755);

      process.resourcesPath = resources;
      process.env.WE_AD4M_DATA_PATH = join(state.root, 'data');
      process.env.VITE_DEV_SERVER_URL = 'http://localhost:5173';
      delete process.env.WE_EXTERNAL_AD4M_PORT;
      delete process.env.WE_EXTERNAL_AD4M_TOKEN;

      await import('./main.js');
      const { app } = await import('electron');
      state.readyResolve();
      // The start runs up to its wait for a port within these turns; the quit lands inside the wait.
      await null;
      await null;
      app.quit();
      await sleep(3_000);
    }, 60_000);

    afterAll(async () => {
      // Only a failing run leaves an executor behind.
      if (existsSync(log())) {
        for (const [, pid] of readFileSync(log(), 'utf8').matchAll(/ start .*pid=(\d+)/g)) {
          try {
            process.kill(Number(pid), 'SIGKILL');
          } catch {
            // Already gone.
          }
        }
      }
      rmSync(state.root, { recursive: true, force: true });
    });

    it('starts no executor, opens no window and shows no error box', () => {
      expect(state.quitDone).toBe(true);
      expect(existsSync(log())).toBe(false);
      expect(state.windows).toBe(0);
      expect(state.errorBoxes).toEqual([]);
    });
  },
);
