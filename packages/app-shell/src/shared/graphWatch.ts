/**
 * Following one graph read: what `GraphHost.watch` does with the subscription it opens.
 *
 * Its own file so the timing is testable without mounting a graph — the subscription is a plain
 * object here, and the callbacks are the only way out.
 */

import type { LivePage as Page, LiveQuery } from '@we/query';

/** The part of a live query this needs. */
export type LiveRead<T> = Pick<LiveQuery<Page<T>>, 'first' | 'subscribe' | 'dispose'>;

export interface FollowOptions {
  /**
   * The ids the graph's last read of this same question returned, or `undefined` when there was
   * none to compare with.
   */
  seen: () => readonly string[] | undefined;
  /** Something changed that the graph has not read; `page` is the read's new answer. */
  onChange: (page: Page<unknown>) => void;
  /** The backend would not subscribe. */
  onError: (error: unknown) => void;
}

/** The key a read and the watch on it share: the same entity, dataset and options. */
export function readKey(entity: string | string[], dataset: string | undefined, options: unknown): string {
  return JSON.stringify([entity, dataset ?? '', options]);
}

/** The ids of a page of rows. */
export function idsOf(rows: readonly unknown[]): string[] {
  return rows.map((row) => {
    const id = (row as { id?: unknown } | null)?.id;
    return typeof id === 'string' || typeof id === 'number' ? String(id) : '';
  });
}

/** Whether two id lists hold different records. Order is ignored: a union read may come back reordered. */
function differ(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return true;
  const sorted = [...b].sort();
  return [...a].sort().some((id, i) => id !== sorted[i]);
}

/**
 * A page as the whole answer to a read, or `undefined` when it is none: its rows are held back, or it
 * may be only part of one.
 *
 * A live query opens on a page, and a backend that counts says so through `totalCount`, or through
 * `hasMore` where it cannot say how many. Rows short of that are a page of something larger, and
 * answering a read from them would draw a canvas missing the rest — so only a page that is
 * everything there is, or everything the read asked for, stands in for the read.
 */
export function wholeAnswer<T>(page: Page<T>, limit: number | undefined): readonly T[] | undefined {
  const { results, totalCount, hasMore, unavailable } = page;
  // Not an empty answer. With none handed on, the read is asked again, and its rejection says why.
  if (unavailable) return undefined;
  if (!hasMore && (totalCount === undefined || totalCount <= results.length)) return results;
  return limit !== undefined && results.length >= limit ? results : undefined;
}

export interface ReadThroughOptions<T> extends FollowOptions {
  /** The read's `limit`, for `wholeAnswer`. */
  limit: number | undefined;
  /** The read asked the ordinary way, for a first page that is not the whole answer. */
  complete: () => Promise<readonly T[]>;
  /** The read's answer, as it is handed back: what a later first answer is compared with. */
  onRead: (rows: readonly T[], through: 'watch' | 'read') => void;
}

/**
 * Read through the watch that will follow the read: the live query's first page is the read's
 * answer, so the read reaches the backend once rather than once to draw and again as the watch
 * opens. A first page that is only part of the answer, or a live query that would not open, is
 * completed by `complete`. Changes after the first page reach `onChange` as `followRead` reports
 * them. Returns the answer and the function that stops following.
 */
export function readThroughWatch<T>(
  subscription: LiveRead<T>,
  { limit, complete, onRead, ...follow }: ReadThroughOptions<T>,
): { rows: Promise<readonly T[]>; stop: () => void } {
  const stop = followRead(subscription, follow);
  const rows = (async () => {
    const page = await subscription.first.catch(() => undefined);
    const whole = page ? wholeAnswer(page, limit) : undefined;
    const answer = whole ?? (await complete());
    onRead(answer, whole ? 'watch' : 'read');
    return answer;
  })();
  return { rows, stop };
}

/** Follow a read; returns the function that stops following it. */
export function followRead<T>(subscription: LiveRead<T>, { seen, onChange, onError }: FollowOptions): () => void {
  let live = true;
  /*
    The first result is the current state, not a change — unless it is not the state the graph read.

    The graph reads its seeds with `findAll` and opens this after, so a write landing between the two
    is in the first result and in no later snapshot: the query has no earlier state to differ from.
    That first result is compared with what the read returned for the same question, and a difference
    is a change. One that matches is not, so opening a graph does not re-run every seed for a state it
    already has. With no read to compare with, nothing is reported.

    Every snapshot after the first is a change. A live query is only called once it has a result, so
    a write landing while it opens is already in that result.
  */
  subscription.subscribe((snapshot) => {
    if (!live || snapshot.status !== 'ready' || !snapshot.data) return;
    if (!snapshot.initial) return onChange(snapshot.data);
    const read = seen();
    // Rows held back differ from any read, an empty one included.
    if (read !== undefined && (snapshot.data.unavailable || differ(read, idsOf(snapshot.data.results))))
      onChange(snapshot.data);
  });
  subscription.first.catch((error: unknown) => {
    if (live) onError(error);
  });

  return () => {
    live = false;
    subscription.dispose();
  };
}
