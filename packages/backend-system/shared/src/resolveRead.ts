/**
 * A read, routed for its backend and paired with the handle that answers it.
 *
 * The step every reader of the backend shares before doing things its own way: a template renderer
 * pools subscriptions and toasts a refusal, the graph engine follows a read and shows a refusal in its
 * status strip. Everything before that — which model, compiled, planned and lowered — is the same for
 * both, and was not: the graph translated its reads into backend options by hand, skipped the step
 * that renames a field list into the backend's own name, and a large canvas read every field of every
 * record it held (we#615).
 *
 * Subscribing, pooling, cancelling and reporting stay with the caller: this answers with a handle and
 * the options to send it, or with why it cannot.
 */
import {
  createLiveQuery,
  entityNamesOf,
  type Query,
  type QueryAdapter,
  type QueryDiagnostic,
  type QueryOptions,
  routeQuery,
} from '@we/query';

import type { EntityClass } from './dataSource';
import { unionByFanOut, type UnionPart, withIncludesOf } from './queryUnion';

/** What a read is resolved against: a backend's query adapter and its model handles. */
export interface ReadSources {
  /** The backend's adapter; every read is planned and lowered by it. */
  adapter: QueryAdapter | undefined;
  /** The handle answering one entity. */
  model(entity: string): EntityClass | undefined;
  /** A handle answering several entities in one read, where the backend has one. */
  union?(entities: readonly string[]): EntityClass | undefined;
  /** The relations an entity declares: which of a read's `include` keys it can answer. */
  relations(entity: string): ReadonlySet<string>;
}

export type ResolvedRead =
  | { ok: true; Model: EntityClass; options: QueryOptions; diagnostics: QueryDiagnostic[] }
  | { ok: false; error: string; diagnostics: QueryDiagnostic[] };

/** The answer to a read over no entities: a template that computed its kinds and found none. */
const NOTHING: EntityClass = {
  query: () => createLiveQuery({ read: () => ({ results: [] }), watch: () => () => undefined }),
  findAll: () => Promise.resolve([]),
};

const refused = (error: string, diagnostics: QueryDiagnostic[] = []): ResolvedRead => ({
  ok: false,
  error,
  diagnostics,
});

/**
 * Route `query` for its backend and pick the handle that answers it.
 *
 * One entity is routed and read through its own handle. Several are each routed — planned per entity,
 * since what a backend can do differs by entity — and then:
 *
 * - **read as one** through the backend's native union where every entity's routed read came out the
 *   same, which is the case when nothing in it depends on the entity (no scope, or one from a named
 *   anchor outward): one read and one subscription;
 * - **otherwise asked entity by entity** and combined, each sent its own routed read with the
 *   `include` keys it cannot answer left out. An inbound scope is resolved through each entity's own
 *   relation, so one read cannot stand for all of them.
 *
 * As the query semantics say of a read over several entities: one that cannot be read counts as having
 * no rows, and the others still answer; `offset` is refused.
 */
export function resolveRead(query: Query, sources: ReadSources): ResolvedRead {
  const { entity, ...rest } = query;
  const asked = entityNamesOf(entity);
  if (!asked) return refused('The read names no entity.');
  const adapter = sources.adapter;
  if (!adapter) return refused(`No query adapter to route a read of ${asked.names.join(', ')} through.`);

  if (!asked.union) {
    const [name] = asked.names;
    const Model = sources.model(name);
    if (!Model) return refused(`There is no model for "${name}" here.`);
    const route = routeQuery({ ...rest, entity: name }, adapter);
    return route.ok ? { ok: true, Model, options: route.options, diagnostics: route.diagnostics } : route;
  }

  if (rest.offset != null) return refused('A read over several entities cannot take an offset.');
  if (!asked.names.length) return { ok: true, Model: NOTHING, options: {}, diagnostics: [] };

  const diagnostics: QueryDiagnostic[] = [];
  const routed: { entity: string; Model: EntityClass; options: QueryOptions }[] = [];
  for (const name of asked.names) {
    const Model = sources.model(name);
    const route = routeQuery({ ...rest, entity: name }, adapter);
    diagnostics.push(...route.diagnostics);
    if (!Model || !route.ok) {
      diagnostics.push({
        key: 'entity-unread',
        message: `"${name}" is left out of a read over several entities: ${Model ? (route as { error: string }).error : 'there is no model for it here.'}`,
      });
      continue;
    }
    routed.push({ entity: name, Model, options: route.options });
  }
  if (!routed.length) return refused(`None of ${asked.names.join(', ')} can be read.`, diagnostics);

  const [first] = routed;
  const alike = routed.every((part) => JSON.stringify(part.options) === JSON.stringify(first.options));
  const native = alike ? sources.union?.(routed.map((part) => part.entity)) : undefined;
  if (native) return { ok: true, Model: native, options: first.options, diagnostics };

  const parts: UnionPart[] = routed.map((part) => {
    const relations = sources.relations(part.entity);
    const own = routeQuery({ ...withIncludesOf(rest, relations), entity: part.entity }, adapter);
    return { entity: part.entity, Model: part.Model, relations, options: own.ok ? own.options : part.options };
  });
  // What the combined list is ordered and cut by; each part is sent its own routed read.
  const combined: QueryOptions = {
    ...(rest.order ? { order: rest.order } : {}),
    ...(rest.limit != null ? { limit: rest.limit } : {}),
  };
  return { ok: true, Model: unionByFanOut(parts), options: combined, diagnostics };
}
