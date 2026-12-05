/**
 * Ask the host's read check about every record read, on AD4M.
 *
 * `@we/entities` holds one check the host registers (`registerEntityReadCheck`). An agent writing
 * straight to the executor never meets the write check, so what it wrote is judged here, as it is
 * read: `findAll`, `findOne`, `count` and `query` on a class, and `findAllOf` and `queryOf` over
 * several. A record included under one that counts is judged the same way.
 *
 * With nothing registered, or a query's records all counting, the answer is the executor's own. Where
 * some do not, a page comes back short, and a count (a page's total included) reads the records to
 * count them. A live query is also judged again when the check says its rules changed.
 *
 * A read asked for as stored (`storedRead`) is not judged: what a record is does not change with who
 * may see it, and judging the read a write makes to reach one would refuse its own author's delete as
 * though it had none. The SDK's own reads (`get`, `update`, a save's) do not come through these
 * methods.
 *
 * Installed on the base class, outermost, so every class inherits it and it judges what the other
 * patches answer.
 */
import type { Ad4mModel } from '@coasys/ad4m';
import {
  countedRecords,
  entityReadTest,
  firstCounted,
  isJudgedRead,
  type RecordReads,
  watchEntityReads,
  withJudgedFields,
} from '@we/entities';
import { createLiveView, type LivePage, type LiveQuery, mapLiveQuery } from '@we/query';

const PATCHED = Symbol.for('we.ad4m.readChecks');

type Query = Record<string, unknown>;
type Static = (this: unknown, ...args: unknown[]) => unknown;

const idOf = (value: unknown): unknown => (value as { id?: unknown } | null)?.id ?? value;

const reads: RecordReads = {
  // A class instance, or the plain row a read over several classes leaves for one it was not given.
  entityOf: (value) => {
    if (!value || typeof value !== 'object') return undefined;
    const model = value.constructor as { getModelMetadata?: () => { className?: string } };
    return model.getModelMetadata?.().className ?? (value as { __subjectClass?: string }).__subjectClass;
  },
  // The snapshot too, so a save does not take what was left out for something removed, and unlink it.
  leaveOut: (record, field, value) => {
    (record as Query)[field] = value;
    const snapshot = (record as { _snapshot?: Query | null })._snapshot;
    if (snapshot && field in snapshot) snapshot[field] = Array.isArray(value) ? value.map(idOf) : value;
  },
};

const counted = (perspective: unknown, rows: unknown[]) => countedRecords(perspective, rows, reads);

/** A query without its paging: the whole of what it answers. */
const unpaged = (query: unknown): Query => {
  const { limit: _limit, offset: _offset, after: _after, include: _include, ...all } = (query ?? {}) as Query;
  return all;
};

/**
 * A live page's records that count. Its total counts the ones that do: the page's own when it is the
 * whole result, and otherwise `countAll`'s, since the executor's counts records this page never saw.
 *
 * When the rules change the query is opened afresh and judged again: judging leaves records out of the
 * ones it was handed, so those cannot be judged a second time.
 */
function countedLive(perspective: unknown, open: () => unknown, countAll: (reported: number) => Promise<number>) {
  const judge = async (page: LivePage<unknown>) => {
    const results = await counted(perspective, page.results);
    if (page.totalCount === undefined) return { ...page, results };
    const totalCount = page.totalCount === page.results.length ? results.length : await countAll(page.totalCount);
    return { ...page, results, totalCount };
  };

  let current: LiveQuery<LivePage<unknown>>;
  const view = createLiveView<LivePage<unknown>>(() => {
    unwatch();
    current.dispose();
  });
  const follow = () => {
    const next = mapLiveQuery(open() as LiveQuery<LivePage<unknown>>, judge);
    current = next;
    next.subscribe((snapshot) => {
      if (snapshot.status === 'ready') view.offer(snapshot.data!);
    });
    // One replaced before it answered is disposed, which is not the view failing.
    next.first.catch((error: unknown) => {
      if (next === current) view.fail(error);
    });
  };
  follow();
  const unwatch = watchEntityReads(perspective, () => {
    const previous = current;
    // Opened before the last is let go, so the two share the executor's subscription.
    follow();
    previous.dispose();
  });
  return view.live;
}

export function installReadChecks(model: typeof Ad4mModel): void {
  const target = model as unknown as Record<string | symbol, unknown>;
  if (target[PATCHED]) return;
  target[PATCHED] = true;

  const { findAll, findOne, count, query, findAllOf, queryOf } = target as Record<string, Static>;

  target.findAll = async function judgedFindAll(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!isJudgedRead(q)) return findAll.call(this, perspective, q, options);
    const found = await findAll.call(this, perspective, withJudgedFields(q), options);
    return counted(perspective, found as unknown[]);
  };

  // Over the unjudged `findAll`: the SDK's `findOne` asks for one, and the first may not count.
  target.findOne = async function judgedFindOne(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!isJudgedRead(q)) return findOne.call(this, perspective, q, options);
    return firstCounted(
      withJudgedFields((q ?? {}) as Query),
      (sent) => findAll.call(this, perspective, sent, options) as Promise<unknown[]>,
      (found) => counted(perspective, found),
    );
  };

  // The executor counts without saying which records, so where some may not count they are read.
  target.count = async function judgedCount(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    const entity = (this as typeof Ad4mModel).getModelMetadata?.().className;
    if (!isJudgedRead(q) || !(await entityReadTest(perspective, entity)))
      return count.call(this, perspective, q, options);
    const found = await findAll.call(this, perspective, withJudgedFields(unpaged(q)), options);
    return (await counted(perspective, found as unknown[])).length;
  };

  target.query = function judgedQuery(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!isJudgedRead(q)) return query.call(this, perspective, q, options);
    return countedLive(
      perspective,
      () => query.call(this, perspective, withJudgedFields(q), options),
      () => (target.count as Static).call(this, perspective, q, options) as Promise<number>,
    );
  };

  target.findAllOf = async function judgedFindAllOf(
    this: unknown,
    perspective: unknown,
    classes: unknown,
    q?: unknown,
    options?: unknown,
  ) {
    if (!isJudgedRead(q)) return findAllOf.call(this, perspective, classes, q, options);
    const found = await findAllOf.call(this, perspective, classes, withJudgedFields(q), options);
    return counted(perspective, found as unknown[]);
  };

  target.queryOf = function judgedQueryOf(
    this: unknown,
    perspective: unknown,
    classes: unknown,
    q?: unknown,
    options?: unknown,
  ) {
    if (!isJudgedRead(q)) return queryOf.call(this, perspective, classes, q, options);
    return countedLive(
      perspective,
      () => queryOf.call(this, perspective, classes, withJudgedFields(q), options),
      async (reported) => {
        const tests = (classes as (typeof Ad4mModel)[]).map((c) =>
          entityReadTest(perspective, c.getModelMetadata().className),
        );
        // Where nothing is judged the executor's total stands, as it does for `count`.
        if (!(await Promise.all(tests)).some(Boolean)) return reported;
        const all = (target.findAllOf as Static).call(this, perspective, classes, unpaged(q), options);
        return ((await all) as unknown[]).length;
      },
    );
  };
}
