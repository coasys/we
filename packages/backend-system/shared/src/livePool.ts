/**
 * One backend subscription per distinct question, however many readers are asking it.
 *
 * ## Why a backend shares them
 *
 * A backend pays for every live question separately: a subscription belongs to whoever opened it and
 * is re-run on each change that touches it, so two readers asking the same thing cost two runs per
 * change for one answer. A board and an inspector both asking for a space's involvements, or a
 * question asked once per card, are the ordinary case rather than the exception.
 *
 * ## Where it sits
 *
 * Under every reader's own adaptation of the rows. The pool is handed a class's raw `query`, and
 * each reader wraps the view it gets back in whatever it adds — naming the rows' types, predictions,
 * a filter — so two readers of one class with one question share one subscription and still each see
 * the rows their own way. Nothing a reader adds can therefore reach another reader through the pool;
 * the rows themselves are shared, so a reader copies before it changes one.
 *
 * ## Keyed by what is asked, never by the object asking
 *
 * The entity names in sorted order, the dataset as the backend knows it (`datasetKey`), and the
 * options as canonical JSON. A host may wrap a class afresh on every lookup and rebuild a dataset
 * handle between reads; keyed by either object, no two questions would ever match. A question whose
 * options cannot be written as JSON is not pooled: it gets a subscription of its own.
 *
 * ## The rules a view follows
 *
 * - It is `loading` until it has a result, and `initial` is on its own first one. A reader joining a
 *   question that has answered gets that answer on a microtask, never inside its own call.
 * - Disposing it lets go. When the last view lets go, the question is kept for `releaseGraceMs`, and
 *   asking it again within that time keeps the same subscription; after it, the subscription ends.
 * - When the question cannot be opened, every view that has no result yet moves to `error` and its
 *   `first` rejects, and the question is opened again on the backoff schedule for as long as anyone
 *   holds it. When it answers, every view gets the result, those that errored included — a view may
 *   go from `error` to `ready`. A failed question nobody holds is dropped at once, so the next reader
 *   to ask it opens it afresh.
 * - `reopenAll` opens every question again (after a reconnect); views keep their last result until
 *   the new one lands. `dispose` ends every subscription and every view, whoever holds one.
 *
 * Its timers are the host's, handed in, so a host or a test controls its time; nothing here is
 * shared between two pools.
 */
import type { LivePage, LiveQuery, QueryOptions } from '@we/query';
import { canonicalJson, createLiveView } from '@we/query';

import type { DatasetHandle } from './dataSource';
import { DEVELOPMENT_BUILD } from './devBuild';

/** The timers a pool waits with: the host's, as its platform port gives them. */
export interface LivePoolTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export interface LivePoolOptions {
  /**
   * How long a question nobody holds is kept for somebody to ask again — covers a dispose and a
   * subscribe for the same question racing at the backend. 0 releases on the next microtask.
   */
  releaseGraceMs: number;
  /** The dataset a handle names, as the backend knows it. Handles stay opaque above the backend. */
  datasetKey: (handle: DatasetHandle) => string | object;
  /** The host's timers, which the grace and the backoff wait on. */
  timers: LivePoolTimers;
  /** Re-open delays after a failure, in ms; the last repeats. Default [1000, 2000, 4000, 8000, 30000]. */
  backoffMs?: readonly number[];
}

/** What the pool asks a question of: a class's raw `query`, below every reader's adaptation. */
export interface LiveSource<T> {
  query(dataset: DatasetHandle, options: QueryOptions): LiveQuery<LivePage<T>>;
}

export interface LivePool {
  /** A view on the one raw handle for this question, opened on first ask. */
  query<T>(
    raw: LiveSource<T>,
    entities: readonly string[],
    dataset: DatasetHandle,
    options: QueryOptions,
  ): LiveQuery<LivePage<T>>;
  /** Close and re-open every held handle; views keep their last page until the new one lands. */
  reopenAll(): void;
  /** The backend is gone: dispose every handle, whoever holds a view. */
  dispose(): void;
  /** How many questions the pool holds a subscription for, kept ones included. */
  readonly size: () => number;
}

const DEFAULT_BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000, 30000];

const asError = (reason: unknown): Error => (reason instanceof Error ? reason : new Error(String(reason)));

interface View {
  feed: ReturnType<typeof createLiveView<LivePage<unknown>>>;
  /** The page this view was last offered, so one page is never offered to it twice. */
  offered: LivePage<unknown> | undefined;
}

