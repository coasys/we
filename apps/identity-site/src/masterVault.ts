import { withLock } from './locks';

/**
 * The master key of an identity on this site: the current derived master key `{ index, secret }`
 * (a 32-byte Ed25519 secret), never the 16-byte entropy of the 12 words. It signs key-log events and
 * web sign-ins. Besides the desktop and phone apps, this is the only place a master key may live, so
 * it is sealed here: AES-GCM ciphertext in IndexedDB under a non-extractable key. A script of this
 * origin can ask for a decryption but cannot read the key, and the plain secret lives in memory only
 * for the length of one call (`withMaster`), then is zeroed.
 *
 * The secret's bytes and their meaning come from `@coasys/identity-wasm`; this module only seals them.
 */
export interface SealedMaster {
  /** The identity this master key belongs to. */
  scid: string;
  /** Which master key of the identity this is (m0, m1, ...). Not secret. */
  index: number;
  /** Wraps the secret. Not extractable. */
  wrapKey: CryptoKey;
  wrapped: { iv: Uint8Array; data: Uint8Array };
  /** Unix ms. */
  createdAt: number;
}

export interface MasterTx {
  load(): Promise<SealedMaster | undefined>;
  save(sealed: SealedMaster): Promise<void>;
  clear(): Promise<void>;
}

export interface MasterVault {
  load(): Promise<SealedMaster | undefined>;
  /** Every write is inside this step, under one lock shared by every tab of the origin. */
  exclusive<T>(work: (tx: MasterTx) => Promise<T>): Promise<T>;
}

export const MASTER_LOCK = 'coasys-master-key';
const DB = 'coasys-master-key';
const STORE = 'master';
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
  (await run<SealedMaster | undefined>('readonly', (s) => s.get(SLOT) as IDBRequest<SealedMaster | undefined>)) ??
  undefined;

export const indexedDbMasterVault: MasterVault = {
  load: read,
  exclusive: (work) =>
    withLock(MASTER_LOCK, () =>
      work({
        load: read,
        save: async (sealed) => void (await run('readwrite', (s) => s.put(sealed, SLOT))),
        clear: async () => void (await run('readwrite', (s) => s.delete(SLOT))),
      }),
    ),
};

/** A derived master key, as `@coasys/identity-wasm` makes and takes it. */
export interface MasterKey {
  index: number;
  /** 32 bytes. */
  secret: Uint8Array;
}

/**
 * Seals `master` for the identity `scid` and zeroes `master.secret`. It never replaces a master key
 * that is already here unless `replace` is set: a second creation in another tab must not destroy
 * the first. A restore or a rotation sets it, because the person gave the 12 words.
 */
export async function sealMaster(
  vault: MasterVault,
  scid: string,
  master: MasterKey,
  { replace = false, now = Date.now() }: { replace?: boolean; now?: number } = {},
): Promise<void> {
  try {
    const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, master.secret as BufferSource),
    );
    await vault.exclusive(async (tx) => {
      if (!replace && (await tx.load())) throw new Error('a master key is already sealed in this browser');
      await tx.save({ scid, index: master.index, wrapKey, wrapped: { iv, data }, createdAt: now });
    });
  } finally {
    master.secret.fill(0);
  }
}

/** Runs `use` with the master key and zeroes its secret after, whether `use` returns or throws. */
export async function withMaster<T>(vault: MasterVault, use: (master: MasterKey) => Promise<T> | T): Promise<T> {
  const sealed = await vault.load();
  if (!sealed) throw new Error('no master key is sealed in this browser');
  const secret = new Uint8Array(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: sealed.wrapped.iv as BufferSource },
      sealed.wrapKey,
      sealed.wrapped.data as BufferSource,
    ),
  );
  try {
    return await use({ index: sealed.index, secret });
  } finally {
    secret.fill(0);
  }
}
