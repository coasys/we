/**
 * Who made a piece of work, as something a host can check rather than a claim it has to take.
 *
 * A bundle's `author` is what the file says about itself. This is the part a host can verify: a hash
 * of the content, and a signature over that hash by a key, named as a `did:key`. Verifying is pure
 * cryptography (SHA-256 and Ed25519 through Web Crypto), so it works the same on every host and every
 * backend; only *signing* needs a key, which a backend lends through its optional `signer` port.
 *
 * ```
 * { v: 1, hash: '<sha-256 of the content, hex>', key: 'did:key:z6Mk…', signature: '<base64url>' }
 * ```
 *
 * The content is the work without its `authorship` field, written as canonical JSON (keys in order,
 * `undefined` left out), so the same content always hashes the same however it was saved. The
 * signature is over the UTF-8 bytes of `we-authorship:v1:<hash>`: a prefix of its own, so a
 * signature made for this can never be replayed as a signature over anything else the key signs.
 * A key that signs only digests (as some backends' agent keys do) marks it `digest: 'sha-256'`: the
 * signature is then over the SHA-256 of those same bytes.
 *
 * Three levels, which is what a host decides trust by:
 *
 * - **signed**: the signature checks against the key and the hash against the content. Grants agreed
 *   for the key follow it, on any host: an update signed by the same key is the same author's.
 * - **backend-attested**: unsigned, but made here, so the backend that stored it vouches for who
 *   wrote it. Trusted in this space only; the host passes `attested` when that is so.
 * - **unverified**: anything else, including a signature that does not check. Drawn at the base
 *   space tier and labelled, whatever the file claims.
 *
 * See `docs/spec/template/authorship.md`.
 */

import { didKeyFromPublicKey, publicKeyFromDidKey } from '@we/backend-shared';

export { didKeyFromPublicKey, publicKeyFromDidKey };

export type AuthorshipLevel = 'signed' | 'backend-attested' | 'unverified';

/** The verifiable part of a piece of work's authorship, carried as its `authorship` field. */
export interface Authorship {
  v: 1;
  /** SHA-256 of the canonical content, lowercase hex. */
  hash: string;
  /** The signing key, as a `did:key` (Ed25519). */
  key: string;
  /** Ed25519 over `we-authorship:v1:<hash>` (or its SHA-256, with `digest`), base64url without padding. */
  signature: string;
  /**
   * Absent: the signature is over the bytes themselves. `'sha-256'`: over their SHA-256, for a key
   * that signs only digests. Any other value is a scheme this build does not read.
   */
  digest?: AuthorshipDigest;
}

/** How the signed bytes reach the key: `'sha-256'` is the only digest a signature may be over. */
export type AuthorshipDigest = 'sha-256';

/** What checking a piece of work's authorship found. */
export interface AuthorshipCheck {
  level: AuthorshipLevel;
  /** The content's hash, whatever the level: what an install lock records. */
  hash: string;
  /** The key that signed it, when the level is `signed`. */
  key?: string;
  /** Why a signature it carries did not check, for the install screen. */
  problem?: string;
}

/**
 * A backend's signing key, lent to sign a piece of work: Ed25519, named as a `did:key`. A key that
 * signs the SHA-256 of what it is given, not the bytes, says so with `digest`.
 */
export interface Signer {
  sign(bytes: Uint8Array): Promise<{ key: string; signature: Uint8Array; digest?: AuthorshipDigest }>;
}

export const AUTHORSHIP_FIELD = 'authorship';
const PREFIX = 'we-authorship:v1:';

// ── Canonical content and its hash ──────────────────────────────────────────

/** A JSON value written with its keys in order and `undefined` left out: the same content always reads the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalJson(item))).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** The work without its `authorship`: what the hash is taken over. */
export function contentOf<T extends object>(work: T): Omit<T, 'authorship'> {
  const { [AUTHORSHIP_FIELD]: _authorship, ...content } = work as T & { authorship?: unknown };
  return content;
}

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** SHA-256 of the work's canonical content (its `authorship` left out), lowercase hex. */
export async function contentHash(work: unknown): Promise<string> {
  const content = work && typeof work === 'object' && !Array.isArray(work) ? contentOf(work) : work;
  const bytes = new TextEncoder().encode(canonicalJson(content));
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes)));
}

// ── base64url ───────────────────────────────────────────────────────────────

