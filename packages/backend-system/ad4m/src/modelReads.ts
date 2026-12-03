/**
 * The reads of the model classes, answered by the SPARQL read.
 *
 * WE calls `findAll`, `findOne`, `count` and `query` on its model classes through `@we/entities`, and
 * the SDK calls the same read from `get()` and from `save()`. All of these end in two statics of
 * `Ad4mModel`: `executeModelQuery` for a read and `query` for a live read. This file replaces the two
 * with the SPARQL reader, so no WE class asks ADAM's model query.
 *
 * The classes of the SDK keep the model query. The flow classes are examples: ADAM computes the state
 * of a flow run for each agent, and that state is not in the links.
 *
 * A query that the reader cannot answer fails with a `SparqlRefusal`. `page`, `findAllOf` and
 * `queryOf` also fail. WE does not call them, and the reader has no cursor.
 */
import * as sdk from '@coasys/ad4m';

import { findEntities, findIds, type ReadPerspective, watchEntities } from './sparqlRead';
import { refuse } from './sparqlText';

type Query = Record<string, unknown>;

const PATCHED = Symbol.for('we.ad4m.modelReads');

/** `properties`, the model class's word for `select`, at this level and in each include. */
function selected(spec: Query): Query {
  const { properties, include, polymorphic: _declaredOnTheRelation, ...rest } = spec;
  return {
    ...rest,
    ...(properties === undefined ? {} : { select: properties }),
    ...(include === undefined
      ? {}
      : {
          include: Object.fromEntries(
            Object.entries(include as Query).map(([key, value]) => [
              key,
              value && typeof value === 'object' ? selected(value as Query) : value,
            ]),
          ),
        }),
  };
}

/** A query of a model static, in the terms of the reader. */
function readerOptions(model: typeof sdk.Ad4mModel, query: Query): { options: Query; count: boolean } {
  if (query.after !== undefined) refuse('a page cursor');
  // The reader always computes the getters, so `deepQuery` changes nothing.
  const { count, deepQuery: _always, ...rest } = sdk.Ad4mModel.withIncludeAll([model], query) as Query;
  return { options: selected(rest), count: count === true };
}

/** The class that a static was called on. `this` can be the stand-in of `@we/entities`. */
const classOf = (self: unknown): typeof sdk.Ad4mModel =>
  (self as { prototype: { constructor: typeof sdk.Ad4mModel } }).prototype.constructor;

type Static = (this: unknown, ...args: unknown[]) => unknown;

/** The model classes that the SDK itself declares. */
function sdkClasses(): Set<unknown> {
  const base = sdk.Ad4mModel;
  return new Set(
    Object.values(sdk as Record<string, unknown>).filter(
      (value) => value === base || (typeof value === 'function' && value.prototype instanceof base),
    ),
  );
}

export function installSparqlReads(model: typeof sdk.Ad4mModel): void {
  const target = model as unknown as Record<string | symbol, unknown>;
  if (target[PATCHED]) return;
  target[PATCHED] = true;
  const kept = sdkClasses().add(model);

  /** Replace a static for every class that is not the SDK's own. */
  const replace = (name: string, read: (cls: typeof sdk.Ad4mModel, args: unknown[]) => unknown) => {
    const original = target[name] as Static | undefined;
    if (typeof original !== 'function') return;
    target[name] = function sparqlStatic(this: unknown, ...args: unknown[]) {
      const cls = classOf(this);
      return kept.has(cls) ? original.apply(this, args) : read(cls, args);
    };
  };

  replace('executeModelQuery', async (cls, [perspective, query = {}, className, call]) => {
    if (typeof className === 'string') refuse('a read by class name');
    const dataset = perspective as ReadPerspective;
    const models = [cls];
    const { options, count } = readerOptions(cls, query as Query);
    const [results, matching] = await Promise.all([
      options.limit === 0 ? [] : findEntities(models, dataset, options, call as { signal?: AbortSignal } | undefined),
      // The count is of all the matches, whatever page the read asks.
      count ? findIds(models, dataset, { ...options, limit: undefined, offset: undefined, order: undefined }) : [],
    ]);
    return { results, ...(count ? { totalCount: matching.length } : {}) };
  });

  replace('query', (cls, [perspective, query = {}, live]) => {
    if ((live as { className?: string } | undefined)?.className !== undefined) refuse('a read by class name');
    const { options, count } = readerOptions(cls, query as Query);
    if (count) refuse('a live count');
    return watchEntities([cls], perspective as ReadPerspective, options);
  });

  for (const name of ['page', 'findAllOf', 'queryOf']) replace(name, () => refuse(`Ad4mModel.${name}`));
}
