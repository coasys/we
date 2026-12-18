/**
 * The query IR's structural validation: zod schemas over the types in `@we/query`.
 *
 * Kept here rather than in `@we/query` so that package has no runtime dependencies (the graph
 * protocol imports its types, and erases at build time). The types are written by hand, not inferred
 * from these schemas, so the two are held together by `queryIRSchema.test.ts`.
 */
import type { Filter, IncludeMap, IncludeSpec, QueryIR } from '@we/query';
import { z } from 'zod';

/*
  Zod's object parser JIT-compiles a fast path with `new Function`, and probes for it with a
  `new Function('')` in a try/catch. Electron's production CSP grants no 'unsafe-eval' (see
  `contentSecurityPolicy` in apps/we-electron/electron/navigationPolicy.js), so the probe throws —
  caught, and Zod falls back to the interpreted parser, so nothing misbehaves — but Chromium
  reports the violation to the console regardless of the catch. A "Refused to evaluate a string as
  JavaScript" that nobody can act on costs more than the parse speed it buys, and the fast path was
  already unreachable under that CSP.

  `jitless` skips the probe entirely. It must run before the first `z.object()` in this module,
  which is when the probe fires — hence here rather than in an entry point, whose body executes
  after every import has already been evaluated.
*/
z.config({ jitless: true });

// ─── Zod schema (structural validation) ─────────────────────────────────────────

const op = z.enum(['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'in', 'nin', 'contains', 'startsWith', 'endsWith', 'exists']);
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const filterSchema: z.ZodType<Filter> = z.lazy(() =>
  z.union([
    z.object({
      field: z.string(),
      op,
      value: z.union([scalar, z.array(scalar)]),
      caseSensitive: z.boolean().optional(),
    }),
    z.object({ and: z.array(filterSchema) }),
    z.object({ or: z.array(filterSchema) }),
    z.object({ not: filterSchema }),
    z.object({ rel: z.string(), op: z.enum(['exists', 'some', 'none']), where: filterSchema.optional() }),
  ]),
);

const sortKeySchema = z.object({
  by: z.string(),
  dir: z.enum(['asc', 'desc']),
  nulls: z.enum(['first', 'last']).optional(),
});

const pageSchema = z.union([
  z.object({ limit: z.number(), offset: z.number().optional() }),
  z.object({ limit: z.number(), after: z.string().optional() }),
]);

const includeSpecSchema: z.ZodType<IncludeSpec> = z.lazy(() =>
  z.object({
    over: z.string().optional(),
    filter: filterSchema.optional(),
    sort: z.array(sortKeySchema).optional(),
    page: pageSchema.optional(),
    select: z.array(z.string()).optional(),
    include: includeMapSchema.optional(),
    aggregate: z.array(aggregationSchema).optional(),
    first: z.boolean().optional(),
  }),
);
const includeMapSchema: z.ZodType<IncludeMap> = z.lazy(() =>
  z.record(z.string(), z.union([includeSpecSchema, z.literal(true)])),
);

const aggregationSchema = z.object({
  as: z.string(),
  over: z.string(),
  fn: z.enum(['count', 'sum', 'min', 'max', 'avg']),
  field: z.string().optional(),
  filter: filterSchema.optional(),
  transitive: z.boolean().optional(),
});

const scopeSchema = z.object({
  via: z.string(),
  anchorId: z.union([z.string(), z.number(), z.array(z.union([z.string(), z.number()]))]),
  anchor: z.string().optional(),
  transitive: z.boolean().optional(),
  direction: z.enum(['out', 'in']).optional(),
  limitPerAnchor: z.number().int().positive().optional(),
  levels: z.array(z.number().int().positive()).optional(),
});

export const queryIRSchema: z.ZodType<QueryIR> = z.object({
  irVersion: z.literal(1),
  entity: z.string(),
  filter: filterSchema.optional(),
  sort: z.array(sortKeySchema).optional(),
  page: pageSchema.optional(),
  select: z.array(z.string()).optional(),
  include: includeMapSchema.optional(),
  aggregate: z.array(aggregationSchema).optional(),
  scope: scopeSchema.optional(),
  live: z.boolean().optional(),
});

export interface IRError {
  path: string;
  message: string;
}

/** Structural validation of a query IR (shape only; entity/field resolution is a separate pass). */
export function validateQueryIR(input: unknown): { valid: true; query: QueryIR } | { valid: false; errors: IRError[] } {
  const parsed = queryIRSchema.safeParse(input);
  if (parsed.success) return { valid: true, query: parsed.data };
  return {
    valid: false,
    errors: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
  };
}
