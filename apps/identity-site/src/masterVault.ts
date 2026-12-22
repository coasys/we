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

/** A new master key whose change is on its way: sealed before anything is published, beside the old one. */
export interface SealedNext extends SealedMaster {
  /** The core's `Pending`: the events of the change. No secret. */
  pending: unknown;
}

export interface MasterTx {
  load(): Promise<SealedMaster | undefined>;
  /** Takes the place of the key that is here, and of a change on its way. */
  save(sealed: SealedMaster): Promise<void>;
  saveNext(next: SealedNext): Promise<void>;
  /**
   * The new key `settled` replaces the old one, in one step of the database. False, and nothing changes, when another
   * tab has put another one in its place since it was read.
   */
  keepNext(settled: SealedNext): Promise<boolean>;
  /** Forgets the change `refused`, unless another one has taken its place. */
  dropNext(refused: SealedNext): Promise<void>;
  clear(): Promise<void>;
}

export interface MasterVault {
  load(): Promise<SealedMaster | undefined>;
  /** The new key of a change that is not finished. */
  next(): Promise<SealedNext | undefined>;
  /** Every write is inside this step, under one lock shared by every tab of the origin. */
  exclusive<T>(work: (tx: MasterTx) => Promise<T>): Promise<T>;
}

export const MASTER_LOCK = 'coasys-master-key';
const DB = 'coasys-master-key';
const STORE = 'master';
const SLOT = 'current';
const NEXT = 'next';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

/** Whether two reads are of the same sealed key: each seal has a random `iv` of its own. */
export const sameSeal = (a: SealedMaster, b: SealedMaster): boolean =>
  a.scid === b.scid && a.index === b.index && a.wrapped.iv.join() === b.wrapped.iv.join();

/** One transaction: all of `act` lands, or nothing. */
async function run<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = act(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request?.result as T);
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB request failed'));
    });
  } finally {
    db.close();
  }
}

const read = <T>(slot: string) =>
  run<T | undefined>('readonly', (s) => s.get(slot) as IDBRequest<T | undefined>).then((found) => found ?? undefined);
const load = () => read<SealedMaster>(SLOT);
const next = () => read<SealedNext>(NEXT);

export const indexedDbMasterVault: MasterVault = {
  load,
  next,
  exclusive: (work) =>
    withLock(MASTER_LOCK, () =>
      work({
        load,
        save: (sealed) =>
          run<void>('readwrite', (s) => {
            s.put(sealed, SLOT);
            s.delete(NEXT);
          }),
        saveNext: (sealed) => run<void>('readwrite', (s) => void s.put(sealed, NEXT)),
        keepNext: async (settled) => {
          let kept = false;
          await run<void>('readwrite', (s) => {
            const found = s.get(NEXT) as IDBRequest<SealedNext | undefined>;
            found.onsuccess = () => {
              if (!found.result || !sameSeal(found.result, settled)) return;
              kept = true;
              const { pending: _done, ...sealed } = found.result;
              s.put(sealed, SLOT);
              s.delete(NEXT);
            };
          });
          return kept;
        },
        dropNext: (refused) =>
          run<void>('readwrite', (s) => {
            const found = s.get(NEXT) as IDBRequest<SealedNext | undefined>;
            found.onsuccess = () => {
              if (found.result && sameSeal(found.result, refused)) s.delete(NEXT);
            };
          }),
        clear: () =>
          run<void>('readwrite', (s) => {
            s.delete(SLOT);
            s.delete(NEXT);
          }),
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
  const sealed = await seal(scid, master, now);
  await vault.exclusive(async (tx) => {
    if (!replace && ((await tx.load()) || (await vault.next())))
      throw new Error('a master key is already sealed in this browser');
    await tx.save(sealed);
  });
}

/**
 * Seals the new master key of a change with the words, beside the one that is here, and zeroes
 * `master.secret`. This runs before anything of the change is published: a page that closes after that
 * still has the key the log then names.
 */
export async function sealNext(vault: MasterVault, scid: string, master: MasterKey, pending: unknown): Promise<void> {
  const sealed = await seal(scid, master, Date.now());
  await vault.exclusive((tx) => tx.saveNext({ ...sealed, pending }));
}

/** Encrypts `master.secret` under a new key, and zeroes it. */
async function seal(scid: string, master: MasterKey, createdAt: number): Promise<SealedMaster> {
  try {
    const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, master.secret as BufferSource),
    );
    return { scid, index: master.index, wrapKey, wrapped: { iv, data }, createdAt };
  } finally {
    master.secret.fill(0);
  }
}

/** Runs `use` with the master key and zeroes its secret after, whether `use` returns or throws. */
export async function withMaster<T>(vault: MasterVault, use: (master: MasterKey) => Promise<T> | T): Promise<T> {
  const sealed = await vault.load();
  if (!sealed) throw new Error('no master key is sealed in this browser');
  return unsealed(sealed, use);
}

/** `withMaster` for a key that was read already. */
export async function unsealed<T>(sealed: SealedMaster, use: (master: MasterKey) => Promise<T> | T): Promise<T> {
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
