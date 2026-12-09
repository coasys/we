/**
 * The web entry's own part of the page: the corner `ad4m-connect` pins its settings button to.
 *
 * The button is drawn only where AD4M Connect is what connects, which is a browser, and the host
 * publishes the room it takes so that no floating panel lands under it. The phone connects with its
 * key and draws no button, so it keeps the whole window.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const entry = vi.hoisted(() => ({
  plugin: null as object | null,
  reserve: vi.fn(),
  render: vi.fn(),
}));

vi.mock('solid-js/web', () => ({ render: entry.render, createComponent: () => null }));
vi.mock('@we/app-shell/shared/index.scss', () => ({}));
vi.mock('@we/app-shell/shared', () => ({ writeGuestBootTarget: vi.fn() }));
vi.mock('@we/app-shell/solid', () => ({
  App: () => null,
  BaseBoot: () => null,
  PlatformProvider: () => null,
  registerHostChromeReserve: entry.reserve,
}));
vi.mock('./platform/randomUuidPolyfill', () => ({}));
vi.mock('./platform/ad4mConnector', () => ({ ad4mConnector: {} }));
vi.mock('./platform/chooseBaseHost', () => ({ chooseHost: () => ({}) }));
vi.mock('./platform/deviceKey', () => ({ deviceKeyPlugin: () => entry.plugin }));
vi.mock('./platform/guestConnector', () => ({
  createGuestConnector: vi.fn(),
  hasStoredSession: () => false,
  parseGuestParams: () => null,
}));
vi.mock('./platform/webPlatform', () => ({ webPlatform: {} }));

async function boot() {
  vi.resetModules();
  await import('./index');
}

describe('the web entry', () => {
  beforeEach(() => {
    entry.reserve.mockClear();
    entry.render.mockClear();
    vi.stubGlobal('document', { getElementById: () => null });
    vi.stubGlobal('HTMLElement', class {});
  });

  it("reserves AD4M Connect's corner in a browser", async () => {
    entry.plugin = null;
    await boot();
    expect(entry.reserve).toHaveBeenCalledWith('ad4m-connect', { bottom: 54 });
    expect(entry.render).toHaveBeenCalledTimes(1);
  });

  it('reserves nothing in the phone app, which draws no such button', async () => {
    entry.plugin = {};
    await boot();
    expect(entry.reserve).not.toHaveBeenCalled();
    expect(entry.render).toHaveBeenCalledTimes(1);
  });
});