function toBase64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array | null {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

// ── Signing and checking ────────────────────────────────────────────────────

/** The bytes a signature is made over for a content hash. */
export function signedBytes(hash: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(PREFIX + hash);
}

/** The work with its `authorship` set: its content hashed and the hash signed by `signer`. */
export async function signWork<T extends object>(work: T, signer: Signer): Promise<T & { authorship: Authorship }> {
  const content = contentOf(work);
  const hash = await contentHash(content);
  const { key, signature, digest } = await signer.sign(signedBytes(hash));
  const authorship: Authorship = { v: 1, hash, key, signature: toBase64url(signature), ...(digest ? { digest } : {}) };
  return { ...(content as T), authorship };
}

/**
 * How far a piece of work's authorship can be trusted. `attested` is the host saying the work was
 * made here and its backend vouches for the author; it lifts unsigned work to `backend-attested`,
 * never a signature that fails, which stays `unverified` with its problem.
 */
export async function checkAuthorship(work: unknown, opts: { attested?: boolean } = {}): Promise<AuthorshipCheck> {
  const hash = await contentHash(work);
  const claimed = work && typeof work === 'object' ? (work as { authorship?: unknown })[AUTHORSHIP_FIELD] : undefined;
  if (claimed === undefined) return { level: opts.attested ? 'backend-attested' : 'unverified', hash };
  const fail = (problem: string): AuthorshipCheck => ({ level: 'unverified', hash, problem });
  if (!claimed || typeof claimed !== 'object') return fail('Its authorship is not an object.');
  const { v, hash: signedHash, key, signature, digest } = claimed as Partial<Authorship>;
  if (v !== 1) return fail(`Its authorship is in a format this build does not read (${String(v)}).`);
  if (digest !== undefined && digest !== 'sha-256')
    return fail(`It was signed in a way this build does not read (${String(digest)}).`);
  if (signedHash !== hash) return fail('It was changed after it was signed.');
  const publicKey = publicKeyFromDidKey(key ?? '');
  if (!publicKey) return fail('It names a signing key this build cannot read.');
  const sig = fromBase64url(signature ?? '');
  if (!sig || sig.length !== 64) return fail('Its signature is not one.');
  try {
    const subtle = globalThis.crypto.subtle;
    const imported = await subtle.importKey('raw', new Uint8Array(publicKey), { name: 'Ed25519' }, false, ['verify']);
    const message =
      digest === 'sha-256' ? new Uint8Array(await subtle.digest('SHA-256', signedBytes(hash))) : signedBytes(hash);
    const ok = await subtle.verify({ name: 'Ed25519' }, imported, new Uint8Array(sig), message);
    return ok ? { level: 'signed', hash, key } : fail('Its signature does not match its key.');
  } catch {
    return fail('This host cannot check an Ed25519 signature.');
  }
}

/**
 * A signer over an Ed25519 key pair from Web Crypto — what a backend with no key of its own can hold
 * for a session, and what tests sign with.
 */
export async function signerFromKeyPair(pair: CryptoKeyPair): Promise<Signer & { key: string }> {
  const raw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', pair.publicKey));
  const key = didKeyFromPublicKey(raw);
  return {
    key,
    async sign(bytes) {
      const signature = new Uint8Array(
        await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new Uint8Array(bytes)),
      );
      return { key, signature };
    },
  };
}

/** A fresh Ed25519 key pair's signer. */
export async function newSigner(): Promise<Signer & { key: string }> {
  const pair = await globalThis.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
  return signerFromKeyPair(pair);
}

/** A signer from a fixed 32-byte Ed25519 seed: deterministic, for vectors and tests. Never for a real key. */
export async function signerFromSeed(seed: Uint8Array): Promise<Signer & { key: string }> {
  if (seed.length !== 32) throw new Error('An Ed25519 seed is 32 bytes.');
  const pkcs8 = new Uint8Array([
    0x30,
    0x2e,
    0x02,
    0x01,
    0x00,
    0x30,
    0x05,
    0x06,
    0x03,
    0x2b,
    0x65,
    0x70,
    0x04,
    0x22,
    0x04,
    0x20,
    ...seed,
  ]);
  const subtle = globalThis.crypto.subtle;
  const privateKey = await subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, true, ['sign']);
  const jwk = await subtle.exportKey('jwk', privateKey);
  const publicKey = await subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: jwk.x }, { name: 'Ed25519' }, true, [
    'verify',
  ]);
  return signerFromKeyPair({ privateKey, publicKey });
}
