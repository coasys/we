import { describe, expect, it } from 'vitest';

import type { BrowserKey, KeyVault } from './browserKey';
import { fixtureKey, world } from './fakes.testing';
import { isLinkedBrowser } from './linkedBrowser';

const NOW = Date.now();
const CONFIG = { store: 'https://store.example', storeKey: 'did:key:z6Mk' };
const vaultOf = (key: BrowserKey | undefined): KeyVault => ({
  load: async () => key,
  save: async () => {},
  clear: async () => {},
});

describe('whether this browser is a linked one', () => {
  it('is not where the build has no identity store', async () => {
    const key = { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId };
    expect(await isLinkedBrowser(null, vaultOf(key))).toBe(false);
  });

  it('is not without a key, or with a key that was never linked', async () => {
    expect(await isLinkedBrowser(CONFIG, vaultOf(undefined))).toBe(false);
    expect(await isLinkedBrowser(CONFIG, vaultOf(await fixtureKey(NOW)))).toBe(false);
  });

  it('is with a linked key, without asking the store', async () => {
    const key = { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId };
    // No server answers at this address: the vault alone decides.
    expect(await isLinkedBrowser({ ...CONFIG, store: 'http://127.0.0.1:1' }, vaultOf(key))).toBe(true);
  });
});
