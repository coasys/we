import type { ReactivityPort } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import { keepHostView } from '../src/shared/stores/runtime/hostModeView';
import { reactivityPorts } from './support/engines';

/**
 * Host mode is the whole app: while hosting, the host view is up (or Settings over it), every other
 * way out puts it back, and it closes when hosting stops.
 */
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe.each(reactivityPorts)('host mode view under %s', (_, makePort) => {
  function mount(initialView = '', fromSettings = false) {
    const r: ReactivityPort = makePort();
    const [hostMode, setHostMode] = r.signal(false);
    const [enabledFromSettings] = r.signal(fromSettings);
    const [view, setView] = r.signal<string | null>(initialView);
    const [sheet, setSheet] = r.signal<unknown>(null);
    const opened: [string, string | undefined][] = [];
    const shell = {
      activeView: view,
      openView: (id: string, path?: string) => {
        opened.push([id, path]);
        setView(id);
      },
      closeView: () => setView(''),
    };
    const chat = { sheet, closeSheet: () => setSheet(null) };
    cleanups.push(r.root(() => keepHostView({ reactivity: r, hostMode, enabledFromSettings, shell, chat })));
    return { setHostMode, view, setView, opened, shell, chat, setSheet };
  }

  it('opens the dashboard when hosting turns on, and the Host page when turned on from Settings', async () => {
    const a = mount('');
    a.setHostMode(true);
    await settle();
    expect(a.view()).toBe('host');
    expect(a.opened[0]).toEqual(['host', '/']);

    const b = mount('settings', true);
    b.setHostMode(true);
    await settle();
    expect(b.opened[0]).toEqual(['host', '/node']);
  });

  it('closes WE’s settings panel, which hosting is turned on from, as it turns on', async () => {
    const m = mount('', true);
    const closed: boolean[] = [];
    Object.assign(m.shell, { closeAppSettings: () => closed.push(true) });
    m.setHostMode(true);
    await settle();
    expect(closed).toEqual([true]);
    expect(m.view()).toBe('host');
  });

  it('opens the dashboard when the start-up read finds hosting on — even with Settings open', async () => {
    // The view on screen is not the source of the transition: Settings left open while the node's
    // own answer lands is detection, not the operator enabling it there.
    const m = mount('settings');
    m.setHostMode(true);
    await settle();
    expect(m.opened[0]).toEqual(['host', '/']);
  });

  it('lets Settings open over host mode, and comes back to the host view when it closes', async () => {
    const m = mount('');
    m.setHostMode(true);
    await settle();
    m.shell.openView('settings');
    await settle();
    expect(m.view()).toBe('settings');
    m.shell.closeView();
    await settle();
    expect(m.view()).toBe('host');
  });

  it('puts the host view back over any other view: nothing leads into the personal app', async () => {
    const m = mount('');
    m.setHostMode(true);
    await settle();
    for (const other of ['profile', 'marketplace', 'inbox', 'about', 'some-app-page']) {
      m.setView(other);
      await settle();
      expect(m.view()).toBe('host');
    }
    m.shell.closeView();
    await settle();
    expect(m.view()).toBe('host');
  });

  it('closes a chat sheet open when hosting turns on, and one a stale control opens while hosting', async () => {
    // The sheet is personal-app chrome outside the view stack: left open while the enable write
    // was pending, it must not stay above the host page once hosting settles.
    const m = mount('');
    m.setSheet({ scope: 'space', nonce: 1 });
    m.setHostMode(true);
    await settle();
    expect(m.chat.sheet()).toBeNull();
    m.setSheet({ scope: 'space', nonce: 2 });
    await settle();
    expect(m.chat.sheet()).toBeNull();
    // Off host mode the sheet is left alone.
    m.setHostMode(false);
    await settle();
    m.setSheet({ scope: 'space', nonce: 3 });
    await settle();
    expect(m.chat.sheet()).not.toBeNull();
  });

  it('closes the host view when hosting stops, and leaves other views alone while not hosting', async () => {
    const m = mount('');
    m.setHostMode(true);
    await settle();
    m.setHostMode(false);
    await settle();
    expect(m.view()).toBe('');
    m.setView('profile');
    await settle();
    expect(m.view()).toBe('profile');
  });
});
