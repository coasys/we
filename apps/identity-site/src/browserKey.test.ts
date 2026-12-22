import { ed25519Multikey } from '@coasys/identity-wasm';
import { describe, expect, it } from 'vitest';

import { linkStore, phoneWithIdentity } from '../tests/linkStore.ts';
import { heldNames } from '../tests/locks.ts';
import { memoryBrowserKeyVault } from '../tests/vault.ts';
import { forget, KEY_IDLE_MS, linkStatus, makeKey, sign, touch, withEnc } from './browserKey.ts';

describe('the browser key', () => {
  it('keeps the signing key non-extractable and the X25519 secret only as ciphertext', async () => {
    const key = await makeKey(1000);
    expect(key.sign.privateKey.extractable).toBe(false);
    expect(key.wrapKey.extractable).toBe(false);
    // 32 bytes of secret and the 16-byte GCM tag.
    expect(key.wrapped.data).toHaveLength(48);
    await expect(crypto.subtle.exportKey('pkcs8', key.sign.privateKey)).rejects.toThrow();
    await expect(crypto.subtle.exportKey('raw', key.wrapKey)).rejects.toThrow();
  });

  it('names its public halves as multikeys', async () => {
    const key = await makeKey(1000);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key.sign.publicKey));
    expect(key.signMultikey).toBe(ed25519Multikey(raw));
    expect(await withEnc(key, (enc) => enc.multikey())).toBe(key.encMultikey);
    expect(key.usedAt).toBe(1000);
  });

  it('frees the X25519 key when the call throws', async () => {
    const key = await makeKey();
    let held: { multikey(): string } | undefined;
    await expect(
      withEnc(key, (enc) => {
        held = enc;
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(() => held!.multikey()).toThrow();
  });

  it('signs with the key it made', async () => {
    const key = await makeKey();
    const bytes = new TextEncoder().encode('statement');
    expect(await sign(key, bytes)).toMatch(/^z/);
    expect(await sign(key, bytes)).toBe(await sign(key, bytes));
  });
});

describe('how long a link lasts', () => {
  const linked = async (usedAt = 0) => {
    const net = linkStore();
    const { scid } = await phoneWithIdentity(net);
    return { net, key: { ...(await makeKey(usedAt)), scid, keyId: 'd0' } };
  };

  it('erases a key after 30 days with no use, and each use starts the 30 days again', async () => {
    const { net, key } = await linked();
    const kept = memoryBrowserKeyVault(key);
    await touch(kept.vault, key, KEY_IDLE_MS);
    expect(kept.saved()!.usedAt).toBe(KEY_IDLE_MS);
    expect((await linkStatus(kept.vault, net.store, 2 * KEY_IDLE_MS)).state).not.toBe('idle');
    expect(kept.saved()).toBeDefined();
    expect((await linkStatus(kept.vault, net.store, 2 * KEY_IDLE_MS + 1)).state).toBe('idle');
    expect(kept.saved()).toBeUndefined();
    expect((await linkStatus(kept.vault, net.store)).state).toBe('none');
  });

  it('does not sign with a key the log does not name, and does not erase it for that', async () => {
    const { net, key } = await linked(Date.now());
    const kept = memoryBrowserKeyVault(key);
    expect((await linkStatus(kept.vault, net.store)).state).toBe('removed');
    expect(kept.saved()).toBeDefined();
  });

  it('forgets and touches only its own key, not one another tab linked since', async () => {
    const { key } = await linked();
    const newer = { ...(await makeKey(5)), scid: key.scid, keyId: 'd1' };
    const kept = memoryBrowserKeyVault(newer);
    await forget(kept.vault, key.signMultikey);
    await touch(kept.vault, key, 99);
    expect(kept.saved()).toBe(newer);
    expect(heldNames.size).toBe(0);
  });
});
