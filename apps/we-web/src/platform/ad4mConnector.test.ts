/**
 * What the web connector tells the ports about the host's operator, and how it connects.
 *
 * The executor keeps some calls (installing and running local AI) to its operator credential, and
 * the ports offer them only where `operator` is true. These tests read what the connector hands
 * `createAd4mBackendPorts`, with a fake client in place of a host (and of Coasys Connect).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => ({
  options: [] as { operator?: boolean; administersNode?: boolean }[],
  connect: [] as Record<string, unknown>[],
  token: '',
  /** When set, the Connect client settles with it rather than at once: the person still in the window. */
  gate: null as Promise<unknown> | null,
}));

vi.mock('@we/backend-ad4m', async (importActual) => ({
  ...(await importActual<typeof import('@we/backend-ad4m')>()),
  createAd4mBackendPorts: (_client: unknown, _ctx: unknown, options: { operator?: boolean }) => {
    created.options.push(options);
    return {};
  },
}));

vi.mock('@we/seed-file', () => ({ default: { ad4m: {} } }));

const connectClient = { runtime: { multiUserEnabled: async () => false } };

function fakeCore() {
  return {
    get token() {
      return created.token;
    },
    baseUrl: 'http://localhost:12000',
    port: 12000,
    disconnect: () => {},
    connectAsGuest: async () => connectClient,
    authState: 'authenticated',
    addEventListener: () => {},
  };
}

vi.mock('@coasys/connect', () => ({
  getAd4mConnect: (options: Record<string, unknown>) => {
    created.connect.push(options);
    return { core: fakeCore(), client: created.gate ?? Promise.resolve(connectClient) };
  },
}));

// A grant is a JWT: three dot-separated parts. The operator credential is not.
const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOltdfQ.c2lnbmF0dXJl';
const OPERATOR = 'the-admin-credential';

beforeEach(() => {
  created.options = [];
  vi.stubGlobal('window', { location: { origin: 'https://we.example.test', href: 'https://we.example.test/' } });
  vi.stubGlobal('document', { querySelectorAll: () => [] });
});

afterEach(() => {
  created.gate = null;
  vi.unstubAllGlobals();
});

// The first dynamic import of a connector transforms its module graph (later imports hit the
// shared module cache). It takes ~3.5 s on a CI runner, and over vitest's 5 s default when several
// PRs run at once.
const IMPORT_TIMEOUT = 30_000;

describe('the WE web connector', () => {
  it(
    'connects as the app, through the popup of the identity site of this build',
    { timeout: IMPORT_TIMEOUT },
    async () => {
      const { ad4mConnector } = await import('./ad4mConnector');
      const { APP_ENDPOINTS } = await import('./endpoints');
      vi.stubGlobal('window', {
        location: { origin: 'https://we.example.test', href: 'https://we.example.test/' },
        origin: 'https://we.example.test',
        addEventListener: () => {},
        removeEventListener: () => {},
      });

      await ad4mConnector.initialize({} as never);
      const options = created.connect.at(-1) as {
        appId: string;
        endpoints?: unknown;
        signer?: unknown;
        authDomain?: string;
      };
      expect(options.appId).toBe('coasys-app');
      // No platform registry, no store, no signer of its own: the library's popup talks to the identity site.
      expect(options.endpoints).toBeUndefined();
      expect(options.signer).toBeUndefined();
      expect(options.authDomain).toBe(APP_ENDPOINTS.identityOrigin);
    },
  );

  it(
    'says it waits on the Coasys ID window until the person finishes, and stops when they fail',
    {
      timeout: IMPORT_TIMEOUT,
    },
    async () => {
      const { ad4mConnector } = await import('./ad4mConnector');
      const told: (string | null)[] = [];
      const ctx = { waitingOnPerson: (window: string | null) => told.push(window) } as never;

      let finish!: () => void;
      created.gate = new Promise((resolve) => (finish = () => resolve(connectClient)));
      const booting = ad4mConnector.initialize(ctx);
      expect(told).toEqual(['Coasys ID']);
      finish();
      await booting;
      expect(told).toEqual(['Coasys ID', null]);

      told.length = 0;
      created.gate = Promise.reject(new Error('The Connect window was closed'));
      await expect(ad4mConnector.initialize(ctx)).rejects.toThrow('closed');
      expect(told).toEqual(['Coasys ID', null]);
    },
  );

  it('passes operator: holdsOperatorCredential(token)', { timeout: IMPORT_TIMEOUT }, async () => {
    const { holdsOperatorCredential } = await import('@we/backend-ad4m');
    const { ad4mConnector } = await import('./ad4mConnector');

    for (const token of [GRANT, OPERATOR]) {
      created.token = token;
      await ad4mConnector.initialize({} as never);
      expect(created.options.at(-1)?.operator).toBe(holdsOperatorCredential(token));
    }
    // Both answers were exercised: the app's grant is not the operator, the admin credential is.
    expect(created.options.map((o) => o.operator)).toEqual([false, true]);
  });

  it('hands an embedded app the current token after Connect renews it', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector } = await import('./ad4mConnector');
    created.token = GRANT;
    const result = await ad4mConnector.initialize({} as never);
    created.token = `${GRANT}-renewed`;
    expect(result.connection?.token).toBe(`${GRANT}-renewed`);
  });

  it(
    'is hosted on a multi-user executor, and not on one the session operates',
    { timeout: IMPORT_TIMEOUT },
    async () => {
      const { backendFor } = await import('./backendFor');
      created.token = GRANT;
      const live = fakeCore() as never;
      const on = (multiUser: boolean) => ({ runtime: { multiUserEnabled: async () => multiUser } }) as never;
      expect((await backendFor(on(true), live, {} as never)).hosted).toBe(true);
      expect((await backendFor(on(false), live, {} as never)).hosted).toBe(false);
    },
  );
});
