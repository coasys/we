/**
 * What a backend says about the queries it can answer, and the shape it answers them in.
 *
 * Declared here, beside the IR and the planner, so routing a query (`routeQuery`) needs nothing from
 * the backend contract. `@we/backend-shared` re-exports both, and its model handles take `QueryOptions`.
 */
import type { AdapterCapabilities, QueryPlan } from './queryCapabilities';
import type { QueryIR } from './queryIR';

/**
 * Query options passed through to a model handle — the flat dialect (opaque `where`/`order`/
 * `include`), as the adapter's `lower` produces it from the IR.
 */
export interface QueryOptions {
  where?: Record<string, unknown>;
  order?: Record<string, 'asc' | 'desc'>;
  limit?: number;
  offset?: number;
  include?: Record<string, unknown>;
  [k: string]: unknown;
}

/**
 * The query-execution port an adapter implements to run a `QueryIR` on its backend.
 *
 * `compileQuery` (DSL→IR), `irToFlatQuery` (IR→flat options), and `executeQueryIR` (the reference
 * engine) are shared building blocks in this package. A `QueryAdapter` *composes* them with its
 * backend's capability profile and quirks, so the renderer routes every query through the port and
 * never hardcodes a backend.
 */
export interface QueryAdapter {
  /** What this backend does natively — drives {@link QueryAdapter.plan}. */
  capabilities: AdapterCapabilities;
  /**
   * Classify an IR for this backend: which features push down natively vs need the compute-up
   * fallback. Beyond `planQuery(ir, capabilities)`, an adapter folds in its own conditional
   * degradations — a sort that only pushes down beside a `limit`, say — that no capability
   * boolean can express.
   */
  plan(ir: QueryIR): QueryPlan;
  /**
   * Lower a fully-native IR to the flat query options this backend's model handle consumes
   * (`EntityClass`, in `@we/backend-shared`).
   */
  lower(ir: QueryIR): QueryOptions;
}
