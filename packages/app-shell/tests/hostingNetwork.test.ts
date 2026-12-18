import { afterEach, describe, expect, it, vi } from 'vitest';

// Plain ESM shared by every app's Vite config: the plugin that defines `__WE_NETWORK__`.
import { buildNetwork } from '../../../scripts/seed-vite.mjs';
import { hostingIndexOf, hostingIndexUnit, networkOf } from '../src/shared/hosting/network';
import { provideSeed } from '../src/shared/seedRegistry';
import type { WeSeedFile } from '../src/types/seed';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

const PRODUCTION = 'https://hosting.example.org';
const STAGING = 'https://hosting-staging.example.org';
const DEV = 'https://hosting-dev.example.org';
const hostingIndex = { production: PRODUCTION, staging: STAGING, development: DEV };

describe('the hosting index of each network', () => {
  it('is the one the seed names for that network', () => {
    expect(hostingIndexOf('production', { hostingIndex })).toBe(PRODUCTION);
    expect(hostingIndexOf('staging', { hostingIndex })).toBe(STAGING);
    expect(hostingIndexOf('development', { hostingIndex })).toBe(DEV);
  });

  it('is none where the seed names none', () => {
    expect(hostingIndexOf('production', {})).toBeNull();
    expect(hostingIndexOf('staging', { hostingIndex: { production: PRODUCTION } })).toBeNull();
    expect(hostingIndexOf('development', { hostingIndex: { development: ' ' } })).toBeNull();
    expect(hostingIndexOf('production', null)).toBeNull();
  });

  it('is none for an address the shared rule rejects, so the shell still starts', async () => {
    for (const bad of [
      'https://hosting.example.org?region=eu',
      'https://hosting.example.org/#x',
      'https://u:p@hosting.example.org',
      'https://hosting.example.org/api',
      'http://hosting.example.org',
    ]) {
      expect(hostingIndexOf('production', { hostingIndex: { production: bad } })).toBeNull();
    }
    expect(hostingIndexOf('production', { hostingIndex: { production: `${PRODUCTION}/` } })).toBe(`${PRODUCTION}/`);
    vi.resetModules();
    vi.stubGlobal('__WE_NETWORK__', 'production');
    const { provideSeed: provide } = await import('../src/shared/seedRegistry');
    provide({ hostingIndex: { production: 'https://hosting.example.org?region=eu' } } as WeSeedFile);
    const { HostingIndexClient } = await import('../src/shared/hosting/indexClient');
    expect(new HostingIndexClient({ fetch: vi.fn() }).baseUrl).toBe('');
  });

  it("takes the unit of the index's prices from the seed, and none where it names none", () => {
    expect(hostingIndexUnit({ hostingIndexUnit: 'HF' })).toBe('HF');
    expect(hostingIndexUnit({})).toBe('');
    expect(hostingIndexUnit(null)).toBe('');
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
    const { provideSeed: provide } = await import('../src/shared/seedRegistry');
    provide({ hostingIndex } as WeSeedFile);
    const { defaultHostingIndex, HostingIndexClient } = await import('../src/shared/hosting/indexClient');
    return { index: defaultHostingIndex(), client: new HostingIndexClient({ fetch: vi.fn() }).baseUrl };
  }

  it.each([
    ['production', PRODUCTION],
    ['staging', STAGING],
    ['development', DEV],
    [undefined, DEV],
  ])('a %s build uses %s', async (network, index) => {
    expect(await indexFor(network)).toEqual({ index, client: index });
  });

  it('uses none for an app whose seed names none', async () => {
    provideSeed({} as WeSeedFile);
    const { defaultHostingIndex } = await import('../src/shared/hosting/indexClient');
    expect(defaultHostingIndex()).toBeNull();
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
