/**
 * What has been captured on this device and not yet confirmed by the backend.
 *
 * Every recording, photo and file is written here before anything else happens, and leaves only once
 * the backend has its bytes and the record the template asked for. So a dropped connection, a closed
 * tab or a flat battery loses nothing: on the next start the outbox is read back and sending carries
 * on where it stopped.
 *
 * A recording is written as it goes, every few seconds, under `recording`. One still `recording` when
 * the outbox is opened was interrupted — the tab closed mid-sentence — and becomes a `draft`: kept,
 * shown, and sent only when somebody says so, since half a sentence may not be something they meant to
 * send.
 *
 * The lifecycle, and the one rule for each step:
 *
 *  - `recording` → `queued` when it is sent, or `draft` when it was interrupted.
 *  - `draft` → `queued` when somebody sends it after all, or gone when they discard it.
 *  - `queued` → `uploading` → `landed`. The address the backend gave is written to the item *before*
 *    the record is made, so a reload between the two makes the record without uploading again.
 *  - Anything that fails becomes `failed` with a sentence, and is tried again when the device comes
 *    back online or somebody asks.
 *  - `landed` items leave the device's storage; they stay in the list for the session, so whatever
 *    showed "sending" can show "sent".
 *
 * Storage is behind {@link OutboxStorage} so tests need no browser. In a browser it is IndexedDB
 * ({@link indexedDbStorage}), which keeps `Blob`s natively. A file too large for what the browser
 * lets a page store is kept in memory instead and sent from there — it survives nothing, but neither
 * would a copy that never fitted, and the original is still wherever it was chosen from.
 */

/** What was captured. `voice` is recorded here; `audio` is a recording brought in from files. */
export type CaptureKind = 'voice' | 'video' | 'photo' | 'audio' | 'file';

export type OutboxStatus = 'recording' | 'draft' | 'queued' | 'uploading' | 'landed' | 'failed';

/**
 * What to make once an item lands. Written by the template when it starts a recording or attaches a
 * file, and kept with the item, so a reload still makes the record the template meant.
 */
export interface CaptureSubmit {
  /**
   * The record to make, by entity. Default by kind: `AudioBlock` for voice and audio, `ImageBlock`
   * for a photo, `FileBlock` for a film or any other file.
   */
  entity?: string;
  /** Fields to write beside the file. Win over the defaults (a title, a name, a duration). */
  fields?: Record<string, unknown>;
  /** The field the file's address is written to. Default by entity: `audioUrl`, `src` or `url`. */
  fileField?: string;
  /** Make it under this record, joining this relation — `{ id: thread.id, relation: 'children' }`. */
  parent?: { id: string; relation: string; entity?: string };
  /** File it at the space's top level, when there is no parent. */
  topLevel?: boolean;
  /**
   * Write the address into a field of a record that already exists, rather than making one — a
   * profile's picture, an entry's recording. Wins over `entity`.
   */
  update?: { entity: string; id: string; field: string };
  /** Upload only: keep the address on the item and make nothing. For a template that writes its own record. */
  none?: boolean;
}

export interface OutboxItem {
  id: string;
  kind: CaptureKind;
  mime: string;
  name: string;
  /** Bytes, once known. */
  size: number;
  createdAt: number;
  status: OutboxStatus;
  /** 0–1: read from the device, sent, recorded. Coarse — the file store answers once, at the end. */
  progress: number;
  /** A recording's length. */
  durationMs?: number;
  /** When it was taken: a photo's EXIF, or when recording started. ISO. */
  takenAt?: string;
  /** Where it was taken, from a photo's EXIF. */
  place?: { lat: number; lng: number };
  /** The space it was captured in, so it lands there even if somebody has moved on. */
  dataset?: string;
  submit?: CaptureSubmit;
  /** Where the backend keeps the bytes, once it has them. */
  address?: string;
  /** The record made for it, once made. */
  recordId?: string;
  /** Why it failed, in a sentence. */
  error?: string;
  /** Whether a photo was redrawn without its metadata. */
  cleaned?: boolean;
  /** Kept only in memory: too large for the device's storage. */
  memoryOnly?: boolean;
}

