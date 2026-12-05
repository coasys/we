/**
 * Ask the host's read check about every record read, on AD4M.
 *
 * `@we/entities` holds one check the host registers (`registerEntityReadCheck`). An agent writing
 * straight to the executor never meets the write check, so what it wrote is judged here, as it is
 * read: `findAll`, `findOne`, `count` and `query` on a class, and `findAllOf` and `queryOf` over
 * several. A record included under one that counts is judged the same way.
 *
 * With nothing registered, or a query's records all counting, the answer is the executor's own. Where
 * some do not, a page comes back short, and a count reads the records to count them.
 *
 * A read a write makes to reach a record (`storedRead`) is not judged: what a record is does not
 * change with who may see it, and judging it would refuse its own author's delete as though it had
 * none. The SDK's own reads (`get`, `update`, a save's) do not come through these methods.
 *
 * Installed on the base class, outermost, so every class inherits it and it judges what the other
 * patches answer.
 */
import type { Ad4mModel } from '@coasys/ad4m';
import {
  countedRecords,
  entityReadTest,
  firstCounted,
  hasEntityReadCheck,
  type RecordReads,
  withJudgedFields,
} from '@we/entities';
import { type LivePage, type LiveQuery, mapLiveQuery } from '@we/query';

const PATCHED = Symbol.for('we.ad4m.readChecks');
/** A symbol, so it travels through a query's spreads and is never sent to the executor. */
const STORED = Symbol.for('we.ad4m.readChecks.stored');

type Query = Record<string, unknown>;
type Static = (this: unknown, ...args: unknown[]) => unknown;

/** A query read as stored, unjudged — for a write reaching the record it writes. */
export const storedRead = <Q extends object>(query: Q): Q => ({ ...query, [STORED]: true });

const judged = (query: unknown): boolean =>
  hasEntityReadCheck() && !(query as { [STORED]?: boolean } | undefined)?.[STORED];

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

/** A live page's records that count, its total less those of the page that do not. */
function countedLive(perspective: unknown, live: unknown) {
  return mapLiveQuery(live as LiveQuery<LivePage<unknown>>, async (page) => {
    const results = await counted(perspective, page.results);
    const dropped = page.results.length - results.length;
    return {
      ...page,
      results,
      ...(page.totalCount === undefined ? {} : { totalCount: page.totalCount - dropped }),
    };
  });
}

export function installReadChecks(model: typeof Ad4mModel): void {
  const target = model as unknown as Record<string | symbol, unknown>;
  if (target[PATCHED]) return;
  target[PATCHED] = true;

  const { findAll, findOne, count, query, findAllOf, queryOf } = target as Record<string, Static>;

  target.findAll = async function judgedFindAll(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!judged(q)) return findAll.call(this, perspective, q, options);
    const found = await findAll.call(this, perspective, withJudgedFields(q), options);
    return counted(perspective, found as unknown[]);
  };

  // Over the unjudged `findAll`: the SDK's `findOne` asks for one, and the first may not count.
  target.findOne = async function judgedFindOne(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!judged(q)) return findOne.call(this, perspective, q, options);
    return firstCounted(
      withJudgedFields((q ?? {}) as Query),
      (sent) => findAll.call(this, perspective, sent, options) as Promise<unknown[]>,
      (found) => counted(perspective, found),
    );
  };

  // The executor counts without saying which records, so where some may not count they are read.
  target.count = async function judgedCount(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    const entity = (this as typeof Ad4mModel).getModelMetadata?.().className;
    if (!judged(q) || !(await entityReadTest(perspective, entity))) return count.call(this, perspective, q, options);
    const { limit: _limit, offset: _offset, after: _after, include: _include, ...all } = (q ?? {}) as Query;
    const found = await findAll.call(this, perspective, withJudgedFields(all), options);
    return (await counted(perspective, found as unknown[])).length;
  };

  target.query = function judgedQuery(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    if (!judged(q)) return query.call(this, perspective, q, options);
    return countedLive(perspective, query.call(this, perspective, withJudgedFields(q), options));
  };

  target.findAllOf = async function judgedFindAllOf(
    this: unknown,
    perspective: unknown,
    classes: unknown,
    q?: unknown,
    options?: unknown,
  ) {
    if (!judged(q)) return findAllOf.call(this, perspective, classes, q, options);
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
    if (!judged(q)) return queryOf.call(this, perspective, classes, q, options);
    return countedLive(perspective, queryOf.call(this, perspective, classes, withJudgedFields(q), options));
  };
}
