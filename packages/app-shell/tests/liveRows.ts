/**
 * A live query for a test: it opens on the rows it is given, and `push` is a change after that.
 * The shape is the one `LiveQuery<Page<row>>` has, so a model's `query` can return it as is.
 */
import { createLivePool, type LivePool } from '@we/backend-shared';
import { createLiveQuery, type LivePage, type LiveQuery } from '@we/query';

export function liveRows<T = unknown>(initial: T[]): LiveQuery<LivePage<T>> & { push: (rows: T[]) => void } {
  let rows = initial;
  const watchers = new Set<() => void>();
  const live = createLiveQuery<LivePage<T>>({
    read: () => ({ results: rows }),
    watch: (onChange) => {
      watchers.add(onChange);
      return () => void watchers.delete(onChange);
    },
  });
  return {
    ...live,
    push(next: T[]) {
      rows = next;
      for (const fn of [...watchers]) fn();
    },
  };
}

/**
 * A live query held back: it says nothing, and its first result does not arrive, until `gate`
 * settles. `onAsk` runs when something starts listening.
 */
export function heldLive<T>(live: LiveQuery<T>, gate: Promise<unknown>, onAsk?: () => void): LiveQuery<T> {
  let rejectFirst!: (error: Error) => void;
  const first = new Promise<T>((resolve, reject) => {
    rejectFirst = reject;
    void gate.then(() => live.first).then(resolve, reject);
  });
  // Nobody may read it; a rejection must not go unhandled.
  first.catch(() => undefined);
  return {
    ...live,
    first,
    // Disposed while held: the pending first result is rejected, as a real handle's is.
    dispose: () => {
      rejectFirst(new Error('The live query was disposed before it answered'));
      live.dispose();
    },
    subscribe: (fn) => {
      onAsk?.();
      let stop = () => {};
      let gone = false;
      void gate.then(() => {
        if (!gone) stop = live.subscribe(fn);
      });
      return () => {
        gone = true;
        stop();
      };
    },
  };
}

/**
 * A backend's pool of live reads, with the in-memory backend's grace: a question nobody holds is
 * let go at once, so nothing outlives a test. A test that hands the renderer its own models puts them
 * through one, as every backend does, so two nodes asking one question share one subscription.
 */
export function testLivePool(): LivePool {
  return createLivePool({
    releaseGraceMs: 0,
    // By its uuid where it has one, as a test's dataset is often a fresh `{ uuid }` per read.
    datasetKey: (handle) => {
      const uuid = (handle as { uuid?: unknown } | null)?.uuid;
      return typeof uuid === 'string' ? uuid : handle !== null && typeof handle === 'object' ? handle : String(handle);
    },
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id as never) },
  });
}
