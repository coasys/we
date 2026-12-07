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
  connectOptions: [] as Record<string, unknown>[],
  mode: 'browser' as string | undefined,
  token: '',
  operator: true,
  capabilities: null as unknown,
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
  getAd4mConnect: (options: Record<string, unknown>) => {
    state.connectOptions.push(options);
    return {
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
        // What Connect answers in this mode — the operator's grant in the browser, the token's at a
        // node. The connector forwards it; which answer is right is Connect's own test.
        get operator() {
          return state.operator;
        },
        get capabilities() {
          return state.capabilities;
        },
        // Connect keeps its default localhost URL in browser mode; nothing listens there.
        baseUrl: 'http://localhost:12000',
        port: 12000,
        authState: 'authenticated',
        userInfo: undefined,
        disconnect: async () => {},
      },
      client: Promise.resolve({}),
    };
  },
}));

const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOnsiY2FwYWJpbGl0aWVzIjpbXX19.c2ln';
const IMPORT_TIMEOUT = 30_000;

/** The operator's grant, as Connect's `capabilities` answers it for the in-tab executor. */
const ALL = [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }];

beforeEach(() => {
  state.options = [];
  state.connectOptions = [];
  state.multiUserCalls = 0;
  vi.stubGlobal('window', { location: { origin: 'https://we.example.test', href: 'https://we.example.test/' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ad4mConnector in browser mode', () => {
  it(
    'forwards the operator grant Connect answers, without reading the token',
    { timeout: IMPORT_TIMEOUT },
    async () => {
      const { ad4mConnector } = await import('./ad4mConnector');
      state.mode = 'browser';
      state.token = '';
      state.operator = true;
      state.capabilities = ALL;

      await ad4mConnector.initialize({} as never);

      const options = state.options.at(-1)!;
      expect(options.operator).toBe(true);
      expect(options.administersNode).toBe(true);
      expect(options.capabilities).toEqual(ALL);
      // A single-user executor in this tab: no round trip asking whether it is shared.
      expect(state.multiUserCalls).toBe(0);
    },
  );

  it('forwards Connect’s answer even when Connect holds a grant', { timeout: IMPORT_TIMEOUT }, async () => {
    // The token may still say "grant" (it is not the session's authority — the Worker socket is
    // the operator), so the connector must not read it: it forwards `core.operator`/`capabilities`.
    const { ad4mConnector } = await import('./ad4mConnector');
    state.mode = 'browser';
    state.token = GRANT;
    state.operator = true;
    state.capabilities = ALL;

    await ad4mConnector.initialize({} as never);

    expect(state.options.at(-1)!.operator).toBe(true);
    expect(state.options.at(-1)!.capabilities).toEqual(ALL);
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

  it(
    'hands Connect the build-time ICE servers as webExecutor.config.iceServers',
    { timeout: IMPORT_TIMEOUT },
    async () => {
      const { ad4mConnector } = await import('./ad4mConnector');
      state.mode = 'browser';
      const servers = [
        { urls: ['stun:stun.example.test:3478'] },
        { urls: ['turn:turn.example.test:3478'], username: 'u', credential: 'p' },
      ];
      vi.stubEnv('VITE_ICE_SERVERS', JSON.stringify(servers));

      await ad4mConnector.initialize({} as never);

      expect(state.connectOptions.at(-1)!.webExecutor).toEqual({ config: { iceServers: servers } });
      vi.unstubAllEnvs();
    },
  );

  it(
    'leaves webExecutor unset without VITE_ICE_SERVERS, and ignores a malformed value',
    { timeout: IMPORT_TIMEOUT },
    async () => {
      const { ad4mConnector } = await import('./ad4mConnector');
      state.mode = 'browser';
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      await ad4mConnector.initialize({} as never);
      expect(state.connectOptions.at(-1)!.webExecutor).toBeUndefined();

      vi.stubEnv('VITE_ICE_SERVERS', '{"not":"an array"}');
      await ad4mConnector.initialize({} as never);
      expect(state.connectOptions.at(-1)!.webExecutor).toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();

      vi.unstubAllEnvs();
      warn.mockRestore();
    },
  );
});

describe('ad4mConnector in node mode (unchanged)', () => {
  it('reads the grant, hands out the URL, and leaves embedded apps alone', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector } = await import('./ad4mConnector');
    state.mode = 'node';
    state.token = GRANT;
    // What Connect answers for a grant token (its own decode is tested on the ad4m side).
    state.operator = false;
    state.capabilities = [];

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
