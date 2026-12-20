import { afterEach, describe, expect, it, vi } from 'vitest';

// Plain ESM shared by every app's Vite config: the plugin that defines `__WE_UNIVERSE__`.
import { buildUniverse } from '../../../scripts/seed-vite.mjs';
import { hostingIndexOf, hostingIndexUnit, universeOf } from '../src/shared/hosting/universe';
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

describe('the hosting index of each universe', () => {
  it('is the one the seed names for that universe', () => {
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
    vi.stubGlobal('__WE_UNIVERSE__', 'production');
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

  it('reads the universe a build names, and takes anything else for development', () => {
    expect(universeOf('production')).toBe('production');
    expect(universeOf('staging')).toBe('staging');
    expect(universeOf('development')).toBe('development');
    for (const other of ['dev', '', undefined, null, 'Production']) expect(universeOf(other)).toBe('development');
  });
});

describe('a build constant picks the index of every client', () => {
  async function indexFor(universe: string | undefined) {
    vi.resetModules();
    if (universe !== undefined) vi.stubGlobal('__WE_UNIVERSE__', universe);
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
  ])('a %s build uses %s', async (universe, index) => {
    expect(await indexFor(universe)).toEqual({ index, client: index });
  });

  it('uses none for an app whose seed names none', async () => {
    provideSeed({} as WeSeedFile);
    const { defaultHostingIndex } = await import('../src/shared/hosting/indexClient');
    expect(defaultHostingIndex()).toBeNull();
  });
});

describe('WE_UNIVERSE, as the build reads it', () => {
  it('is development when unset, and the universe asked for otherwise', () => {
    expect(buildUniverse({})).toBe('development');
    expect(buildUniverse({ WE_UNIVERSE: 'staging' })).toBe('staging');
    expect(buildUniverse({ WE_UNIVERSE: 'development' })).toBe('development');
    expect(buildUniverse({ WE_UNIVERSE: 'production' })).toBe('production');
  });

  it('refuses any other value rather than guess', () => {
    expect(() => buildUniverse({ WE_UNIVERSE: 'mainnet' })).toThrow(/development, staging or production/);
  });
});