/** Where the outbox keeps items and their bytes. */
export interface OutboxStorage {
  items: () => Promise<OutboxItem[]>;
  put: (item: OutboxItem) => Promise<void>;
  putBytes: (id: string, chunks: Blob[]) => Promise<void>;
  bytes: (id: string) => Promise<Blob[] | undefined>;
  remove: (id: string) => Promise<void>;
}

/** An outbox that keeps nothing past the page: for tests, and a browser with no IndexedDB. */
export function memoryStorage(): OutboxStorage {
  const items = new Map<string, OutboxItem>();
  const bytes = new Map<string, Blob[]>();
  return {
    items: () => Promise.resolve([...items.values()].map((i) => ({ ...i }))),
    put: (item) => Promise.resolve(void items.set(item.id, { ...item })),
    putBytes: (id, chunks) => Promise.resolve(void bytes.set(id, [...chunks])),
    bytes: (id) => Promise.resolve(bytes.get(id)),
    remove: (id) => {
      items.delete(id);
      bytes.delete(id);
      return Promise.resolve();
    },
  };
}

const DB = 'we-capture';
const ITEMS = 'items';
const BYTES = 'bytes';

/** The browser's IndexedDB, or null where there is none. */
export function indexedDbStorage(name = DB): OutboxStorage | null {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!idb) return null;
  let opened: Promise<IDBDatabase> | null = null;
  const db = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = idb.open(name, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(ITEMS, { keyPath: 'id' });
        req.result.createObjectStore(BYTES);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB would not open'));
    }));
  const run = async <T>(
    stores: string[],
    mode: IDBTransactionMode,
    fn: (tx: IDBTransaction) => IDBRequest<T> | void,
  ) => {
    const tx = (await db()).transaction(stores, mode);
    const req = fn(tx);
    return new Promise<T>((resolve, reject) => {
      tx.oncomplete = () => resolve((req ? req.result : undefined) as T);
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
    });
  };
  return {
    items: () =>
      run<OutboxItem[]>([ITEMS], 'readonly', (tx) => tx.objectStore(ITEMS).getAll() as IDBRequest<OutboxItem[]>),
    put: (item) => run([ITEMS], 'readwrite', (tx) => void tx.objectStore(ITEMS).put(item)),
    putBytes: (id, chunks) => run([BYTES], 'readwrite', (tx) => void tx.objectStore(BYTES).put(chunks, id)),
    bytes: (id) =>
      run<Blob[] | undefined>(
        [BYTES],
        'readonly',
        (tx) => tx.objectStore(BYTES).get(id) as IDBRequest<Blob[] | undefined>,
      ),
    remove: (id) =>
      run([ITEMS, BYTES], 'readwrite', (tx) => {
        tx.objectStore(ITEMS).delete(id);
        tx.objectStore(BYTES).delete(id);
      }),
  };
}

/** How an item is sent: the bytes to an address, then the record. Both from the store's kernels. */
export interface OutboxSender {
  upload: (item: OutboxItem, blob: Blob) => Promise<string>;
  land: (item: OutboxItem) => Promise<string | null>;
}

export interface Outbox {
  /** Read what is on the device; anything interrupted mid-recording becomes a draft. */
  open: () => Promise<OutboxItem[]>;
  list: () => OutboxItem[];
  get: (id: string) => OutboxItem | undefined;
  /** Add an item with its bytes. `queued` items start sending at once. */
  add: (item: OutboxItem, chunks: Blob[]) => Promise<void>;
  /** Keep a recording's bytes so far — called every few seconds while it records. */
  keep: (id: string, chunks: Blob[], patch?: Partial<OutboxItem>) => Promise<void>;
  update: (id: string, patch: Partial<OutboxItem>) => Promise<void>;
  /** Send every queued and failed item. Safe to call at any time; an item is never sent twice at once. */
  flush: () => Promise<void>;
  /** Send this one: a draft or a failure, by somebody's say. */
  send: (id: string) => Promise<void>;
  discard: (id: string) => Promise<void>;
}

export interface OutboxOptions {
  storage: OutboxStorage;
  sender: OutboxSender;
  /** Told after every change, with the whole list. */
  onChange: (items: OutboxItem[]) => void;
  /** Whether sending can be tried now — the device is online and the backend ready. Default: always. */
  canSend?: () => boolean;
}

