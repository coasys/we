import { describe, expect, it } from 'vitest';

import {
  closeHides,
  createTray,
  setTrayMenu,
  trayHostAnswered,
  trayHostPresent,
  trayMenu,
  trayStatus,
} from './tray.js';

describe('trayMenu', () => {
  const executor = { start() {}, restart() {}, stop() {}, settings() {} };
  const onOpen = () => {};
  const onQuit = () => {};
  const items = (phase) =>
    trayMenu({ name: 'Coasys', phase, onOpen, onQuit, executor })
      .filter((i) => i.label)
      .map((i) => [i.label, i.enabled !== false]);

  it('says how the executor is, in a line nobody can press', () => {
    expect(trayStatus('Coasys', 'ready')).toBe('Coasys is running');
    expect(trayStatus('Coasys', 'starting')).toBe('Starting Coasys…');
    expect(trayStatus('Coasys', 'failed')).toBe('Coasys stopped');
    expect(trayMenu({ name: 'Coasys', phase: 'ready', onOpen, onQuit, executor })[0]).toEqual({
      label: 'Coasys is running',
      enabled: false,
    });
  });

  it('restarts and stops a running executor, and opens its settings', () => {
    expect(items('ready')).toEqual([
      ['Coasys is running', false],
      ['Restart Coasys', true],
      ['Stop Coasys', true],
      ['Startup settings…', true],
      ['Open Coasys', true],
      ['Quit Coasys', true],
    ]);
    const menu = trayMenu({ name: 'Coasys', phase: 'ready', onOpen, onQuit, executor });
    expect(menu.find((i) => i.label === 'Restart Coasys').click).toBe(executor.restart);
    expect(menu.find((i) => i.label === 'Stop Coasys').click).toBe(executor.stop);
    expect(menu.find((i) => i.label === 'Startup settings…').click).toBe(executor.settings);
  });

  it('starts a stopped one, which cannot be stopped again', () => {
    expect(items('failed')).toEqual([
      ['Coasys stopped', false],
      ['Start Coasys', true],
      ['Stop Coasys', false],
      ['Startup settings…', true],
      ['Open Coasys', true],
      ['Quit Coasys', true],
    ]);
    const menu = trayMenu({ name: 'Coasys', phase: 'failed', onOpen, onQuit, executor });
    expect(menu.find((i) => i.label === 'Start Coasys').click).toBe(executor.start);
  });

  it('offers no start while one is under way', () => {
    expect(items('starting').slice(0, 3)).toEqual([
      ['Starting Coasys…', false],
      ['Start Coasys', false],
      ['Stop Coasys', true],
    ]);
  });

  it('offers host-owned log actions only where that executor has them', () => {
    const logs = { ...executor, openLogs() {}, exportLogs() {} };
    const menu = trayMenu({ name: 'We', phase: 'ready', onOpen, onQuit, executor: logs });
    expect(menu.find((item) => item.label === 'Open log folder').click).toBe(logs.openLogs);
    expect(menu.find((item) => item.label === 'Export logs ZIP…').click).toBe(logs.exportLogs);
    expect(trayMenu({ name: 'We', onOpen, onQuit }).some((item) => item.label?.includes('logs'))).toBe(false);
  });

  it('never names Electron', () => {
    for (const phase of ['starting', 'ready', 'failed'])
      for (const item of trayMenu({ name: 'Coasys', phase, onOpen, onQuit, executor }))
        expect(item.label ?? '').not.toMatch(/electron/i);
  });
});

describe('trayHostAnswered', () => {
  it('reads the bus answer', () => {
    expect(trayHostAnswered('method return time=1 sender=:1.20\n   variant       boolean true\n')).toBe(true);
    expect(trayHostAnswered('method return time=1 sender=:1.20\n   variant       boolean false\n')).toBe(false);
    expect(trayHostAnswered('')).toBe(false);
  });
});

describe('trayHostPresent', () => {
  const answering =
    (stdout, status = 0) =>
    () => ({ stdout, status });

  it('asks the watcher on the session bus whether a host has registered', () => {
    const asked = [];
    const run = (command, args) => (asked.push([command, ...args]), { stdout: 'variant boolean true', status: 0 });
    expect(trayHostPresent('linux', run)).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toEqual(
      expect.arrayContaining([
        'dbus-send',
        '--session',
        '--dest=org.kde.StatusNotifierWatcher',
        '/StatusNotifierWatcher',
        'org.freedesktop.DBus.Properties.Get',
        'string:org.kde.StatusNotifierWatcher',
        'string:IsStatusNotifierHostRegistered',
      ]),
    );
  });

  // A watcher is on the bus but no host has registered with it: the icon shows nowhere.
  it('reads a watcher with no host as no tray host', () => {
    expect(trayHostPresent('linux', answering('method return\n   variant       boolean false\n'))).toBe(false);
  });

  // No dbus-send, or no session bus: no tray host.
  it('reads a failed ask as no tray host', () => {
    expect(trayHostPresent('linux', () => ({ error: new Error('ENOENT') }))).toBe(false);
    expect(trayHostPresent('linux', answering('', 1))).toBe(false);
  });

  it('needs no tray host elsewhere', () => {
    const never = () => {
      throw new Error('not asked');
    };
    expect(trayHostPresent('darwin', never)).toBe(true);
    expect(trayHostPresent('win32', never)).toBe(true);
  });
});

describe('closeHides', () => {
  it('hides the window only while the icon can show it again', () => {
    expect(closeHides({ quitting: false, trayUp: true, hostPresent: true })).toBe(true);
    expect(closeHides({ quitting: false, trayUp: false, hostPresent: true })).toBe(false);
    expect(closeHides({ quitting: false, trayUp: true, hostPresent: false })).toBe(false);
  });

  it('lets the window close when the app is quitting', () => {
    expect(closeHides({ quitting: true, trayUp: true, hostPresent: true })).toBe(false);
  });
});

describe('createTray', () => {
  const Menu = { buildFromTemplate: (items) => items };

  it('offers Open and Quit under the product name', () => {
    let menu;
    class Tray {
      setToolTip() {}
      setContextMenu(m) {
        menu = m;
      }
      on() {}
    }
    const onOpen = () => {};
    const onQuit = () => {};
    expect(createTray({ Tray, Menu, icon: 'i.png', name: 'Coasys', onOpen, onQuit })).toBeInstanceOf(Tray);
    // No executor to manage (an external one): its status, Open and Quit.
    expect(menu.filter((i) => i.label).map((i) => [i.label, i.click])).toEqual([
      ['Starting Coasys…', undefined],
      ['Open Coasys', onOpen],
      ['Quit Coasys', onQuit],
    ]);
  });

  it('draws the menu again with setTrayMenu', () => {
    const menus = [];
    const tray = { setContextMenu: (m) => menus.push(m) };
    setTrayMenu(tray, Menu, { name: 'Coasys', phase: 'ready', onOpen() {}, onQuit() {} });
    expect(menus[0][0]).toEqual({ label: 'Coasys is running', enabled: false });
  });

  it('answers null, with a warning, when the platform refuses an icon', () => {
    const warned = [];
    class Tray {
      constructor() {
        throw new Error('no tray here');
      }
    }
    expect(
      createTray({
        Tray,
        Menu,
        icon: 'i.png',
        name: 'Coasys',
        onOpen() {},
        onQuit() {},
        log: { warn: (m) => warned.push(m) },
      }),
    ).toBeNull();
    expect(warned[0]).toMatch(/no tray here/);
  });
});
