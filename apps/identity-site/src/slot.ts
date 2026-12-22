import { withLock } from './locks';

export interface SlotTx<T> {
  load(): Promise<T | undefined>;
  save(value: T): Promise<void>;
  clear(): Promise<void>;
}

/** One value of this origin, shared by its tabs. */
export interface Slot<T> {
  load(): Promise<T | undefined>;
  /** Every write is inside this step, under one lock shared by every tab of the origin. */
  exclusive<R>(work: (tx: SlotTx<T>) => Promise<R>): Promise<R>;
}

const STORE = 'slot';
const KEY = 'current';

function open(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
  });
}

/** A slot in an IndexedDB database of its own; its lock has the same name. */
export function indexedDbSlot<T>(name: string): Slot<T> {
  async function run<R>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<R>): Promise<R> {
    const db = await open(name);
    try {
      return await new Promise<R>((resolve, reject) => {
        // A write counts when its transaction is through, not when the request is.
        const transaction = db.transaction(STORE, mode);
        const request = act(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = transaction.onabort = () =>
          reject(transaction.error ?? new Error('IndexedDB request failed'));
      });
    } finally {
      db.close();
    }
  }
  const load = async () => (await run('readonly', (s) => s.get(KEY) as IDBRequest<T | undefined>)) ?? undefined;
  return {
    load,
    exclusive: (work) =>
      withLock(name, () =>
        work({
          load,
          save: async (value) => void (await run('readwrite', (s) => s.put(value, KEY))),
          clear: async () => void (await run('readwrite', (s) => s.delete(KEY))),
        }),
      ),
  };
}
