/**
 * What each web connector tells the ports about the host's operator, what it reads of the account,
 * and how it ends a session.
 *
 * The executor keeps some calls (installing and running local AI) to its operator credential, and
 * the ports offer them only where `operator` is true. An account on somebody else's host is never the
 * operator, whatever token it holds. These tests read what each connector hands
 * `createAd4mBackendPorts`, with a fake client in place of a host (and of Coasys Connect).
 */
import { createHostSessions, type HostedPort, type PlatformStorage } from '@we/app-shell/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accountOf, createHostedConnector, HostedUnreachable, SessionEnded } from './hostedConnector';

const created = vi.hoisted(() => ({
  options: [] as { operator?: boolean; administersNode?: boolean }[],
  connect: [] as Record<string, unknown>[],
  token: '',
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
    return { core: fakeCore(), client: Promise.resolve(connectClient) };
  },
}));

// A grant is a JWT: three dot-separated parts. The operator credential is not.
const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOltdfQ.c2lnbmF0dXJl';
const OPERATOR = 'the-admin-credential';
const ADDRESS = 'https://host.example';

function memory(): PlatformStorage {
  const data = new Map<string, string>();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

interface FakeOptions {
  status?: () => Promise<{ isInitialized: boolean; isUnlocked: boolean }>;
  info?: () => Promise<unknown>;
  logout?: () => Promise<unknown>;
}

function fakeClient(options: FakeOptions = {}) {
  const closed = vi.fn();
  const logout = vi.fn(options.logout ?? (async () => true));
  const client = {
    agent: {
      status: options.status ?? (async () => ({ isInitialized: true, isUnlocked: true })),
      hostingUserInfo: options.info ?? (async () => ({ email: 'a@b.co', remainingCredits: '12.5', freeAccess: false })),
      logout,
    },
    close: closed,
  };
  return { client: client as never, closed, logout };
}

beforeEach(() => {
  created.options = [];
  vi.stubGlobal('window', { location: { origin: 'https://we.example.test', href: 'https://we.example.test/' } });
  vi.stubGlobal('document', { querySelectorAll: () => [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The first dynamic import of a connector transforms its module graph (later imports hit the
// shared module cache). It takes ~3.5 s on a CI runner, and over vitest's 5 s default when several
// PRs run at once.
const IMPORT_TIMEOUT = 30_000;

describe('the WE web connector', () => {
  it('connects as the registered app, through the endpoints of this build', { timeout: IMPORT_TIMEOUT }, async () => {
    const { ad4mConnector } = await import('./ad4mConnector');
    const { APP_ENDPOINTS } = await import('./endpoints');

    await ad4mConnector.initialize({} as never);
    expect(created.connect.at(-1)).toMatchObject({
      appId: 'coasys-app',
      endpoints: {
        authDomain: APP_ENDPOINTS.identityOrigin,
        platform: APP_ENDPOINTS.apiOrigin,
        store: APP_ENDPOINTS.storeOrigin,
      },
    });
  });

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
});

describe('the hosted connector', () => {
  it('passes operator: false and administersNode: false, whatever the token is', async () => {
    for (const token of [GRANT, OPERATOR]) {
      const store = createHostSessions(memory());
      store.save({ address: ADDRESS, token, email: 'a@b.co' });
      await createHostedConnector({ store, client: () => fakeClient().client }).initialize({} as never);
    }
    expect(created.options.map((o) => o.operator)).toEqual([false, false]);
    expect(created.options.map((o) => o.administersNode)).toEqual([false, false]);
  });

  it("hands over the host and the account's credits", async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co', host: { name: 'Host Example' } });
    const result = await createHostedConnector({ store, client: () => fakeClient().client }).initialize({} as never);
    expect(result.host).toMatchObject({ name: 'Host Example', url: ADDRESS });
    expect(result.account).toEqual({ email: 'a@b.co', remainingCredits: 12.5, freeAccess: false });
    expect(result.connection).toEqual({ port: 443, token: GRANT, url: ADDRESS });
    expect(result.guest).toBeUndefined();
  });

  it('marks the session as a customer of the host, so the credits screen follows its account', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const result = await createHostedConnector({ store, client: () => fakeClient().client }).initialize({} as never);
    expect(result.hosted).toBe(true);
  });

  it('carries on without an account when the host does not say', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const result = await createHostedConnector({
      store,
      client: () =>
        fakeClient({
          info: async () => {
            throw new Error('no such call');
          },
        }).client,
    }).initialize({} as never);
    expect(result.account).toBeUndefined();
  });

  it('reads credits that are unlimited as unlimited', () => {
    expect(accountOf({ remainingCredits: 'unlimited', freeAccess: true })).toMatchObject({
      remainingCredits: Infinity,
      freeAccess: true,
    });
    expect(accountOf(null)).toBeNull();
  });

  it('ends the session the host turned down, and says so', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const { client, closed } = fakeClient({
      status: async () => {
        throw Object.assign(new Error('unauthorized'), { status: 401 });
      },
    });
    const failed = await createHostedConnector({ store, client: () => client })
      .initialize({} as never)
      .catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(SessionEnded);
    expect(store.read().session).toBeNull();
    expect(store.read().hosts).toEqual([ADDRESS]);
    expect(closed).toHaveBeenCalled();
  });

  it('keeps the session when the host does not answer, and says it is unreachable', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const { client } = fakeClient({
      status: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const failed = await createHostedConnector({ store, client: () => client })
      .initialize({} as never)
      .catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(HostedUnreachable);
    expect((failed as Error).message).toBe("Can't reach host.example.");
    expect(store.read().session?.token).toBe(GRANT);
  });

  it('is an error, not a screen, when no session was kept', async () => {
    const store = createHostSessions(memory());
    await expect(
      createHostedConnector({ store, client: () => fakeClient().client }).initialize({} as never),
    ).rejects.toThrow('Choose a host to sign in to.');
  });

  it('signs out on the host and forgets the session here', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const fake = fakeClient();
    const result = await createHostedConnector({ store, client: () => fake.client }).initialize({} as never);
    await result.disconnect?.();
    expect(fake.logout).toHaveBeenCalled();
    expect(store.read().session).toBeNull();
  });

  it('forgets the session here even when the host is gone', async () => {
    const store = createHostSessions(memory());
    store.save({ address: ADDRESS, token: GRANT, email: 'a@b.co' });
    const fake = fakeClient({
      logout: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const result = await createHostedConnector({ store, client: () => fake.client }).initialize({} as never);
    await result.disconnect?.();
    expect(store.read().session).toBeNull();
  });
});

describe('the guest connector', () => {
  function port(
    overrides: Partial<HostedPort> = {},
  ): HostedPort & { create: ReturnType<typeof vi.fn>; login: ReturnType<typeof vi.fn> } {
    return {
      check: async () => ({ emailSignIn: true }),
      create: vi.fn(async () => {}),
      login: vi.fn(async () => GRANT),
      logout: async () => {},
      ...overrides,
    } as never;
  }

  async function connector(
    store: ReturnType<typeof createHostSessions>,
    p: HostedPort,
    host = 'https://node.example.org',
  ) {
    const { createGuestConnector } = await import('./guestConnector');
    let n = 0;
    return createGuestConnector(host, {
      store,
      port: p,
      randomId: () => `id${++n}`,
      connector: (s) => createHostedConnector({ store: s, client: () => fakeClient().client }),
    });
  }

  it('makes an account, signs in, and passes operator: false', { timeout: IMPORT_TIMEOUT }, async () => {
    const store = createHostSessions(memory());
    const p = port();
    const result = await (await connector(store, p)).initialize({} as never);
    expect(p.create).toHaveBeenCalledWith('https://node.example.org', 'guest-id1@flux.demo', 'id2');
    expect(result.guest).toBe(true);
    expect(created.options.map((o) => o.operator)).toEqual([false]);
    expect(store.read().session).toMatchObject({ guest: true, email: 'guest-id1@flux.demo' });
    // A guest's host is not listed as one the person added.
    expect(store.read().hosts).toEqual([]);
  });

  it('uses the kept guest on a reload, making no account', async () => {
    const store = createHostSessions(memory());
    store.save({
      address: 'https://node.example.org',
      token: GRANT,
      email: 'g@flux.demo',
      guest: true,
      guestSecret: 's',
    });
    const p = port({ accepts: async () => true });
    await (await connector(store, p)).initialize({} as never);
    expect(p.create).not.toHaveBeenCalled();
    expect(p.login).not.toHaveBeenCalled();
  });

  it('signs the same guest in again when the host ended its session', async () => {
    const store = createHostSessions(memory());
    store.save({
      address: 'https://node.example.org',
      token: 'old',
      email: 'g@flux.demo',
      guest: true,
      guestSecret: 's',
    });
    const p = port({ accepts: async () => false });
    await (await connector(store, p)).initialize({} as never);
    expect(p.create).not.toHaveBeenCalled();
    expect(p.login).toHaveBeenCalledWith('https://node.example.org', 'g@flux.demo', 's');
    expect(store.read().session?.token).toBe(GRANT);
  });

  it('is not a session of somebody who signed in: hasStoredSession says so', async () => {
    const { hasStoredSession } = await import('./guestConnector');
    const store = createHostSessions(memory());
    expect(hasStoredSession(store)).toBe(false);
    store.save({ address: ADDRESS, token: 't', email: 'g@flux.demo', guest: true });
    expect(hasStoredSession(store)).toBe(false);
    store.save({ address: ADDRESS, token: 't', email: 'a@b.co' });
    expect(hasStoredSession(store)).toBe(true);
  });
});