interface Entry {
  /** Where it is in the pool: its dataset's key and its question's, or null for an unpooled one. */
  at: { dataset: string | object; question: string } | null;
  source: LiveSource<unknown>;
  dataset: DatasetHandle;
  options: QueryOptions;
  /** The backend's handle now, and the remover of the pool's listener on it. */
  handle: LiveQuery<LivePage<unknown>> | null;
  stop: (() => void) | null;
  views: Set<View>;
  /** The newest page, kept across a re-open. */
  latest: LivePage<unknown> | undefined;
  /** Why the last open failed; cleared when the question answers. */
  error: Error | undefined;
  /** How many re-opens have failed in a row, which picks the next delay. */
  attempt: number;
  retry: { id: unknown } | null;
  /** The pending release, when nobody holds it. A new token cancels an older one. */
  grace: { id: unknown } | null;
  /** Counts the opens, so a failure said late is said only for the newest. */
  opens: number;
  gone: boolean;
}

export function createLivePool(options: LivePoolOptions): LivePool {
  const { releaseGraceMs, datasetKey, timers } = options;
  const backoff = options.backoffMs?.length ? options.backoffMs : DEFAULT_BACKOFF_MS;
  const pooled = new Map<string | object, Map<string, Entry>>();
  const unpooled = new Set<Entry>();

  const entries = (): Entry[] => [
    ...[...pooled.values()].flatMap((byQuestion) => [...byQuestion.values()]),
    ...unpooled,
  ];

  const offer = (view: View, page: LivePage<unknown>) => {
    if (view.offered === page) return;
    view.offered = page;
    view.feed.offer(page);
  };

  const close = (entry: Entry) => {
    const { handle, stop } = entry;
    entry.handle = null;
    entry.stop = null;
    stop?.();
    handle?.dispose();
  };

  const cancelTimers = (entry: Entry) => {
    if (entry.retry) timers.clearTimeout(entry.retry.id);
    if (entry.grace) timers.clearTimeout(entry.grace.id);
    entry.retry = null;
    entry.grace = null;
  };

  const drop = (entry: Entry) => {
    if (entry.gone) return;
    entry.gone = true;
    cancelTimers(entry);
    close(entry);
    if (entry.at) {
      const byQuestion = pooled.get(entry.at.dataset);
      if (byQuestion?.get(entry.at.question) === entry) {
        byQuestion.delete(entry.at.question);
        if (!byQuestion.size) pooled.delete(entry.at.dataset);
      }
    } else unpooled.delete(entry);
  };

  const answered = (entry: Entry, page: LivePage<unknown>) => {
    entry.latest = page;
    entry.error = undefined;
    entry.attempt = 0;
    for (const view of [...entry.views]) offer(view, page);
  };

  const failed = (entry: Entry, error: Error) => {
    close(entry);
    entry.error = error;
    for (const view of [...entry.views]) if (view.offered === undefined) view.feed.fail(error);
    if (!entry.views.size) {
      drop(entry);
      return;
    }
    const delay = backoff[Math.min(entry.attempt, backoff.length - 1)];
    entry.attempt += 1;
    const retry = { id: undefined as unknown };
    entry.retry = retry;
    retry.id = timers.setTimeout(() => {
      if (entry.retry !== retry || entry.gone) return;
      entry.retry = null;
      open(entry);
    }, delay);
  };

  const open = (entry: Entry) => {
    const turn = ++entry.opens;
    let handle: LiveQuery<LivePage<unknown>>;
    try {
      handle = entry.source.query(entry.dataset, entry.options);
    } catch (reason) {
      // Said on a microtask, as a failing handle would say it: never inside the reader's own call.
      queueMicrotask(() => {
        if (entry.opens === turn && !entry.gone) failed(entry, asError(reason));
      });
      return;
    }
    entry.handle = handle;
    // Before subscribing: a handle that has already answered calls its listener at once.
    entry.stop = handle.subscribe((snapshot) => {
      if (entry.handle !== handle || snapshot.status !== 'ready' || snapshot.data === undefined) return;
      answered(entry, snapshot.data);
    });
    // A handle the pool closed rejects too; only the one still open counts as a failure.
    handle.first.catch((reason: unknown) => {
      if (entry.handle === handle) failed(entry, asError(reason));
    });
  };

  const release = (entry: Entry, view: View) => {
    if (!entry.views.delete(view) || entry.views.size || entry.gone) return;
    // A question that is failing is not kept: the next reader to ask opens it afresh.
    if (entry.error) {
      drop(entry);
      return;
    }
    const grace = { id: undefined as unknown };
    entry.grace = grace;
    const letGo = () => {
      if (entry.grace !== grace) return;
      entry.grace = null;
      if (!entry.views.size) drop(entry);
    };
    if (releaseGraceMs > 0) grace.id = timers.setTimeout(letGo, releaseGraceMs);
    else queueMicrotask(letGo);
  };

  const join = (entry: Entry, view: View) => {
    if (entry.grace) {
      timers.clearTimeout(entry.grace.id);
      entry.grace = null;
    }
    entry.views.add(view);
    // As a fresh subscription would answer: asynchronously, never inside the reader's own call.
    queueMicrotask(() => {
      if (!entry.views.has(view)) return;
      if (entry.latest) offer(view, entry.latest);
      else if (entry.error) view.feed.fail(entry.error);
    });
  };

  return {
    query<T>(raw: LiveSource<T>, entities: readonly string[], dataset: DatasetHandle, queryOptions: QueryOptions) {
      const text = canonicalJson(queryOptions);
      const at =
        text === undefined
          ? null
          : { dataset: datasetKey(dataset), question: `${[...entities].sort().join('\u0000')}\u0001${text}` };
      const existing = at ? pooled.get(at.dataset)?.get(at.question) : undefined;
      const entry: Entry = existing ?? {
        at,
        source: raw,
        dataset,
        options: queryOptions,
        handle: null,
        stop: null,
        views: new Set(),
        latest: undefined,
        error: undefined,
        attempt: 0,
        retry: null,
        grace: null,
        opens: 0,
        gone: false,
      };
      const view: View = {
        feed: createLiveView<LivePage<unknown>>(() => release(entry, view)),
        offered: undefined,
      };
      if (existing) join(existing, view);
      else {
        if (at) {
          let byQuestion = pooled.get(at.dataset);
          if (!byQuestion) pooled.set(at.dataset, (byQuestion = new Map<string, Entry>()));
          byQuestion.set(at.question, entry);
        } else unpooled.add(entry);
        entry.views.add(view);
        open(entry);
      }
      return view.feed.live as LiveQuery<LivePage<T>>;
    },

    reopenAll() {
      for (const entry of entries()) {
        if (entry.retry) timers.clearTimeout(entry.retry.id);
        entry.retry = null;
        entry.attempt = 0;
        close(entry);
        open(entry);
      }
    },

    dispose() {
      for (const entry of entries()) {
        drop(entry);
        for (const view of [...entry.views]) view.feed.live.dispose();
        entry.views.clear();
      }
    },

    size: () => unpooled.size + [...pooled.values()].reduce((n, byQuestion) => n + byQuestion.size, 0),
  };
}

