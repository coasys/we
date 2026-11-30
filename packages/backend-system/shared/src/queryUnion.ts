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
 * read in which some entities fail answers with the rest, and fails only when all of them do.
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
      return combineLiveQueries(lives, (pages) => ({
        results: combine(
          pages.map((page) => page.results),
          opts,
        ),
      }));
    },

    async findAll(dataset, opts, ctl) {
      refuseOffset(opts);
      const settled = await Promise.allSettled(
        parts.map((part) => part.Model.findAll(dataset, optionsFor(part, opts), ctl)),
      );
      const failed = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (failed && settled.every((result) => result.status === 'rejected')) throw failed.reason;
      return combine(
        settled.map((result) => (result.status === 'fulfilled' ? result.value : [])),
        opts,
      );
    },
  };
}

/** The read one entity of a union is sent: the union's, less what it cannot answer. */
function optionsFor(part: UnionPart, opts: QueryOptions): QueryOptions {
  if (!opts.include) return opts;
  const include = Object.fromEntries(
    Object.entries(opts.include).filter(([key, spec]) => {
      const from = key.startsWith('$') ? (spec as { from?: unknown } | null)?.from : key;
      return typeof from !== 'string' || part.relations.has(from);
    }),
  );
  const { include: _include, ...rest } = opts;
  return Object.keys(include).length ? { ...rest, include } : rest;
}
