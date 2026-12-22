import { describe, expect, it } from 'vitest';

import { heldNames } from '../tests/locks.ts';
import { memoryMasterVault } from '../tests/vault.ts';
import { indexedDbMasterVault, MASTER_LOCK, sealMaster, withMaster } from './masterVault.ts';

const key = (index = 0) => ({ index, secret: Uint8Array.from({ length: 32 }, (_, i) => i + 1) });

describe('the sealed master key', () => {
  it('keeps the secret only as ciphertext under a non-extractable key, and zeroes the caller’s copy', async () => {
    const kept = memoryMasterVault();
    const master = key(2);
    await sealMaster(kept.vault, 'scid1', master, { now: 5 });
    expect(master.secret.every((b) => b === 0)).toBe(true);
    const sealed = kept.saved()!;
    expect(sealed).toMatchObject({ scid: 'scid1', index: 2, createdAt: 5 });
    expect(sealed.wrapKey.extractable).toBe(false);
    expect(sealed.wrapped.data).toHaveLength(48);
    await expect(crypto.subtle.exportKey('raw', sealed.wrapKey)).rejects.toThrow();
    expect(Array.from(sealed.wrapped.data)).not.toEqual(Array.from(key().secret));
  });

  it('keeps no entropy of the words: the sealed record holds a derived key and its index only', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'scid1', key(1));
    expect(Object.keys(kept.saved()!).sort()).toEqual(['createdAt', 'index', 'scid', 'wrapKey', 'wrapped']);
  });

  it('gives the key back for one call and zeroes the secret after, also when the call throws', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'scid1', key(3));
    let held: Uint8Array | undefined;
    expect(
      await withMaster(kept.vault, (m) => {
        held = m.secret;
        return { index: m.index, secret: Array.from(m.secret) };
      }),
    ).toEqual({ index: 3, secret: Array.from(key().secret) });
    expect(held!.every((b) => b === 0)).toBe(true);
    await expect(
      withMaster(kept.vault, (m) => {
        held = m.secret;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(held!.every((b) => b === 0)).toBe(true);
  });

  it('never replaces a master key already sealed, also when two tabs create at once', async () => {
    const kept = memoryMasterVault();
    const results = await Promise.allSettled([
      sealMaster(kept.vault, 'first', key()),
      sealMaster(kept.vault, 'second', key()),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    // Whichever got the lock first is kept; the other is refused, not written over it.
    expect(kept.saved()?.scid).toBe(results[0].status === 'fulfilled' ? 'first' : 'second');
    expect(kept.state.writes).toBe(1);
    expect(kept.state.mostRunning).toBe(1);
  });

  it('replaces the sealed key only when a restore or a rotation says so, and zeroes the refused copy too', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'old', key(0));
    const refused = key(1);
    await expect(sealMaster(kept.vault, 'new', refused)).rejects.toThrow('already sealed');
    expect(refused.secret.every((b) => b === 0)).toBe(true);
    await sealMaster(kept.vault, 'new', key(1), { replace: true });
    expect(kept.saved()).toMatchObject({ scid: 'new', index: 1 });
  });

  it('refuses to open a master key that is not there', async () => {
    await expect(withMaster(memoryMasterVault().vault, () => 1)).rejects.toThrow('no master key');
  });

  it('writes to IndexedDB only while holding the cross-tab lock', async () => {
    let during: boolean | undefined;
    await indexedDbMasterVault.exclusive(async () => {
      during = heldNames.has(MASTER_LOCK);
    });
    expect(during).toBe(true);
    expect(heldNames.has(MASTER_LOCK)).toBe(false);
  });
});
