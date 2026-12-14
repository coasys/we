import { didKeyFromPublicKey } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { createAd4mSignerPort, type SignerClientLike } from './signerPort';

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A client that signs as the executor does: Ed25519 over the SHA-256 of the message, answered in hex. */
async function executorLike(): Promise<{ client: SignerClientLike; publicKey: CryptoKey; did: string }> {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const did = didKeyFromPublicKey(raw);
  const client: SignerClientLike = {
    agent: {
      async signMessage(message) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
        const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, digest));
        return { signature: hex(signature), publicKey: `${did}#${did.slice('did:key:'.length)}` };
      },
    },
  };
  return { client, publicKey: pair.publicKey, did };
}

describe('the agent signer', () => {
  it("signs with the agent's did:key, marked as a signature over the SHA-256 of the bytes", async () => {
    const { client, publicKey, did } = await executorLike();
    const bytes = new TextEncoder().encode('we-authorship:v1:abc123');
    const { key, signature, digest } = await createAd4mSignerPort(client).sign(bytes);
    expect(key).toBe(did);
    expect(digest).toBe('sha-256');
    const hashed = await crypto.subtle.digest('SHA-256', bytes);
    expect(await crypto.subtle.verify({ name: 'Ed25519' }, publicKey, new Uint8Array(signature), hashed)).toBe(true);
    // Over the bytes themselves it does not check: the mark is what makes it checkable.
    expect(await crypto.subtle.verify({ name: 'Ed25519' }, publicKey, new Uint8Array(signature), bytes)).toBe(false);
  });

  it('refuses bytes that are not UTF-8 text, and an answer that is not a signature', async () => {
    const { client } = await executorLike();
    await expect(createAd4mSignerPort(client).sign(new Uint8Array([0xff, 0xfe]))).rejects.toThrow();
    const broken: SignerClientLike = {
      agent: { signMessage: async () => ({ signature: 'zz', publicKey: 'did:key:z6Mk' }) },
    };
    await expect(createAd4mSignerPort(broken).sign(new TextEncoder().encode('x'))).rejects.toThrow(/did:key/);
  });
});
