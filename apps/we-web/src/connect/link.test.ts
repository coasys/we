import { describe, expect, it, vi } from 'vitest';

import type { BrowserKey, KeyVault } from './browserKey';
import { FakeStore, fixtureKey, world } from './fakes.testing';
import { type LinkRun, runLink, stillLinked } from './link';
import { StoreClient } from './store';

const NOW = world.now * 1000;
const BASE = 'https://store.example';

function memoryVault(): KeyVault & { kept?: BrowserKey } {
  const vault: KeyVault & { kept?: BrowserKey } = {
    load: async () => vault.kept,
    save: async (key) => void (vault.kept = key),
    clear: async () => void (vault.kept = undefined),
  };
  return vault;
}

async function setup(options: { now?: () => number; expiresAt?: number } = {}) {
  const fake = new FakeStore(BASE);
  const now = options.now ?? (() => NOW);
  const store = new StoreClient(BASE, fake.storeKey, fake.fetch, now);
  const vault = memoryVault();
  const abort = new AbortController();
  const onMatch = vi.fn();
  const run: LinkRun = {
    key: await fixtureKey(NOW),
    store,
    vault,
    hint: 'Test browser',
    now,
    onMatch,
    expiresAt: options.expiresAt ?? world.now + 300,
    signal: abort.signal,
  };
  return { fake, store, vault, abort, onMatch, run };
}

describe('linking this browser', () => {
  it('claims the holder’s offer, shows the match code and keeps the key id the log gives it', async () => {
    const { fake, vault, onMatch, run } = await setup();
    fake.offer();
    const linked = await runLink(run);
    expect(onMatch).toHaveBeenCalledWith(fake.match());
    expect(linked).toMatchObject({ scid: world.scid, keyId: world.browser.keyId });
    expect(vault.kept).toMatchObject({ scid: world.scid, keyId: world.browser.keyId });
    expect(fake.refused).toEqual([]);
  });

  it('ends when the code runs out, instead of showing a code that no longer works', async () => {
    let t = NOW;
    const { fake, run } = await setup({ now: () => (t += 1000), expiresAt: world.now + 3 });
    fake.pollMs = 1;
    await expect(runLink(run)).rejects.toThrow('The code expired. Try again.');
  });

  it('ends a wait for the offer at once when the person cancels', async () => {
    const { fake, abort, run } = await setup();
    // A poll that would outlast the test: only the abort can end it.
    fake.pollMs = 60_000;
    const linking = runLink(run);
    setTimeout(() => abort.abort(), 10);
    await expect(linking).rejects.toThrow('Linking was cancelled');
  });
});

describe('whether this browser is still linked', () => {
  it('is linked while the log lists its key, and not once the log no longer does', async () => {
    const { fake, store } = await setup();
    const key = { ...(await fixtureKey(NOW)), scid: world.scid, keyId: world.browser.keyId };
    // The log before the link does not list the browser's key: as after the person removed it.
    expect(await stillLinked(store, key)).toBe(false);
    fake.claimed = { offerId: world.browser.offerId };
    expect(await stillLinked(store, key)).toBe(true);
    expect(await stillLinked(store, { ...key, keyId: 'd9' })).toBe(false);
  });
});
