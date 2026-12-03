/**
 * The query IR — a backend-neutral, specified, versioned description of the data a template needs.
 * It is what a `$query` resolves to (bindings — `local.x`, a store path in an expression — are evaluated *above* this, so
 * the IR only ever holds concrete values), and what a backend adapter compiles to its native query.
 *
 * One grammar: this is both what an author writes and what an adapter consumes (bindings resolved).
 * Defined against an `EntityManifest` (`@we/backend-shared`): the entity, field and relation names
 * here are expected to resolve there, a cross-check made by a separate pass. The structural (zod)
 * validation lives there too, as `queryIRSchema.ts`, so this package has no runtime dependencies.
 */

// ─── Filter ────────────────────────────────────────────────────────────────────

export type Op =
  'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'in' | 'nin' | 'contains' | 'startsWith' | 'endsWith' | 'exists';

export type Scalar = string | number | boolean | null;

/** A boolean expression tree. Leaves compare a field; combinators nest; `rel` scopes to a relation. */
export type Filter =
  | { field: string; op: Op; value: Scalar | Scalar[]; caseSensitive?: boolean }
  | { and: Filter[] }
  | { or: Filter[] }
  | { not: Filter }
  | { rel: string; op: 'exists' | 'some' | 'none'; where?: Filter };

// ─── Sort / Page / Include / Aggregate ──────────────────────────────────────────

export interface SortKey {
  /** A property name, `id`, an aggregate alias, or a dotted path through to-one relations. */
  by: string;
  dir: 'asc' | 'desc';
  nulls?: 'first' | 'last';
}

export type Page = { limit: number; offset?: number } | { limit: number; after?: string };

export interface IncludeSpec {
  /**
   * Source relation, when the map key is an *alias* rather than a relation name — the instance-
   * returning sibling of an `Aggregation` (both "project over" a relation). Absent = the key itself
   * IS the relation name (plain hydration). Lets the same relation appear under several aliases
   * (e.g. `$myLike` filtered to the current agent, alongside a `$likeCount` aggregate over `signals`).
   */
  over?: string;
  filter?: Filter;
  sort?: SortKey[];
  page?: Page;
  select?: string[];
  include?: IncludeMap;
  /**
   * Counts on each included record, exactly as `QueryIR.aggregate` puts them on each result row —
   * "these posts, and each one's comment count". Without it the number needed a second read of the
   * included records, or was not shown.
   */
  aggregate?: Aggregation[];
  /** Unwrap a to-many relation to a single `object | null`. */
  first?: boolean;
}
export type IncludeMap = Record<string, IncludeSpec | true>;

/**
 * Drill-down: restrict the result set to entities reached from a fixed anchor instance by traversing
 * one of the anchor's relations — the neutral form of a master-detail "children of X" query. Kept
 * grammar-neutral about hierarchy (the relation name carries that where it's real); implicitly ANDed
 * with `filter`.
 */
export interface Scope {
  /** Relation on the anchor entity whose targets are this query's `entity` (inbound traversal). */
  via: string;
  /**
   * The anchor instance's id, or several of them.
   *
   * A list asks the same question of every anchor at once, which is what keeps one level of a tree
   * to one round trip — and, under `live`, to one subscription — instead of one per parent. Twenty
   * comments asked for their replies separately is twenty of each.
   */
  anchorId: string | number | Array<string | number>;
  /** Optional anchor entity type — when present, enables manifest validation of `via`. */
  anchor?: string;
  /**
   * Follow `via` as far as it goes rather than one step — every descendant, not every child.
   *
   * The result is flat and says nothing about the shape it came from: a backend walking a path
   * reports which rows are under the anchor and not where any of them sits. Rebuilding a tree needs
   * the inverse relation included alongside, so each row names its own parent.
   */
  transitive?: boolean;
  /**
   * `'out'` (the default) reads `anchor --via--> result`. `'in'` reads `result --via--> anchor`:
   * searching among the things that point *at* the anchor, which `include` of an inverse relation
   * cannot do because it only hydrates for rows already in hand.
   */
  direction?: 'out' | 'in';
  /**
   * Keep at most this many results per anchor — "the top five replies under each of these twenty".
   *
   * Distinct from `page.limit`, which caps the whole result: a limit of 100 across twenty anchors
   * can legitimately return all 100 from one of them. Pair it with `sort`, or "top" means whichever
   * the backend happened to return first.
   */
  limitPerAnchor?: number;
  /**
   * Walk `via` level by level, keeping this many results per anchor at each depth — `[10, 5, 3]` is
   * "ten replies, five under each of those, three under each of *those*".
   *
   * One request, whatever the depth: a backend that supports this does the walk itself, so the
   * levels cost it local queries rather than costing the caller round trips. Driven from the client
   * instead, each level is a hop and the tree assembles itself on screen a level at a time.
   *
   * Results are flat and breadth-first, as with `transitive` — include the inverse relation to
   * rebuild the tree. Not combinable with `transitive`, which is the same walk unbounded, and not
   * expressible with `limitPerAnchor`, which has a single group when the walk starts from one
   * anchor and so caps the total rather than the breadth at each depth.
   */
  levels?: number[];
}

export interface Aggregation {
  /** Alias — becomes a field on each result row and is referenceable in `sort.by`. */
  as: string;
  /** Relation to aggregate across. */
  over: string;
  fn: 'count' | 'sum' | 'min' | 'max' | 'avg';
  /** Required for sum/min/max/avg (a property on the related entity). */
  field?: string;
  /** Filter the related set before aggregating. */
  filter?: Filter;
  /**
   * Aggregate over everything reachable through `over`, not just one step.
   *
   * What "42 replies" on a collapsed branch means: a reader takes it for the conversation below,
   * and the direct-child count says 3. A backend that walks the relation as a path answers this in
   * the read it is already making, grouped per row, so it costs no extra round trip.
   *
   * Needs `boundedTraversal.transitive`. Where a backend lacks it the aggregate is refused rather
   * than answered one level deep, since a plausible wrong number is worse than a missing one.
   */
  transitive?: boolean;
}

// ─── Query ───────────────────────────────────────────────────────────────────────

export interface QueryIR {
  irVersion: 1;
  /** Root entity type — same noun as the manifest's `entities` keys. */
  entity: string;
  filter?: Filter;
  /** Ordered; first key is primary. */
  sort?: SortKey[];
  page?: Page;
  /** The fields each row carries — properties, and relations as their target ids; omit = all. */
  select?: string[];
  include?: IncludeMap;
  aggregate?: Aggregation[];
  /** Drill-down from a fixed anchor instance (master-detail); ANDed with `filter`. */
  scope?: Scope;
  /** Subscription vs one-shot. */
  live?: boolean;
}
