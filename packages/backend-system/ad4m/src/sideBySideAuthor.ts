/**
 * A read whose `where` names `author` beside a property, asked of the executor in a form it answers.
 *
 * Workaround for ad4m-issue:scoped-author-query-hang. The executor reads `{ kind: 'reply', author: A }`
 * as "side by side": the record's author is A, and A wrote the `kind` link. It answers the second half
 * with one join on the link's reifier, which is cheap. It answers the first half (the record's author,
 * meaning the author of its earliest link) with a nested `FILTER EXISTS` holding two `FILTER NOT
 * EXISTS`, each over every link the class reads. Once a record matches, that costs about the square
 * of the links in the whole perspective (0.4 s at 1,000, 6 s at 4,000), so in a space holding WE's
 * schemas it times out at 30 s; with nothing matching it answers at once. Since ad4m#2167 the first
 * half is faster (1.8 s at 4,000) but still grows with the perspective, so the workaround stays. Withdrawing a reaction, or
 * changing one, finds the invoker's reactions of a type on a record, and timed out every time for
 * this reason, where giving a first one (which finds nothing) did not.
 *
 * So the read is sent with the cheap half only, each property beside the `author` carrying it
 * (`{ kind: { eq: 'reply', author: A } }`), and the record's author is compared here, on the rows,
 * against the `author` each row hydrates with. That is the same field the executor's own first half
 * mirrors, so the answer is the one the executor would give. A `limit` and an `offset` are applied
 * after that comparison, so a page is never short; the store has already narrowed the read to records
 * A wrote such links on, which is what bounds it.
 *
 * Only a top-level `author` that is a DID, a list of them or `{ not: … }`, beside at least one
 * property the class stores as a link, on a one-class `findAll` (and `findOne`, which calls it) or a
 * live `query` with no `count`. Anything else goes through as it came: an `author` inside `AND`/`OR`,
 * a cursor, or a sort that needs the `limit` to apply (a projection count or a relation path). Delete
 * this file once a pinned executor answers the record-author half without the nested filters.
 */
import type { Ad4mModel } from '@coasys/ad4m';
import { type LivePage, type LiveQuery, mapLiveQuery } from '@we/query';

type Where = Record<string, unknown>;
type Row = { author?: unknown };

const PATCHED = Symbol.for('we.ad4m.sideBySideAuthor');

/** An `author` condition this can compare on a row: a DID, a list of DIDs, or `{ not: … }` of either. */
function authorTest(condition: unknown): ((author: unknown) => boolean) | undefined {
  const dids = (value: unknown): string[] | undefined =>
    typeof value === 'string'
      ? [value]
      : Array.isArray(value) && value.every((d) => typeof d === 'string')
        ? value
        : undefined;
  const plain = dids(condition);
  if (plain) return (author) => typeof author === 'string' && plain.includes(author);
  if (condition && typeof condition === 'object' && Object.keys(condition).length === 1 && 'not' in condition) {
    const excluded = dids(condition.not);
    if (excluded) return (author) => typeof author === 'string' && !excluded.includes(author);
  }
  return undefined;
}

/** The where as sent, and the test the record's own author has to pass; undefined to leave it alone. */
export function splitSideBySideAuthor(
  where: unknown,
  linked: (field: string) => boolean,
): { where: Where; keeps: (row: Row) => boolean } | undefined {
  if (!where || typeof where !== 'object' || Array.isArray(where) || !('author' in where)) return undefined;
  const { author, ...rest } = where as Where;
  const test = authorTest(author);
  const scoped = Object.keys(rest).filter((key) => !['AND', 'OR', 'NOT'].includes(key) && linked(key));
  if (!test || !scoped.length) return undefined;
  const sent: Where = { ...rest };
  for (const key of scoped) {
    const value = rest[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      // A `none` is not scoped by the executor either ("A wrote no such link" would widen it), and a
      // condition already naming its own `author` says what it means.
      if ('none' in value || 'author' in value) continue;
      sent[key] = { ...value, author };
    } else {
      sent[key] = { eq: value, author };
    }
  }
  return { where: sent, keeps: (row) => test(row?.author) };
}

/** Whether a class stores a field as a link: a property or relation of its shape with a predicate. */
const linkedFields = new WeakMap<object, Set<string>>();
function linkedOf(model: unknown): (field: string) => boolean {
  let fields = linkedFields.get(model as object);
  if (!fields) {
    fields = new Set();
    try {
      const shape = (
        model as { generateSHACL?: () => { shape?: { properties?: { name?: string; path?: string }[] } } }
      ).generateSHACL?.()?.shape;
      const properties = shape?.properties ?? [];
      // A class declaring its own `author` property is compared on that property, not on link metadata.
      if (!properties.some((p) => p.name === 'author')) {
        for (const p of properties) if (p.name && p.path) fields.add(p.name);
      }
    } catch {
      // A class that cannot build its shape is left alone.
    }
    linkedFields.set(model as object, fields);
  }
  const known = fields;
  return (field) => known.has(field);
}

/** What the query becomes, or undefined when it goes through untouched. */
function rewrite(model: unknown, query: unknown) {
  if (!query || typeof query !== 'object') return undefined;
  const q = query as Record<string, unknown>;
  if (q.after !== undefined || q.count) return undefined;
  const split = splitSideBySideAuthor(q.where, linkedOf(model));
  if (!split) return undefined;
  const { limit, offset, ...rest } = q;
  const paged = limit !== undefined || offset !== undefined;
  const order = q.order && typeof q.order === 'object' ? Object.keys(q.order) : [];
  // These sorts only apply with a limit, so the limit cannot be taken off.
  if (paged && order.some((key) => key.startsWith('$') || key.includes('.'))) return undefined;
  const page = (rows: unknown[]): unknown[] => {
    const kept = rows.filter((row) => split.keeps(row as Row));
    const from = typeof offset === 'number' ? offset : 0;
    return typeof limit === 'number' ? kept.slice(from, from + limit) : kept.slice(from);
  };
  // The comparison reads each row's author, so a read naming its fields asks for that one too. The row
  // carries it whether or not it was asked for: one field more than named, never a row fewer.
  const named = Array.isArray(q.properties) ? (q.properties as unknown[]) : undefined;
  const fields = named && !named.includes('author') ? [...named, 'author'] : undefined;
  return { query: { ...rest, where: split.where, ...(fields ? { properties: fields } : {}) }, page };
}

type Static = (this: unknown, ...args: unknown[]) => unknown;

export function installSideBySideAuthor(model: typeof Ad4mModel): void {
  const target = model as unknown as Record<string | symbol, unknown>;
  if (target[PATCHED]) return;
  target[PATCHED] = true;

  const findAll = target.findAll as Static;
  target.findAll = async function findAllAuthorSplit(
    this: unknown,
    perspective: unknown,
    query?: unknown,
    options?: unknown,
  ) {
    const changed = rewrite(this, query);
    if (!changed) return findAll.call(this, perspective, query, options);
    return changed.page((await findAll.call(this, perspective, changed.query, options)) as unknown[]);
  };

  const query = target.query as Static;
  target.query = function queryAuthorSplit(this: unknown, perspective: unknown, q?: unknown, options?: unknown) {
    const changed = rewrite(this, q);
    if (!changed) return query.call(this, perspective, q, options);
    const live = query.call(this, perspective, changed.query, options) as LiveQuery<LivePage<unknown>>;
    return mapLiveQuery(live, (data) => ({ ...data, results: changed.page(data.results) }));
  };
}