/**
 * A class whose `query` goes through the pool; everything else — `findAll`, the other statics, what
 * it is an instance of — is the class itself.
 */
export function pooledReads<C extends object>(pool: LivePool, cls: C, entities: readonly string[]): C {
  const source = cls as unknown as LiveSource<unknown>;
  const query = (dataset: DatasetHandle, options: QueryOptions) => pool.query(source, entities, dataset, options);
  return new Proxy(cls, {
    get(target, property, receiver) {
      if (property === 'query') return query;
      return Reflect.get(target, property, receiver) as unknown;
    },
  });
}

function freezePage<T>(page: LivePage<T>): LivePage<T> {
  if (!Object.isFrozen(page.results)) {
    for (const row of page.results) if (row !== null && typeof row === 'object') Object.freeze(row);
    Object.freeze(page.results);
  }
  return page;
}

/**
 * A view as its reader hands it out: in a development or test build, every page's rows frozen, so a
 * reader that changes a row it was given fails where it does it rather than changing the row under
 * every other reader of the question. Rows are shared by every view of one question, so a reader
 * that needs a row different copies it first.
 *
 * Applied at the edge of each reader's view, after the reader's own adaptation of the rows and never
 * inside the pool: the rows a reader's adaptation works on are not frozen by it, and a copy it makes
 * is frozen as it leaves. Frozen in place and passed on as the same objects, so a snapshot stays the
 * same object between changes. Each row is frozen, not what it holds. A production build passes the
 * view on untouched.
 */
export function frozenInDev<T>(live: LiveQuery<LivePage<T>>): LiveQuery<LivePage<T>> {
  if (!DEVELOPMENT_BUILD) return live;
  const freeze = (snapshot: ReturnType<typeof live.getSnapshot>) => {
    if (snapshot.data) freezePage(snapshot.data);
    return snapshot;
  };
  const first = live.first.then(freezePage);
  // As the view's own: a reader that never reads `first` must not see its rejection reported.
  first.catch(() => undefined);
  return {
    first,
    getSnapshot: () => freeze(live.getSnapshot()),
    subscribe: (fn) => live.subscribe((snapshot) => fn(freeze(snapshot))),
    dispose: () => live.dispose(),
  };
}