export function createOutbox(options: OutboxOptions): Outbox {
  const { storage, sender, onChange } = options;
  const items = new Map<string, OutboxItem>();
  /** Bytes of items kept only in memory. */
  const held = new Map<string, Blob[]>();
  /** What is being sent now, by item: a second ask for the same item waits on the first. */
  const sending = new Map<string, Promise<void>>();

  const changed = () => onChange([...items.values()].sort((a, b) => a.createdAt - b.createdAt));

  const persist = async (item: OutboxItem) => {
    if (item.memoryOnly || item.status === 'landed') return;
    await storage.put(item).catch(() => undefined);
  };

  const update = async (id: string, patch: Partial<OutboxItem>) => {
    const item = items.get(id);
    if (!item) return;
    Object.assign(item, patch);
    changed();
    await persist(item);
  };

  const bytesOf = async (id: string) => held.get(id) ?? (await storage.bytes(id));

  const sendOne = (id: string): Promise<void> => {
    const already = sending.get(id);
    if (already) return already;
    const item = items.get(id);
    if (!item || (item.status !== 'queued' && item.status !== 'failed')) return Promise.resolve();
    const run = attempt(id, item).finally(() => sending.delete(id));
    sending.set(id, run);
    return run;
  };

  const attempt = async (id: string, item: OutboxItem) => {
    try {
      await update(id, { status: 'uploading', progress: 0.1, error: undefined });
      if (!item.address) {
        const chunks = await bytesOf(id);
        if (!chunks?.length) throw new Error('Its recording is no longer on this device.');
        const blob = new Blob(chunks, { type: item.mime });
        await update(id, { progress: 0.4, size: blob.size });
        const address = await sender.upload(item, blob);
        // Kept before the record is made: a reload from here on makes the record without uploading again.
        await update(id, { address, progress: 0.8 });
      }
      if (!item.recordId) {
        const recordId = await sender.land(item);
        if (recordId) item.recordId = recordId;
      }
      await update(id, { status: 'landed', progress: 1 });
      held.delete(id);
      await storage.remove(id).catch(() => undefined);
    } catch (e) {
      await update(id, { status: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  };

  const flush = async () => {
    if (options.canSend && !options.canSend()) return;
    const waiting = [...items.values()].filter((i) => i.status === 'queued' || i.status === 'failed');
    for (const item of waiting) await sendOne(item.id);
    // And whatever another call already started, so a caller awaiting flush sees it finish.
    await Promise.all([...sending.values()]);
  };

  return {
    open: async () => {
      const stored = await storage.items().catch(() => [] as OutboxItem[]);
      for (const item of stored) {
        if (items.has(item.id)) continue;
        // Interrupted: the page went away while it recorded, or while it sent.
        if (item.status === 'recording') item.status = 'draft';
        if (item.status === 'uploading') item.status = 'queued';
        items.set(item.id, item);
        await persist(item);
      }
      changed();
      return [...items.values()];
    },
    list: () => [...items.values()].sort((a, b) => a.createdAt - b.createdAt),
    get: (id) => items.get(id),
    add: async (item, chunks) => {
      items.set(item.id, item);
      changed();
      try {
        await storage.putBytes(item.id, chunks);
        await storage.put(item);
      } catch {
        // Too large for the device's storage, or no storage at all: sent from memory instead.
        item.memoryOnly = true;
        held.set(item.id, chunks);
        await storage.remove(item.id).catch(() => undefined);
        changed();
      }
      if (item.status === 'queued') void flush();
    },
    keep: async (id, chunks, patch) => {
      const item = items.get(id);
      if (!item) return;
      if (patch) Object.assign(item, patch);
      if (item.memoryOnly) held.set(id, chunks);
      else await storage.putBytes(id, chunks).catch(() => undefined);
      await persist(item);
    },
    update,
    flush,
    send: async (id) => {
      const item = items.get(id);
      if (!item) return;
      if (item.status === 'draft') await update(id, { status: 'queued' });
      await sendOne(id);
    },
    discard: async (id) => {
      items.delete(id);
      held.delete(id);
      changed();
      await storage.remove(id).catch(() => undefined);
    },
  };
}
