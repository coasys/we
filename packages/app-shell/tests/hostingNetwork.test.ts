import { afterEach, describe, expect, it, vi } from 'vitest';

// Plain ESM shared by every app's Vite config: the plugin that defines `__WE_NETWORK__`.
import { buildNetwork } from '../../../scripts/seed-vite.mjs';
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
    expect(hostingIndexOf('development')).toBe(DEV);
    expect(Object.keys(HOSTING_INDEXES).sort()).toEqual(['development', 'production', 'staging']);
  });

  it('reads the network a build names, and takes anything else for development', () => {
    expect(networkOf('production')).toBe('production');
    expect(networkOf('staging')).toBe('staging');
    expect(networkOf('development')).toBe('development');
    for (const other of ['dev', '', undefined, null, 'Production']) expect(networkOf(other)).toBe('development');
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
    ['development', DEV],
    [undefined, DEV],
  ])('a %s build uses %s', async (network, index) => {
    expect(await indexFor(network)).toEqual({ index, client: index });
  });
});

describe('WE_NETWORK, as the build reads it', () => {
  it('is development when unset, and the network asked for otherwise', () => {
    expect(buildNetwork({})).toBe('development');
    expect(buildNetwork({ WE_NETWORK: 'staging' })).toBe('staging');
    expect(buildNetwork({ WE_NETWORK: 'development' })).toBe('development');
    expect(buildNetwork({ WE_NETWORK: 'production' })).toBe('production');
  });

  it('refuses any other value rather than guess', () => {
    expect(() => buildNetwork({ WE_NETWORK: 'mainnet' })).toThrow(/development, staging or production/);
  });
});
