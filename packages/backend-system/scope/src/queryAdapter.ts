/**
 * The scope backend's QueryAdapter. Reads run through the shared engine (`executeQueryIR` over
 * hydrated tables), so the capability profile is the in-memory adapter's exactly: anything that
 * engine evaluates is native here. Lowering is the flat `$query` dialect — `scope` is carried
 * through unchanged, since the entity classes re-compile it into the same IR on the other side.
 */
import { type AdapterCapabilities, irToFlatQuery, planQuery, type QueryAdapter, type QueryIR } from '@we/query';

export const scopeCapabilities: AdapterCapabilities = {
  operators: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'contains', 'startsWith', 'endsWith', 'exists'],
  booleanCombinators: true,
  relationFilters: true,
  scope: true,
  boundedTraversal: { multiAnchor: true, transitive: true, inbound: true, perAnchorLimit: true, levelWalk: true },
  include: { supported: true },
  aggregate: ['count'],
  sort: { multiKey: true, byRelationPath: true, byAggregate: true },
  pagination: ['offset'],
  live: 'push',
};

export const scopeQueryAdapter: QueryAdapter = {
  capabilities: scopeCapabilities,
  plan: (ir: QueryIR) => planQuery(ir, scopeCapabilities),
  lower: (ir: QueryIR) => {
    const { scope, ...rest } = ir;
    const { entity: _entity, ...opts } = irToFlatQuery(rest);
    void _entity;
    return scope ? { ...opts, scope } : opts;
  },
};
