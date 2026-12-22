import { ed25519Multikey } from '@coasys/identity-wasm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { linkStore, phoneWithIdentity } from '../tests/linkStore.ts';
import { heldNames } from '../tests/locks.ts';
import { memoryBrowserKeyVault } from '../tests/vault.ts';
import { forget, linkStatus, makeKey, sign, withEnc } from './browserKey.ts';

describe('the browser key', () => {
  it('keeps the signing key non-extractable and the X25519 secret only as ciphertext', async () => {
    const key = await makeKey();
    expect(key.sign.privateKey.extractable).toBe(false);
    expect(key.wrapKey.extractable).toBe(false);
    // 32 bytes of secret and the 16-byte GCM tag.
    expect(key.wrapped.data).toHaveLength(48);
    await expect(crypto.subtle.exportKey('pkcs8', key.sign.privateKey)).rejects.toThrow();
    await expect(crypto.subtle.exportKey('raw', key.wrapKey)).rejects.toThrow();
  });

  it('names its public halves as multikeys', async () => {
    const key = await makeKey();
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key.sign.publicKey));
    expect(key.signMultikey).toBe(ed25519Multikey(raw));
    expect(await withEnc(key, (enc) => enc.multikey())).toBe(key.encMultikey);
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
  const linked = async () => {
    const net = linkStore();
    const { scid } = await phoneWithIdentity(net);
    return { net, key: { ...(await makeKey()), scid, keyId: 'd0' } };
  };

  afterEach(() => vi.useRealTimers());

  it('has no end date: a key nobody used for ten years is still linked', async () => {
    const net = linkStore();
    const { scid, record } = await phoneWithIdentity(net);
    await record.sync();
    const chain = await net.store.log(scid);
    const [entry] = Object.values((chain.state() as { keys: Record<string, { id: string; sign: string }> }).keys);
    chain.free();
    const kept = memoryBrowserKeyVault({ ...(await makeKey()), signMultikey: entry.sign, scid, keyId: entry.id });
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 365 * 24 * 60 * 60 * 1000 });
    expect((await linkStatus(kept.vault, net.store)).state).toBe('linked');
    expect(kept.saved()).toBeDefined();
  });

  it('does not sign with a key the log does not name, and does not erase it for that', async () => {
    const { net, key } = await linked();
    const kept = memoryBrowserKeyVault(key);
    expect((await linkStatus(kept.vault, net.store)).state).toBe('removed');
    expect(kept.saved()).toBeDefined();
  });

  it('forgets only its own key, not one another tab linked since', async () => {
    const { key } = await linked();
    const newer = { ...(await makeKey()), scid: key.scid, keyId: 'd1' };
    const kept = memoryBrowserKeyVault(newer);
    await forget(kept.vault, key.signMultikey);
    expect(kept.saved()).toBe(newer);
    expect(heldNames.size).toBe(0);
  });
});
