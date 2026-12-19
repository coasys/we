/**
 * The web entry's own part of the page: which of the three ways in it takes.
 *
 * A host's boot session and a guest link go straight to the app with their own connector; anything
 * else is the base app, whose host is the phone's where the device key plugin answers and the
 * browser's (Coasys Connect) everywhere else. Coasys Connect is loaded for the browser only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const entry = vi.hoisted(() => ({
  plugin: null as object | null,
  bootSession: null as { url: string; token: string } | null,
  guestHost: null as string | null,
  keptSession: false,
  render: vi.fn(),
  connectorLoaded: vi.fn(),
  createSessionConnector: vi.fn(() => ({ kind: 'session' })),
  createGuestConnector: vi.fn(() => ({ kind: 'guest' })),
  // What `chooseHost` was given to load the browser's connector with.
  webConnector: null as null | (() => Promise<unknown>),
}));

vi.mock('solid-js/web', () => ({ render: entry.render, createComponent: () => null }));
vi.mock('@we/app-shell/shared/index.scss', () => ({}));
vi.mock('@we/app-shell/shared', () => ({ writeGuestBootTarget: vi.fn() }));
vi.mock('@we/app-shell/solid', () => ({
  App: () => null,
  BaseBoot: () => null,
  PlatformProvider: () => null,
}));
vi.mock('./platform/randomUuidPolyfill', () => ({}));
vi.mock('./platform/ad4mConnector', () => {
  entry.connectorLoaded();
  return { ad4mConnector: {} };
});
vi.mock('./platform/bootSession', () => ({
  takeBootSession: () => entry.bootSession,
  createSessionConnector: entry.createSessionConnector,
}));
vi.mock('./platform/chooseBaseHost', () => ({
  chooseHost: async (parts: { plugin: object | null; webConnector: () => Promise<unknown> }) => {
    entry.webConnector = parts.webConnector;
    return {};
  },
}));
vi.mock('./platform/deviceKey', () => ({ deviceKeyPlugin: () => entry.plugin }));
vi.mock('./platform/guestConnector', () => ({
  createGuestConnector: entry.createGuestConnector,
  storedGuestHost: () => entry.guestHost,
  hasStoredSession: () => entry.keptSession,
  parseGuestParams: () => null,
}));
vi.mock('./platform/webPlatform', () => ({ webPlatform: {} }));

async function boot() {
  vi.resetModules();
  await import('./index');
  // The host is chosen asynchronously, and the page drawn after it.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Every boot imports the whole entry afresh, which a busy machine has taken past vitest's five seconds. */
const IMPORTS_MS = 30_000;

describe('the web entry', { timeout: IMPORTS_MS }, () => {
  beforeEach(() => {
    entry.render.mockClear();
    entry.connectorLoaded.mockClear();
    entry.createSessionConnector.mockClear();
    entry.createGuestConnector.mockClear();
    entry.webConnector = null;
    entry.plugin = null;
    entry.bootSession = null;
    entry.guestHost = null;
    entry.keptSession = false;
    vi.stubGlobal('document', { getElementById: () => null });
    vi.stubGlobal('HTMLElement', class {});
  });

  it('draws the base app in a browser and in the phone app', async () => {
    await boot();
    expect(entry.render).toHaveBeenCalledTimes(1);
    expect(entry.webConnector).not.toBeNull();
    entry.render.mockClear();
    entry.plugin = {};
    await boot();
    expect(entry.render).toHaveBeenCalledTimes(1);
  });

  it('loads Coasys Connect for a browser only, when its host asks for the connector', async () => {
    entry.plugin = {};
    await boot();
    expect(entry.connectorLoaded).not.toHaveBeenCalled();
    entry.plugin = null;
    await boot();
    expect(entry.connectorLoaded).not.toHaveBeenCalled();
    await entry.webConnector!();
    expect(entry.connectorLoaded).toHaveBeenCalledTimes(1);
  });

  it("goes straight to the app with a host's session, and asks the base app nothing", async () => {
    entry.bootSession = { url: 'http://127.0.0.1:12000', token: 't' };
    entry.guestHost = 'http://guest.example';
    await boot();
    expect(entry.createSessionConnector).toHaveBeenCalledWith(entry.bootSession);
    expect(entry.createGuestConnector).not.toHaveBeenCalled();
    expect(entry.webConnector).toBeNull();
    expect(entry.render).toHaveBeenCalledTimes(1);
  });

  it("does not swap a person's own session on a host for a guest's", async () => {
    entry.keptSession = true;
    entry.guestHost = 'http://guest.example';
    await boot();
    expect(entry.createGuestConnector).not.toHaveBeenCalled();
    expect(entry.createSessionConnector).not.toHaveBeenCalled();
    expect(entry.webConnector).not.toBeNull();
  });

  it('goes straight to the guest connector in a tab that came in by a guest link', async () => {
    entry.guestHost = 'http://guest.example';
    await boot();
    expect(entry.createGuestConnector).toHaveBeenCalledWith('http://guest.example');
    expect(entry.webConnector).toBeNull();
    expect(entry.render).toHaveBeenCalledTimes(1);
  });
});
