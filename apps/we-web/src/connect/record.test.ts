import { describe, expect, it } from 'vitest';

import type { BrowserKey, KeyVault } from './browserKey';
import { FakeStore, fixtureKey, world } from './fakes.testing';
import { pickerList } from './record';
import { StoreClient } from './store';

const NOW = world.now * 1000;
const BASE = 'https://store.example';

async function setup() {
  const fake = new FakeStore(BASE);
  fake.claimed = { offerId: world.browser.offerId };
  const key: BrowserKey = { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId };
  const vault: KeyVault & { kept?: BrowserKey } = {
    kept: key,
    load: async () => vault.kept,
    save: async (next) => void (vault.kept = next),
    clear: async () => void (vault.kept = undefined),
  };
  return { fake, key, vault };
}

describe('the picker list', () => {
  it('lists the devices and keeps the marks the record raised', async () => {
    const { fake, key, vault } = await setup();
    const store = new StoreClient(BASE, fake.storeKey, fake.fetch, () => NOW);
    const devices = await pickerList(store, key, vault, world.browser.keyId, world.scid);
    expect(Array.isArray(devices)).toBe(true);
    expect(vault.kept?.seen).toBeDefined();
  });

  it('refuses an older record than another tab has accepted since this key was loaded', async () => {
    const { fake, key, vault } = await setup();
    // Another tab accepts a newer record while this one waits for the store.
    const ahead = { version: 1_000_000, seq: 1_000_000, attestations: {}, holderFacts: {} };
    const store = new StoreClient(
      BASE,
      fake.storeKey,
      async (input, init) => {
        const response = await fake.fetch(input, init);
        if (String(input).includes('/v1/private/')) vault.kept = { ...vault.kept!, seen: ahead };
        return response;
      },
      () => NOW,
    );
    await expect(pickerList(store, key, vault, world.browser.keyId, world.scid)).rejects.toBeDefined();
    expect(vault.kept?.seen).toEqual(ahead);
  });

  it('does not save the key back when another tab dropped it meanwhile', async () => {
    const { fake, key, vault } = await setup();
    const store = new StoreClient(
      BASE,
      fake.storeKey,
      async (input, init) => {
        const response = await fake.fetch(input, init);
        if (String(input).includes('/v1/private/')) vault.kept = undefined;
        return response;
      },
      () => NOW,
    );
    await pickerList(store, key, vault, world.browser.keyId, world.scid);
    expect(vault.kept).toBeUndefined();
  });
});
