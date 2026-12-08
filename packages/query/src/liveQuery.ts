/**
 * The live query: one handle that opens on a result and follows it.
 *
 * The shape is the one AD4M's `LiveQuery` has, written here without importing it, so the renderer and
 * every backend agree on it and the contract stays free of `@coasys/*`. A backend that has its own
 * live query passes it through; one that has not (the in-memory backend, a fan-out over several
 * entities) builds one with {@link createLiveQuery} or {@link combineLiveQueries}, which behave the
 * same way.
 */

/** A page of rows. `totalCount` is set only when the query asked for a count. */
export interface Page<T> {
  results: T[];
  totalCount?: number;
  /** Set when the result holds records this page does not and no `totalCount` says how many. */
  hasMore?: boolean;
  /** Why the rows are held back: `results` is empty for this reason, not because nothing matches. */
  unavailable?: Error;
}

/** What a live query holds at one moment. */
export interface Snapshot<T> {
  /**
   * `loading` until the first result, `ready` after it, `error` when the first open failed. An error
   * is final for a handle a backend opened itself; a view a backend's pool hands out, a handle
   * mapped over one (`mapLiveQuery`) or made of several (`combineLiveQueries`) and one made to
   * recover may go from `error` to `ready`, when the question is opened or read again and answers.
   */
  status: 'loading' | 'ready' | 'error';
  /** The latest result; set while `status` is `ready`. */
  data?: T;
  /** Why the first open failed; set while `status` is `error`. */
  error?: Error;
  /** `true` only for the value the handle opened on. */
  initial: boolean;
}

/**
 * One live question. The snapshot object changes only when the result or the status changes. Call `dispose()` when done.
 */
export interface LiveQuery<T> {
  /**
   * The first result. Rejects when opening fails, or when the handle is disposed first. Settled once:
   * a pooled view that recovers from an error reports the recovery through `subscribe`, not here.
   */
  readonly first: Promise<T>;
  /** The current snapshot: the same object until something in it changes. */
  readonly getSnapshot: () => Snapshot<T>;
  /**
   * Call `fn` with the current snapshot at once when the query is no longer loading, then on each
   * change. Returns a remover. A disposed handle calls nobody. Bound, so it can be handed on as is.
   */
  readonly subscribe: (fn: (snapshot: Snapshot<T>) => void) => () => void;
  /** Stop following. Drops every listener; a first result still awaited is rejected. */
  readonly dispose: () => void;
}

