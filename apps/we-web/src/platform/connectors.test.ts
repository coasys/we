/**
 * What each web connector tells the ports about the node's operator.
 *
 * The executor keeps some calls — installing and running local AI — to its operator credential, and
 * the ports offer them only where `operator` is true. So a connector that passed the wrong answer
 * either hides working controls from the operator or offers controls the executor refuses. These
 * tests read what each connector hands `createAd4mBackendPorts` — forwarded from Connect's own
 * `operator`/`capabilities` answers, which are Connect's to get right.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => ({
  options: [] as { operator?: boolean; capabilities?: unknown }[],
  token: '',
  operator: false,
  capabilities: null as unknown,
}));

vi.mock('@we/backend-ad4m', async (importActual) => ({
  ...(await importActual<typeof import('@we/backend-ad4m')>()),
  createAd4mBackendPorts: (
    _client: unknown,
    _ctx: unknown,
    options: { operator?: boolean; capabilities?: unknown },
  ) => {
    created.options.push(options);
    return {};
  },
}));

vi.mock('@we/seed-file', () => ({ default: { ad4m: {} } }));

vi.mock('./storedSession', () => ({ storedGuestHost: () => null, hasStoredSession: () => false }));

function fakeCore() {
  return {
    connectedHost: undefined,
    isMultiUser: async () => false,
    get token() {
      return created.token;
    },
    // What Connect answers for the session — the operator's grant in browser mode, the token's
    // grant at a node. Which answer is right is Connect's own test; here it is what it says.
    get operator() {
      return created.operator;
    },
    get capabilities() {
      return created.capabilities;
    },
    baseUrl: 'http://localhost:12000',
    port: 12000,
    userInfo: undefined,
    disconnect: () => {},
    connectAsGuest: async () => ({}),
  };
}

vi.mock('@coasys/ad4m-connect', () => ({
  getAd4mConnect: () => ({ core: fakeCore(), client: Promise.resolve({}) }),
}));

vi.mock('@coasys/ad4m-connect/core', () => ({
  default: function Ad4mConnect() {
    return fakeCore();
  },
}));

// A grant is a JWT: three dot-separated parts. The operator credential is not. Connect decides
// `operator`/`capabilities` from the token now — these stand in for its answers either way.
const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOltdfQ.c2lnbmF0dXJl';
const OPERATOR = 'the-admin-credential';

beforeEach(() => {
  created.options = [];
  vi.stubGlobal('window', { location: { origin: 'https://we.example.test', href: 'https://we.example.test/' } });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The first dynamic import of a connector transforms its module graph (later imports hit the
// shared module cache). The guest one takes ~3.5 s on a CI runner, and over vitest's 5 s default
// when several PRs run at once.
const IMPORT_TIMEOUT = 30_000;

describe('the WE web connector', () => {
  it('forwards the operator and capabilities Connect answers', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector } = await import('./ad4mConnector');

    const GRANTED = [{ with: { domain: '*', pointers: ['*'] }, can: ['agent READ'] }];
    for (const [token, operator, capabilities] of [
      [GRANT, false, GRANTED],
      [OPERATOR, true, null],
    ] as const) {
      created.token = token;
      created.operator = operator;
      created.capabilities = capabilities;
      await ad4mConnector.initialize({} as never);
      const options = created.options.at(-1)!;
      expect(options.operator).toBe(operator);
      expect(options.capabilities).toBe(capabilities);
    }
    // Both answers were exercised: the app's grant is not the operator, the admin credential is.
    expect(created.options.map((o) => o.operator)).toEqual([false, true]);
  });
});

describe('the guest connector', () => {
  it('passes operator: false, whatever the token is', { timeout: IMPORT_TIMEOUT }, async () => {
    const { createGuestConnector } = await import('./guestConnector');

    for (const token of [GRANT, OPERATOR]) {
      created.token = token;
      await createGuestConnector('https://node.example.org').initialize({} as never);
    }
    expect(created.options.map((o) => o.operator)).toEqual([false, false]);
  });
});
