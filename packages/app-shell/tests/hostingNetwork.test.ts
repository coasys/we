import { afterEach, describe, expect, it, vi } from 'vitest';

// Plain ESM shared by every app's Vite config: the plugin that defines `__WE_NETWORK__`.
import { buildNetwork, identityStore } from '../../../scripts/seed-vite.mjs';
import { HOSTING_INDEXES, hostingIndexOf, networkOf } from '../src/shared/hosting/network';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const PRODUCTION = 'https://hosting.coasys.app';
const STAGING = 'https://hosting-staging.coasys.app';
const DEV = 'https://hosting-dev.coasys.app';

describe('the hosting index of each network', () => {
  it('has its own index per network', () => {
    expect(hostingIndexOf('production')).toBe(PRODUCTION);
    expect(hostingIndexOf('staging')).toBe(STAGING);
    expect(hostingIndexOf('dev')).toBe(DEV);
    expect(Object.keys(HOSTING_INDEXES).sort()).toEqual(['dev', 'production', 'staging']);
  });

  it('reads the network a build names, and takes anything else for staging', () => {
    expect(networkOf('production')).toBe('production');
    expect(networkOf('dev')).toBe('dev');
    for (const other of ['staging', '', undefined, null, 'Production']) expect(networkOf(other)).toBe('staging');
  });
});

describe('a build constant picks the index of every client', () => {
  async function indexFor(network: string | undefined) {
    vi.resetModules();
    if (network !== undefined) vi.stubGlobal('__WE_NETWORK__', network);
    const { DEFAULT_HOSTING_INDEX, HostingIndexClient } = await import('../src/shared/hosting/indexClient');
    return { index: DEFAULT_HOSTING_INDEX, client: new HostingIndexClient({ fetch: vi.fn() }).baseUrl };
  }

  it.each([
    ['production', PRODUCTION],
    ['staging', STAGING],
    ['dev', DEV],
    [undefined, STAGING],
  ])('a %s build uses %s', async (network, index) => {
    expect(await indexFor(network)).toEqual({ index, client: index });
  });
});

describe('WE_NETWORK, as the build reads it', () => {
  it('is staging when unset, and the network asked for otherwise', () => {
    expect(buildNetwork({})).toBe('staging');
    expect(buildNetwork({ WE_NETWORK: 'staging' })).toBe('staging');
    expect(buildNetwork({ WE_NETWORK: 'dev' })).toBe('dev');
    expect(buildNetwork({ WE_NETWORK: 'production' })).toBe('production');
  });

  it('refuses any other value rather than guess', () => {
    expect(() => buildNetwork({ WE_NETWORK: 'mainnet' })).toThrow(/dev, staging or production/);
  });
});

describe('the identity store of a build, which a browser links against', () => {
  const STAGING = { url: 'https://store.ad4m.dev', keys: ['z6MkhPbF9K34GSKpCo9n7XVdAoCctP2Kw7SNJeRWLx7bu9Fj'] };

  afterEach(() => vi.restoreAllMocks());

  it('is the staging store for staging and dev builds', () => {
    expect(identityStore({}, 'staging')).toEqual(STAGING);
    expect(identityStore({}, 'dev')).toEqual(STAGING);
  });

  it('is none for a production build with no keys given, and says so', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(identityStore({}, 'production')).toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('AD4M_IDENTITY_STORE_KEYS'));
  });

  it('takes production’s keys from the environment, for production’s own store', () => {
    expect(identityStore({ AD4M_IDENTITY_STORE_KEYS: 'z6MkA, z6MkB' }, 'production')).toEqual({
      url: 'https://store.coasys.id',
      keys: ['z6MkA', 'z6MkB'],
    });
  });

  it('never carries one store’s keys to another store named by the environment', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(identityStore({ AD4M_IDENTITY_STORE_URL: 'https://other.example/' }, 'staging')).toBeNull();
    expect(warn).toHaveBeenCalled();
    expect(
      identityStore(
        { AD4M_IDENTITY_STORE_URL: 'https://other.example/', AD4M_IDENTITY_STORE_KEYS: 'z6MkC' },
        'staging',
      ),
    ).toEqual({
      url: 'https://other.example',
      keys: ['z6MkC'],
    });
  });
});
