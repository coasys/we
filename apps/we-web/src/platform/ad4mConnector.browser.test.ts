/**
 * The WE web connector when ADAM Connect runs the executor in this tab ("Run ADAM in this browser",
 * coasys/ad4m#2100).
 *
 * There is no token and no URL in that mode: the executor is a Worker of the page, owned by the
 * agent that runs it. So the connector must not read capabilities from an empty token, must not hand
 * out `core.baseUrl` (a localhost port nothing listens on), and must gate embedded apps, which have
 * no way to reach a Worker of this tab yet.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Options = {
  operator?: boolean;
  administersNode?: boolean;
  capabilities?: unknown;
  connection?: () => unknown;
};

const state = vi.hoisted(() => ({
  options: [] as Options[],
  mode: 'browser' as string | undefined,
  token: '',
  multiUserCalls: 0,
}));

vi.mock('@we/backend-ad4m', async (importActual) => ({
  ...(await importActual<typeof import('@we/backend-ad4m')>()),
  createAd4mBackendPorts: (_client: unknown, _ctx: unknown, options: Options) => {
    state.options.push(options);
    return {};
  },
}));

vi.mock('@we/seed-file', () => ({ default: { ad4m: {} } }));

vi.mock('./storedSession', () => ({ storedGuestHost: () => null, hasStoredSession: () => false }));

vi.mock('@coasys/ad4m-connect', () => ({
  getAd4mConnect: () => ({
    core: {
      get mode() {
        return state.mode;
      },
      connectedHost: undefined,
      isMultiUser: async () => {
        state.multiUserCalls++;
        return false;
      },
      get token() {
        return state.token;
      },
      // Connect keeps its default localhost URL in browser mode; nothing listens there.
      baseUrl: 'http://localhost:12000',
      port: 12000,
      authState: 'authenticated',
      userInfo: undefined,
      disconnect: async () => {},
    },
    client: Promise.resolve({}),
  }),
}));

const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOnsiY2FwYWJpbGl0aWVzIjpbXX19.c2ln';
const IMPORT_TIMEOUT = 30_000;

beforeEach(() => {
  state.options = [];
  state.multiUserCalls = 0;
  vi.stubGlobal('window', { location: { origin: 'https://we.example.test', href: 'https://we.example.test/' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ad4mConnector in browser mode', () => {
  it('is the operator with every capability, without reading the token', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector, ALL_CAPABILITIES } = await import('./ad4mConnector');
    state.mode = 'browser';
    state.token = '';

    await ad4mConnector.initialize({} as never);

    const options = state.options.at(-1)!;
    expect(options.operator).toBe(true);
    expect(options.administersNode).toBe(true);
    expect(options.capabilities).toEqual(ALL_CAPABILITIES);
    // A single-user executor in this tab: no round trip asking whether it is shared.
    expect(state.multiUserCalls).toBe(0);
  });

  it('stays the operator even if Connect holds a grant', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector, ALL_CAPABILITIES } = await import('./ad4mConnector');
    state.mode = 'browser';
    state.token = GRANT;

    await ad4mConnector.initialize({} as never);

    expect(state.options.at(-1)!.operator).toBe(true);
    expect(state.options.at(-1)!.capabilities).toEqual(ALL_CAPABILITIES);
  });

  it('has no connection URL and forwards nothing to embedded apps', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector, BROWSER_MODE_EMBEDS_MESSAGE } = await import('./ad4mConnector');
    state.mode = 'browser';
    state.token = GRANT;

    const result = await ad4mConnector.initialize({} as never);

    // The getter must be absent in browser mode, not just returning null.
    // languageModelPort checks for the getter's presence to decide whether to expose `converse`;
    // a getter that returns null still exposes it, causing a "Not connected to a node" throw.
    expect(state.options.at(-1)!.connection).toBeUndefined();
    expect(result.connection).toBeUndefined();
    expect(result.embedsUnavailable).toBe(BROWSER_MODE_EMBEDS_MESSAGE);
  });
});

describe('ad4mConnector in node mode (unchanged)', () => {
  it('reads the grant, hands out the URL, and leaves embedded apps alone', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector } = await import('./ad4mConnector');
    state.mode = 'node';
    state.token = GRANT;

    const result = await ad4mConnector.initialize({} as never);

    const options = state.options.at(-1)!;
    expect(options.operator).toBe(false);
    expect(options.capabilities).toEqual([]);
    expect(options.connection!()).toEqual({ url: 'http://localhost:12000', token: GRANT });
    expect(result.connection).toEqual({ port: 12000, token: GRANT, url: 'http://localhost:12000' });
    expect(result.embedsUnavailable).toBeUndefined();
    expect(state.multiUserCalls).toBe(1);
  });

  it('treats a Connect without `mode` as node mode', { timeout: IMPORT_TIMEOUT }, async () => {
    const { inBrowserMode } = await import('./ad4mConnector');
    expect(inBrowserMode({})).toBe(false);
    expect(inBrowserMode(null)).toBe(false);
    expect(inBrowserMode({ mode: 'browser' })).toBe(true);
  });
});
