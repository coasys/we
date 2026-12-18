import { describe, expect, it } from 'vitest';

import {
  canonicalJson,
  checkAuthorship,
  contentHash,
  didKeyFromPublicKey,
  newSigner,
  publicKeyFromDidKey,
  type Signer,
  signerFromSeed,
  signWork,
} from './authorship';

const SEED = new Uint8Array(32).map((_, i) => i + 1);
const WORK = { format: 'we-bundle', id: 'field-guide', version: '1.0.0', templates: [{ id: 'home', meta: {} }] };

describe('authorship', () => {
  it('hashes content the same however its keys were ordered, without its authorship', async () => {
    const reordered = {
      templates: [{ meta: {}, id: 'home' }],
      version: '1.0.0',
      id: 'field-guide',
      format: 'we-bundle',
    };
    expect(await contentHash(reordered)).toBe(await contentHash(WORK));
    expect(await contentHash({ ...WORK, authorship: { anything: true } })).toBe(await contentHash(WORK));
    expect(canonicalJson({ b: 1, a: undefined, c: [undefined] })).toBe('{"b":1,"c":[null]}');
  });

  it('round-trips an Ed25519 key through did:key, and refuses another kind', async () => {
    const key = new Uint8Array(32).fill(7);
    const did = didKeyFromPublicKey(key);
    expect(did.startsWith('did:key:z6Mk')).toBe(true);
    expect(publicKeyFromDidKey(did)).toEqual(key);
    expect(publicKeyFromDidKey('did:key:zQ3s')).toBeNull();
    expect(publicKeyFromDidKey('did:web:example.org')).toBeNull();
  });

  it('reads a known did:key', () => {
    // From the did:key spec's Ed25519 test vectors.
    const did = 'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp';
    const key = publicKeyFromDidKey(did);
    expect(key).not.toBeNull();
    expect(didKeyFromPublicKey(key!)).toBe(did);
  });

  it('checks a signed work as signed, by its key', async () => {
    const signer = await signerFromSeed(SEED);
    const signed = await signWork(WORK, signer);
    expect(signed.authorship.key).toBe(signer.key);
    const check = await checkAuthorship(signed);
    expect(check).toEqual({ level: 'signed', hash: signed.authorship.hash, key: signer.key });
  });

  it('checks a signature over the digest, marked sha-256, as signed; unmarked or unknown, as unverified', async () => {
    const seeded = await signerFromSeed(SEED);
    // A key that signs only the SHA-256 of what it is given, as some backends' agent keys do.
    const digestSigner: Signer = {
      async sign(bytes) {
        const hashed = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
        return { ...(await seeded.sign(hashed)), digest: 'sha-256' };
      },
    };
    const signed = await signWork(WORK, digestSigner);
    expect(signed.authorship.digest).toBe('sha-256');
    expect(await checkAuthorship(signed)).toEqual({ level: 'signed', hash: signed.authorship.hash, key: seeded.key });

    const { digest: _digest, ...unmarked } = signed.authorship;
    expect(await checkAuthorship({ ...WORK, authorship: unmarked })).toMatchObject({ level: 'unverified' });
    expect(await checkAuthorship({ ...signed, authorship: { ...signed.authorship, digest: 'sha-512' } })).toMatchObject(
      { level: 'unverified', problem: expect.stringContaining('sha-512') },
    );
    // A plain signer's work carries no digest at all.
    expect('digest' in (await signWork(WORK, seeded)).authorship).toBe(false);
  });

  it('signs deterministically from a seed', async () => {
    const a = await signWork(WORK, await signerFromSeed(SEED));
    const b = await signWork(WORK, await signerFromSeed(SEED));
    expect(a.authorship).toEqual(b.authorship);
  });

  it('reads a work changed after signing as unverified, and says why', async () => {
    const signed = await signWork(WORK, await newSigner());
    const changed = { ...signed, version: '1.0.1' };
    expect(await checkAuthorship(changed)).toMatchObject({
      level: 'unverified',
      problem: expect.stringContaining('changed'),
    });
  });

  it('reads a signature by another key as unverified', async () => {
    const signed = await signWork(WORK, await newSigner());
    const other = await newSigner();
    const forged = { ...signed, authorship: { ...signed.authorship, key: other.key } };
    expect(await checkAuthorship(forged)).toMatchObject({
      level: 'unverified',
      problem: expect.stringContaining('match'),
    });
  });

  it('reads unsigned work as unverified, or backend-attested where the host vouches for it', async () => {
    expect((await checkAuthorship(WORK)).level).toBe('unverified');
    expect((await checkAuthorship(WORK, { attested: true })).level).toBe('backend-attested');
    // A host's word never lifts a signature that fails.
    const signed = await signWork(WORK, await newSigner());
    const broken = { ...signed, authorship: { ...signed.authorship, signature: 'AAAA' } };
    expect((await checkAuthorship(broken, { attested: true })).level).toBe('unverified');
  });

  it('refuses an authorship in a format it does not read', async () => {
    const signed = await signWork(WORK, await newSigner());
    const future = { ...signed, authorship: { ...signed.authorship, v: 2 } };
    expect(await checkAuthorship(future)).toMatchObject({
      level: 'unverified',
      problem: expect.stringContaining('format'),
    });
  });
});
