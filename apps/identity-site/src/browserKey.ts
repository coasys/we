import { ed25519Multikey, EncKey, proofValue } from '@coasys/identity-wasm';

import { withLock } from './locks';
import type { StoreClient } from './store';
import { ready } from './wasm';

/**
 * A linked browser that signs nothing for this long is unlinked here; every signature starts the time
 * again, so a browser in use stays linked. A signature is the only use this page sees: a host's session
 * lasts an hour and its renewal asks for one. If sessions ever renew without a signature, a browser can be
 * in use and look idle here, and this end must go or learn of that use.
 */
export const KEY_IDLE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * This browser's own device key: Ed25519 to sign, X25519 to receive. Only a page of this origin keeps one,
 * and only where the person linked the browser from the phone that holds the master key.
 *
 * The Ed25519 private half is a WebCrypto key with `extractable: false`: no script, this one included, can
 * read its bytes. The X25519 secret cannot be kept that way (WebKit stores such a key in IndexedDB and
 * throws when it reads it back), so it is AES-GCM ciphertext under a second non-extractable key and is in
 * WASM memory only for the length of one call (`withEnc`).
 */
export interface BrowserKey {
  sign: CryptoKeyPair;
  /** Wraps the X25519 secret. */
  wrapKey: CryptoKey;
  wrapped: { iv: Uint8Array; data: Uint8Array };
  signMultikey: string;
  encMultikey: string;
  /** Unix ms of the last signature, or of the link. */
  usedAt: number;
}

/** A browser key that an identity's key log lists. Only this is ever saved. */
export interface LinkedKey extends BrowserKey {
  scid: string;
  /** This key's id in the key log. */
  keyId: string;
}

export interface BrowserKeyTx {
  load(): Promise<LinkedKey | undefined>;
  save(key: LinkedKey): Promise<void>;
  clear(): Promise<void>;
}

export interface BrowserKeyVault {
  load(): Promise<LinkedKey | undefined>;
  /** Every write is inside this step, under one lock shared by every tab of the origin. */
  exclusive<T>(work: (tx: BrowserKeyTx) => Promise<T>): Promise<T>;
}

export const BROWSER_KEY_LOCK = 'coasys-browser-key';
const DB = 'coasys-browser-key';
const STORE = 'key';
const SLOT = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = act(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
    });
  } finally {
    db.close();
  }
}

const read = async () =>
  (await run<LinkedKey | undefined>('readonly', (s) => s.get(SLOT) as IDBRequest<LinkedKey | undefined>)) ?? undefined;

/** The vault in IndexedDB. CryptoKey objects are stored by structured clone, never exported. */
export const indexedDbBrowserKeyVault: BrowserKeyVault = {
  load: read,
  exclusive: (work) =>
    withLock(BROWSER_KEY_LOCK, () =>
      work({
        load: read,
        save: async (key) => void (await run('readwrite', (s) => s.put(key, SLOT))),
        clear: async () => void (await run('readwrite', (s) => s.delete(SLOT))),
      }),
    ),
};

/** True when this browser can make an Ed25519 key it cannot be asked to export. */
export async function keysSupported(): Promise<boolean> {
  try {
    await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
    return true;
  } catch {
    return false;
  }
}

/** Makes a new browser key. The public halves are extractable by design; the private halves are not. */
export async function makeKey(now = Date.now()): Promise<BrowserKey> {
  await ready();
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const enc = EncKey.generate();
  const secret = enc.secret();
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, secret as BufferSource));
    return {
      sign: pair,
      wrapKey,
      wrapped: { iv, data },
      signMultikey: ed25519Multikey(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
      encMultikey: enc.multikey(),
      usedAt: now,
    };
  } finally {
    secret.fill(0);
    enc.free();
  }
}

/** Runs `use` with the X25519 key, and frees it (WASM zeroes it) when `use` returns or throws. */
export async function withEnc<T>(key: BrowserKey, use: (enc: EncKey) => T): Promise<T> {
  await ready();
  const secret = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: key.wrapped.iv as BufferSource },
      key.wrapKey,
      key.wrapped.data as BufferSource,
    ),
  );
  const enc = EncKey.fromSecret(secret);
  secret.fill(0);
  try {
    return use(enc);
  } finally {
    enc.free();
  }
}

/** Signs the bytes an `*Bytes` export of the WASM returned, and gives the signature as the protocol's text. */
export async function sign(key: BrowserKey, bytes: Uint8Array): Promise<string> {
  await ready();
  return proofValue(
    new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key.sign.privateKey, bytes as BufferSource)),
  );
}

/** Whether this browser is linked: `idle` and `removed` say why a link it had is over. */
export type LinkStatus = { state: 'none' | 'idle' | 'removed' } | { state: 'linked'; key: LinkedKey };

/**
 * The browser's link as it is now. A key unused for `KEY_IDLE_MS` is erased. A key the identity's log has
 * revoked is erased too, because a revoke is for good. A log that does not name the key at all counts as
 * removed but erases nothing: a store that serves an old log must not destroy a key.
 */
export async function linkStatus(
  vault: BrowserKeyVault,
  store: Pick<StoreClient, 'log'>,
  now = Date.now(),
): Promise<LinkStatus> {
  const key = await vault.load();
  if (!key) return { state: 'none' };
  if (now - key.usedAt > KEY_IDLE_MS) {
    await forget(vault, key.signMultikey);
    return { state: 'idle' };
  }
  const chain = await store.log(key.scid);
  try {
    if (chain.deviceKeyId(key.signMultikey)) return { state: 'linked', key };
    const { keys } = chain.state() as { keys: Record<string, { sign: string }> };
    if (Object.values(keys).some((k) => k.sign === key.signMultikey)) await forget(vault, key.signMultikey);
    return { state: 'removed' };
  } finally {
    chain.free();
  }
}

/** Erases the key `signMultikey`; another tab's newer key stays. */
export const forget = (vault: BrowserKeyVault, signMultikey: string): Promise<void> =>
  vault.exclusive(async (tx) => {
    if ((await tx.load())?.signMultikey === signMultikey) await tx.clear();
  });

/** Notes that `key` signed at `now`, so the idle time starts again. */
export const touch = (vault: BrowserKeyVault, key: LinkedKey, now = Date.now()): Promise<void> =>
  vault.exclusive(async (tx) => {
    const saved = await tx.load();
    if (saved?.signMultikey === key.signMultikey) await tx.save({ ...saved, usedAt: Math.max(saved.usedAt, now) });
  });