/** A value as JSON would write it: what `toJSON` answers, and nothing for what it leaves out. */
function asWritten(value: unknown): unknown {
  if (value && typeof value === 'object' && typeof (value as { toJSON?: unknown }).toJSON === 'function') {
    return (value as { toJSON: () => unknown }).toJSON();
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  return value;
}

const omitted = (value: unknown) => value === undefined || typeof value === 'function' || typeof value === 'symbol';

/**
 * Whether two results would write the same canonical JSON, found by walking them rather than by
 * writing either. A live query on a large canvas answers with megabytes of rows, and keeping the
 * last answer as text held a second copy of every page for as long as the query lived; the result
 * itself is already held, in the snapshot.
 *
 * A value shared by both is the same: rows a page keeps from the last one are not walked again.
 * `within` is the objects on the way down, so a value that contains itself, which JSON could not
 * write at all, ends the walk rather than looping.
 */
function sameWritten(a: unknown, b: unknown, within = new Set<object>()): boolean {
  if (a === b) return true;
  a = asWritten(a);
  b = asWritten(b);
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (within.has(a)) return false;
  within.add(a);
  try {
    return sameObjects(a, b, within);
  } finally {
    within.delete(a);
  }
}

function sameObjects(a: object, b: object, seen: Set<object>): boolean {
  if (a instanceof Map || b instanceof Map) {
    return a instanceof Map && b instanceof Map && sameWritten([...a.entries()], [...b.entries()], seen);
  }
  if (a instanceof Set || b instanceof Set) {
    return a instanceof Set && b instanceof Set && sameWritten([...a.values()], [...b.values()], seen);
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    // JSON writes an entry it cannot hold as null.
    const entry = (v: unknown) => (omitted(v) ? null : v);
    return a.every((v, i) => sameWritten(entry(v), entry((b as unknown[])[i]), seen));
  }
  const keysOf = (o: object) => Object.keys(o).filter((k) => !omitted((o as Record<string, unknown>)[k]));
  const ka = keysOf(a);
  const kb = keysOf(b);
  if (ka.length !== kb.length) return false;
  const rb = b as Record<string, unknown>;
  return ka.every(
    (k) =>
      Object.prototype.hasOwnProperty.call(rb, k) &&
      !omitted(rb[k]) &&
      sameWritten((a as Record<string, unknown>)[k], rb[k], seen),
  );
}

const asError = (reason: unknown): Error => (reason instanceof Error ? reason : new Error(String(reason)));

/** The state machine both builders share: a snapshot, its listeners, and the first result. */
function createStore<T>(onDispose: () => void, failureIsFinal = true) {
  let snapshot: Snapshot<T> = { status: 'loading', initial: false };
  let disposed = false;
  const listeners = new Set<(snapshot: Snapshot<T>) => void>();
  let resolveFirst!: (data: T) => void;
  let rejectFirst!: (error: Error) => void;
  const first = new Promise<T>((resolve, reject) => {
    resolveFirst = resolve;
    rejectFirst = reject;
  });
  // The caller may never read `first`; a failure must not become an unhandled rejection.
  first.catch(() => undefined);

  // A listener that throws must not stop the others, nor the store: report it and go on.
  const call = (fn: (snapshot: Snapshot<T>) => void, next: Snapshot<T>) => {
    try {
      fn(next);
    } catch (error) {
      console.error('A live query listener threw', error);
    }
  };

  // A listener may dispose the handle or remove another listener; neither runs after that.
  const publish = (next: Snapshot<T>) => {
    snapshot = next;
    for (const fn of [...listeners]) {
      if (disposed) return;
      if (listeners.has(fn)) call(fn, next);
    }
  };

  const live: LiveQuery<T> = {
    first,
    getSnapshot: () => snapshot,
    subscribe: (fn) => {
      if (disposed) return () => undefined;
      listeners.add(fn);
      if (snapshot.status !== 'loading') call(fn, snapshot);
      return () => void listeners.delete(fn);
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      onDispose();
      if (snapshot.status === 'loading') rejectFirst(new Error('The live query was disposed before it answered'));
    },
  };

  return {
    live,
    /** Offer a result. The first one opens the handle; a later one counts only if it differs. */
    offer(data: T) {
      if (disposed) return;
      // The same object offered again may have been changed in place, so only a new one can be the same answer.
      if (snapshot.status === 'ready' && snapshot.data !== data && sameWritten(snapshot.data, data)) return;
      const opening = snapshot.status === 'loading';
      if (opening) resolveFirst(data);
      publish({ status: 'ready', data, initial: opening });
    },
    /** The first open failed. `final` says whether a later result can still open it. */
    fail(reason: unknown, final = failureIsFinal) {
      if (disposed || snapshot.status !== 'loading') return;
      const error = asError(reason);
      rejectFirst(error);
      publish({ status: 'error', error, initial: false });
      if (final) live.dispose();
    },
    get disposed() {
      return disposed;
    },
  };
}

/**
 * A live query its holder feeds, for a handle that is one reader's view of something shared: what a
 * backend's pool of live reads hands each reader of one subscription.
 *
 * It behaves as a handle does, with one difference: a failure is not final. `fail` before any result
 * rejects `first` and moves the snapshot to `error`, as a failed open does, but the view stays open,
 * and a result offered later moves it to `ready` (with `initial: false`, since it did not open on
 * that value). `first` stays rejected. `dispose` calls `onDispose`, which is how the reader lets go.
 */
export function createLiveView<T>(onDispose: () => void): {
  live: LiveQuery<T>;
  /** Offer a result; one equal to the last makes no new snapshot, as in a handle. */
  offer: (data: T) => void;
  /** The shared question could not be opened, and this view has had no result yet. */
  fail: (reason: unknown) => void;
} {
  const store = createStore<T>(onDispose, false);
  return { live: store.live, offer: (data) => store.offer(data), fail: (reason) => store.fail(reason) };
}

/**
 * A live query over a source that can be read and can say when it may have changed.
 *
 * The read runs once to open the handle, then again on each change; a result equal to the last (keys
 * compared in sorted order) makes no new snapshot. Reads run one at a time: a change heard while a
 * read runs, the opening one included, starts one more read after it, so the newest state always
 * lands last. A read that fails before the first result fails the handle; one that fails after it is
 * skipped, and the last result stays. With `recovers`, that failure is not final: the handle is
 * `error` and stays open, and a later change that reads successfully opens it.
 */
export function createLiveQuery<T>(source: {
  read: () => T | Promise<T>;
  watch: (onChange: () => void) => () => void;
  recovers?: boolean;
}): LiveQuery<T> {
  let stop: (() => void) | undefined;
  const store = createStore<T>(() => stop?.(), !source.recovers);

  let reading = false;
  let changed = false;
  const refresh = async () => {
    changed = true;
    if (reading) return;
    reading = true;
    while (changed && !store.disposed) {
      changed = false;
      try {
        store.offer(await source.read());
      } catch (error) {
        store.fail(error);
      }
    }
    reading = false;
  };

  try {
    stop = source.watch(() => void refresh());
  } catch (error) {
    // A source that cannot be watched cannot open the handle: it fails, as a read that fails does.
    store.fail(error);
    return store.live;
  }
  if (store.disposed) stop();
  queueMicrotask(() => void refresh());
  return store.live;
}

/**
 * One live query made of several. It opens when every part has opened, then follows any of them.
 * `combine` receives the parts' data in the order they were given; with no parts it opens on
 * `combine([])`. A `combine` that throws before the first result fails the handle; later a throw
 * skips that result.
 *
 * A part that fails to open errors the handle, which stays open, following every part: one that
 * recovers opens it. Disposing it disposes the parts.
 */
export function combineLiveQueries<S, T>(parts: readonly LiveQuery<S>[], combine: (data: S[]) => T): LiveQuery<T> {
  const stops: (() => void)[] = [];
  const store = createStore<T>(() => {
    for (const stop of stops) stop();
    for (const part of parts) part.dispose();
  });
  const latest: (S | undefined)[] = parts.map(() => undefined);
  const ready = parts.map(() => false);
  const offerCombined = () => {
    try {
      store.offer(combine([...latest] as S[]));
    } catch (error) {
      store.fail(error);
    }
  };
  if (parts.length === 0) queueMicrotask(offerCombined);

  parts.forEach((part, i) => {
    stops.push(
      part.subscribe((snapshot) => {
        if (snapshot.status !== 'ready') return;
        latest[i] = snapshot.data;
        ready[i] = true;
        if (ready.every(Boolean)) offerCombined();
      }),
    );
    part.first.catch((error: unknown) => store.fail(error, false));
  });
  return store.live;
}

/**
 * A live query whose results are passed through `map` before anyone sees them. Each result is mapped
 * in the order it arrived, so a slow map of an older result can never be delivered after a newer one.
 * `map` may be async. If it throws before the first result the handle fails; later a throw skips that
 * result. Disposing the mapped handle disposes `live`.
 *
 * When `live` fails to open, the mapped handle errors too but stays open, following `live`: a view a
 * backend's pool hands out recovers when its question answers later, and the mapped handle recovers
 * with it. A handle that failed for good calls nobody again, so following it costs nothing.
 */
export function mapLiveQuery<S, T>(live: LiveQuery<S>, map: (data: S) => T | Promise<T>): LiveQuery<T> {
  let stop: (() => void) | undefined;
  const store = createStore<T>(() => {
    stop?.();
    live.dispose();
  });
  let chain: Promise<void> = Promise.resolve();
  stop = live.subscribe((snapshot) => {
    if (snapshot.status !== 'ready') return;
    const data = snapshot.data as S;
    chain = chain.then(async () => {
      // Disposed while this result waited its turn: do not start the map.
      if (store.disposed) return;
      try {
        store.offer(await map(data));
      } catch (error) {
        store.fail(error);
      }
    });
  });
  live.first.catch((error: unknown) => store.fail(error, false));
  return store.live;
}
