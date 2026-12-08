/**
 * Several entities as one handle, for a backend that cannot answer a union natively.
 *
 * Which rows a union answers with, and in what order, is the query language's (`combineEntityRows`
 * in `@we/query`). Asking each entity through its handle is the backend contract's, so it is here.
 * A backend that can answer a union natively replaces this through `$getEntitiesForDataset`.
 */
import {
  combineEntityRows,
  combineLiveQueries,
  type LivePage as Page,
  type LiveQuery,
  type QueryOptions,
} from '@we/query';

import type { DatasetHandle, EntityClass } from './dataSource';

/** One entity a fan-out asks, with the relations it declares — which of an `include`'s keys it can answer. */
export interface UnionPart {
  entity: string;
  Model: EntityClass;
  relations: ReadonlySet<string>;
  /**
   * The read this entity is sent, already routed for it — in place of the union's own, which then
   * gives only the `order` and `limit` the combined list is cut by. For a read whose lowering depends
   * on the entity: an inbound scope resolves through each entity's own relation.
   */
  options?: QueryOptions;
}

/**
 * Several entities as one handle, for a backend that answers one entity at a time: each is asked
 * separately and the answers are combined by {@link combineEntityRows}, so the list is the one a
 * native union answers with.
 *
 * An `include` key, or a `$` projection, over a relation an entity does not declare is left out of
 * that entity's read rather than sent — which is what a native union does with it, and what keeps
 * one kind that cannot answer a count from taking every kind off the list.
 *
 * A live read opens once every entity has answered, then follows any of them. A one-shot
 * read in which some entities fail answers with the rest, and fails only when all of them do — or
 * when one is held back because the rules cannot be read, which a live page says as `unavailable`,
 * with no rows.
 * `offset` is refused: a page of a union needs `offset + limit` rows from every entity, which is a
 * cost to design for rather than to pay silently.
 */
export function unionByFanOut(parts: readonly UnionPart[]): EntityClass {
  const combine = (answers: readonly (readonly unknown[])[], opts: QueryOptions) =>
    combineEntityRows(
      parts.map((part, i) => ({ entity: part.entity, rows: answers[i] ?? [] })),
      { order: opts.order, limit: opts.limit },
    );
  const refuseOffset = (opts: QueryOptions) => {
    if (opts.offset !== undefined) throw new Error('A read over several entities cannot take an offset');
  };

  return {
    query(dataset: DatasetHandle, opts: QueryOptions): LiveQuery<Page<unknown>> {
      refuseOffset(opts);
      const lives = parts.map((part) => part.Model.query(dataset, optionsFor(part, opts)));
      return combineLiveQueries(lives, (pages): Page<unknown> => {
        // A part held back holds the union back: the other parts' rows are not the whole of it.
        const unavailable = pages.find((page) => page.unavailable)?.unavailable;
        if (unavailable) return { results: [], unavailable };
        return {
          results: combine(
            pages.map((page) => page.results),
            opts,
          ),
          ...(pages.some((page) => page.hasMore) && { hasMore: true }),
        };
      });
    },

    async findAll(dataset, opts, ctl) {
      refuseOffset(opts);
      const settled = await Promise.allSettled(
        parts.map((part) => part.Model.findAll(dataset, optionsFor(part, opts), ctl)),
      );
      const failed = settled.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
      // By name: `RulesUnavailable` is declared by `@we/entities`, which depends on this package.
      const held = failed.find((result) => (result.reason as { name?: unknown } | null)?.name === 'RulesUnavailable');
      if (held) throw held.reason;
      if (failed.length && failed.length === settled.length) throw failed[0].reason;
      return combine(
        settled.map((result) => (result.status === 'fulfilled' ? result.value : [])),
        opts,
      );
    },
  };
}

/** The read one entity of a union is sent: the union's, less what it cannot answer. */
function optionsFor(part: UnionPart, opts: QueryOptions): QueryOptions {
  if (part.options) return part.options;
  return withIncludesOf(opts, part.relations);
}

/**
 * A read less the `include` keys, and `$` projections, over relations an entity does not declare —
 * which is what a native union does with them, and what keeps one kind that cannot answer a count
 * from taking every kind off the list.
 */
export function withIncludesOf<T extends { include?: Record<string, unknown> }>(
  read: T,
  relations: ReadonlySet<string>,
): T {
  if (!read.include) return read;
  const include = Object.fromEntries(
    Object.entries(read.include).filter(([key, spec]) => {
      const from = key.startsWith('$') ? (spec as { from?: unknown } | null)?.from : key;
      return typeof from !== 'string' || relations.has(from);
    }),
  );
  const { include: _include, ...rest } = read;
  return (Object.keys(include).length ? { ...rest, include } : rest) as T;
}
