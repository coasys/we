import { describe, expect, it, vi } from 'vitest';

const created = vi.hoisted(() => ({
  options: [] as { operator?: boolean; administersNode?: boolean; unlockedAtConnect?: boolean }[],
  connect: [] as { appId: string; capabilities: unknown; signer?: unknown }[],
  /** When set, the sign-in fails with this error. */
  failWith: undefined as Error | undefined,
}));

vi.mock('@we/backend-ad4m', async (importActual) => ({
  ...(await importActual<typeof import('@we/backend-ad4m')>()),
  createAd4mBackendPorts: (_client: unknown, _ctx: unknown, options: (typeof created.options)[number]) => {
    created.options.push(options);
    return {};
  },
}));
vi.mock('@we/seed-file', () => ({ default: { ad4m: {}, project: { name: 'WE' } } }));
vi.mock('@coasys/connect', () => ({
  getAd4mConnect: (options: { appId: string; capabilities: unknown; signer?: unknown }) => {
    created.connect.push(options);
    const core = {
      token: GRANT,
      baseUrl: 'http://127.0.0.1:4403',
      port: 4403,
      authState: 'authenticated',
      disconnect: vi.fn(),
    };
    const client = created.failWith
      ? Promise.reject(created.failWith)
      : Promise.resolve({ runtime: { multiUserEnabled: async () => true } });
    return { core, client };
  },
}));
vi.mock('./browserKey', async (importActual) => ({
  ...(await importActual<typeof import('./browserKey')>()),
  keysSupported: async () => true,
  currentKey: async () => ({ scid: 'scid', keyId: 'k1' }),
}));

import { ConnectStopped } from '../platform/webBaseHost';
import { APP_ID, createConnectConnector } from './connectConnector';

// A grant is a JWT: three dot-separated parts. The operator credential is not.
const GRANT = 'eyJhbGciOiJFUzI1NiJ9.eyJjYXBhYmlsaXRpZXMiOltdfQ.c2lnbmF0dXJl';

describe('the Connect connector', () => {
  it('signs in through Connect with the app id and the browser signer, and never as the operator', async () => {
    const prompts = { offer: vi.fn(), match: vi.fn(), pick: vi.fn(), close: vi.fn() };
    const connector = createConnectConnector({
      config: { store: 'https://store.example', storeKey: 'did:key:z6Mk' },
      prompts,
    });
    const result = await connector.initialize({} as never);
    expect(created.connect).toHaveLength(1);
    expect(created.connect[0]).toMatchObject({ appId: APP_ID });
    expect(created.connect[0].signer).toMatchObject({ connect: expect.any(Function), renew: expect.any(Function) });
    expect(created.options[0]).toMatchObject({ operator: false, administersNode: false, unlockedAtConnect: true });
    expect(result.connection).toEqual({ port: 4403, token: GRANT, url: 'http://127.0.0.1:4403' });
    // A browser that is already linked is not asked to link again, and the dialog is gone at the end.
    expect(prompts.offer).not.toHaveBeenCalled();
    expect(prompts.close).toHaveBeenCalled();
    await result.disconnect!();
  });

  it('ends a sign-in that fails as stopped, with its reason, so the person is back at the choice', async () => {
    created.failWith = new Error('Sign-in was cancelled');
    const prompts = { offer: vi.fn(), match: vi.fn(), pick: vi.fn(), close: vi.fn() };
    const connector = createConnectConnector({
      config: { store: 'https://store.example', storeKey: 'did:key:z6Mk' },
      prompts,
    });
    const failure = connector.initialize({} as never);
    await expect(failure).rejects.toBeInstanceOf(ConnectStopped);
    await expect(failure).rejects.toThrow('Sign-in was cancelled');
    expect(prompts.close).toHaveBeenCalled();
    created.failWith = undefined;
  });
});
