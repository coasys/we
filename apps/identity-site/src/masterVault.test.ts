import { describe, expect, it } from 'vitest';

import { heldNames } from '../tests/locks.ts';
import { memoryMasterVault } from '../tests/vault.ts';
import { indexedDbMasterVault, MASTER_LOCK, sealMaster, withMaster } from './masterVault.ts';

const secret = () => Uint8Array.from({ length: 32 }, (_, i) => i + 1);

describe('the sealed master key', () => {
  it('keeps the secret only as ciphertext under a non-extractable key, and zeroes the caller’s copy', async () => {
    const kept = memoryMasterVault();
    const bytes = secret();
    await sealMaster(kept.vault, 'scid1', bytes, 5);
    expect(bytes.every((b) => b === 0)).toBe(true);
    const sealed = kept.saved()!;
    expect(sealed).toMatchObject({ scid: 'scid1', createdAt: 5 });
    expect(sealed.wrapKey.extractable).toBe(false);
    expect(sealed.wrapped.data).toHaveLength(48);
    await expect(crypto.subtle.exportKey('raw', sealed.wrapKey)).rejects.toThrow();
    expect(Array.from(sealed.wrapped.data)).not.toEqual(Array.from(secret()));
  });

  it('gives the secret back for one call and zeroes it after, also when the call throws', async () => {
    const kept = memoryMasterVault();
    await sealMaster(kept.vault, 'scid1', secret());
    let held: Uint8Array | undefined;
    expect(
      await withMaster(kept.vault, (s) => {
        held = s;
        return Array.from(s);
      }),
    ).toEqual(Array.from(secret()));
    expect(held!.every((b) => b === 0)).toBe(true);
    await expect(
      withMaster(kept.vault, (s) => {
        held = s;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(held!.every((b) => b === 0)).toBe(true);
  });

  it('never replaces a master key already sealed, also when two tabs create at once', async () => {
    const kept = memoryMasterVault();
    const results = await Promise.allSettled([
      sealMaster(kept.vault, 'first', secret()),
      sealMaster(kept.vault, 'second', secret()),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    // Whichever got the lock first is kept; the other is refused, not written over it.
    expect(kept.saved()?.scid).toBe(results[0].status === 'fulfilled' ? 'first' : 'second');
    expect(kept.state.writes).toBe(1);
    expect(kept.state.mostRunning).toBe(1);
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
