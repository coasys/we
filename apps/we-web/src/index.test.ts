/**
 * The web entry's own part of the page: which host it hands the base app, and that it draws no
 * chrome of a third party's connect screen.
 *
 * A browser's host signs in by address and password; the phone's logs in with its key. Either way the
 * entry draws the base app once the host is chosen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const entry = vi.hoisted(() => ({
  plugin: null as object | null,
  render: vi.fn(),
  chosen: vi.fn(),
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
vi.mock('./platform/chooseBaseHost', () => ({
  chooseHost: async (parts: { plugin: object | null }) => {
    entry.chosen(parts.plugin);
    return {};
  },
}));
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
  // The host is chosen asynchronously, and the page drawn after it.
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Every boot imports the whole entry afresh, which a busy machine has taken past vitest's five seconds. */
const IMPORTS_MS = 30_000;

describe('the web entry', { timeout: IMPORTS_MS }, () => {
  beforeEach(() => {
    entry.render.mockClear();
    entry.chosen.mockClear();
    vi.stubGlobal('document', { getElementById: () => null });
    vi.stubGlobal('HTMLElement', class {});
  });

  it("hands a browser's host no device key and draws the base app", async () => {
    entry.plugin = null;
    await boot();
    expect(entry.chosen).toHaveBeenCalledWith(null);
    expect(entry.render).toHaveBeenCalledTimes(1);
  });

  it("hands the phone app's host its device key and draws the base app", async () => {
    const plugin = {};
    entry.plugin = plugin;
    await boot();
    expect(entry.chosen).toHaveBeenCalledWith(plugin);
    expect(entry.render).toHaveBeenCalledTimes(1);
  });
});
