/**
 * The in-memory signer: one Ed25519 key for the bundle's life, named as a `did:key`, whose
 * signatures any host checks with Web Crypto and the key alone.
 */
import { publicKeyFromDidKey } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { createInMemorySigner } from '../src/lifecycle';

describe('the in-memory signer', () => {
  it('signs with one key, which checks its signatures', async () => {
    const signer = createInMemorySigner();
    const bytes = new TextEncoder().encode('we-authorship:v1:abc');
    const first = await signer.sign(bytes);
    const second = await signer.sign(new TextEncoder().encode('other'));
    expect(first.key).toBe(second.key);
    expect(first.key.startsWith('did:key:z6Mk')).toBe(true);
    const publicKey = publicKeyFromDidKey(first.key)!;
    const key = await crypto.subtle.importKey('raw', new Uint8Array(publicKey), { name: 'Ed25519' }, false, ['verify']);
    expect(await crypto.subtle.verify({ name: 'Ed25519' }, key, new Uint8Array(first.signature), bytes)).toBe(true);
    expect(
      await crypto.subtle.verify({ name: 'Ed25519' }, key, new Uint8Array(first.signature), new Uint8Array([1])),
    ).toBe(false);
  });

  it('is lent with the ports', async () => {
    const { createInMemoryBackendPorts } = await import('../src/lifecycle');
    const ports = createInMemoryBackendPorts({ selfId: () => 'did:test:me' });
    expect(ports.signer).toBeDefined();
  });
});
