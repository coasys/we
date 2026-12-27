/**
 * The query language: what a query is, how it compiles, what a backend says it can answer, and how
 * one is routed to it — with no backend in sight.
 *
 * WE's implementation of the query semantics specified in `docs/spec/query/`. Everything
 * here is neutral and has no runtime dependencies, so whatever describes a read — a template, a graph
 * seed, a store, an agent tool — can depend on it without depending on the backend contract.
 * `@we/backend-shared` re-exports all of it, beside the parts that need a backend: the model handle
 * (`EntityClass`), the union over handles (`unionByFanOut`), the manifest and the IR's zod schemas.
 */

export type {
  QueryIR,
  Filter,
  Op,
  Scalar,
  SortKey,
  Page,
  IncludeSpec,
  IncludeMap,
  Aggregation,
  Scope,
} from './queryIR';
export { compileQuery, irToFlatQuery } from './queryCompiler';
export type { FlatQuery, Query, CompileResult } from './queryCompiler';
export { queryProblems } from './queryProblems';
export type { QueryProblem, QueryProblemOptions } from './queryProblems';
export { planQuery } from './queryCapabilities';
export type { AdapterCapabilities, AggregateFn, Disposition, CapabilityGap, QueryPlan } from './queryCapabilities';
export type { QueryAdapter, QueryOptions } from './queryAdapter';
export { routeQuery } from './queryRouting';
export type { QueryDiagnostic, QueryRouting } from './queryRouting';
export { combineDatasetRows, combineEntityRows, DATASET_KEY, entityNamesOf } from './entityRows';
export type { DatasetRows, EntityRows } from './entityRows';
export { RECORD_TYPE_KEY, recordTypeOf } from './recordType';
export { compareValue, filterMatches, isAbsent, matchesWhere } from './whereMatch';
export { rangeCompare, isRangeOp, RANGE_OPS } from './rangeCompare';
export type { RangeOp } from './rangeCompare';
export { executeQueryIR } from './queryEngine';
export type { Row, InMemoryDataset, InMemoryRelation } from './queryEngine';
export { combineLiveQueries, createLiveQuery, createLiveView, mapLiveQuery } from './liveQuery';
export { canonicalJson } from './canonicalJson';
export type { LiveQuery, Page as LivePage, Snapshot } from './liveQuery';
