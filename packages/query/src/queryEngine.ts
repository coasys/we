/**
 * A reference `QueryIR` execution engine over in-memory rows — the compute-up toolkit that runs a
 * query the way a backend without a native engine would (filter / sort / paginate / hydrate relations
 * / aggregate, all in JS). It proves the IR is executable end-to-end, and doubles as the fallback a
 * weak adapter uses for features it can't push down.
 *
 * Pure and framework-agnostic. Operates on plain rows plus a relation map (target + cardinality +
 * foreign key) — the minimal shape any in-memory dataset can provide.
 */
import type { Aggregation, Filter, IncludeMap, QueryIR, Scope, SortKey } from './queryIR';
import { RECORD_TYPE_KEY } from './recordType';
import { filterMatches } from './whereMatch';

export type Row = Record<string, unknown> & { id: string | number };

export interface InMemoryRelation {
  target: string;
  cardinality: 'one' | 'many';
  /** hasOne: fk on this row → target.id. hasMany: fk on target rows → this row.id. */
  foreignKey: string;
  /**
   * The members are in an order somebody chose — see `RelationSchema.ordered`.
   *
   * Membership still comes from the foreign key; this only says that when the parent row carries an
   * id list for the relation, that list decides the sequence. Two facts rather than one, which is
   * what lets a member with no entry in the list still be a member.
   */
  ordered?: boolean;
}

export interface InMemoryDataset {
  tables: Record<string, Row[]>;
  relations?: Record<string, Record<string, InMemoryRelation>>;
}

// ─── relations ──────────────────────────────────────────────────────────────────

function relatedRows(
  row: Row,
  entity: string,
  relName: string,
  data: InMemoryDataset,
): { rows: Row[]; rel: InMemoryRelation } | undefined {
  const rel = data.relations?.[entity]?.[relName];
  if (!rel) return undefined;
  // An untyped relation names no target table, which is not the same as having no targets: it means
  // "of any type". A collection holding text, images and embeds is exactly that, and reading it as
  // an empty table made every cover-image projection resolve to null — so a media grid, which drops
  // posts with no image rather than showing blank tiles, rendered as nothing at all.
  // A polymorphic read has to say what each member turned out to be, under the key the record
  // contract names — a consumer holding a mixed bag can do nothing with it otherwise. Free here,
  // where a row's class is simply the table it is in; the structural classification that makes this
  // hard elsewhere has no counterpart.
  const targetRows = rel.target
    ? (data.tables[rel.target] ?? [])
    : Object.entries(data.tables).flatMap(([entity, rows]) =>
        rows.map((r) => (r[RECORD_TYPE_KEY] ? r : { ...r, [RECORD_TYPE_KEY]: entity })),
      );
  const members = listed(row, relName);
  const rows =
    rel.cardinality === 'one'
      ? targetRows.filter((r) => r.id === row[rel.foreignKey])
      : targetRows.filter((r) => r[rel.foreignKey] === row.id || members.has(r.id));
  return { rows: rel.ordered ? inDeclaredOrder(rows, row[relName]) : rows, rel };
}

/**
 * The ids a row lists under a to-many relation of its own. A member's key names one holder, so a
 * record two rows list (the same person on two projects) is a member of the second only here.
 */
function listed(row: Row, relName: string): ReadonlySet<unknown> {
  const ids = row[relName];
  return new Set(Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []);
}

/**
 * Put a collection's members in the sequence its parent recorded.
 *
 * The parent row holds the ids in the order they were assigned. An id in the list whose record is
 * gone is inert, and a member the list
 * does not mention is not dropped — it goes to the end, keeping its existing relative position,
 * which is the same answer an unordered read would have given for it.
 *
 * So a collection whose order has never been written reads exactly as it does today, and one whose
 * order is partial reads as "the part somebody arranged, then the rest".
 */
function inDeclaredOrder(rows: Row[], order: unknown): Row[] {
  if (!Array.isArray(order) || !order.length) return rows;
  const position = new Map(order.map((id, i) => [id, i]));
  // Compared rather than subtracted: an unlisted member's position is "after everything listed",
  // and `Infinity - Infinity` is NaN, which would make the comparator incoherent for the very case
  // this has to get right — two members that the order says nothing about. Sort is stable, so
  // returning 0 for that pair is what keeps their existing relative order.
  const at = (r: Row) => position.get(r.id) ?? Number.POSITIVE_INFINITY;
  return [...rows].sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1));
}

// ─── filter ─────────────────────────────────────────────────────────────────────

function matchesFilter(row: Row, filter: Filter, entity: string, data: InMemoryDataset): boolean {
  return filterMatches(
    filter,
    (field) => row[field],
    (rel, op, where) => {
      const resolved = relatedRows(row, entity, rel, data);
      if (!resolved) return false;
      const matched = where
        ? resolved.rows.filter((r) => matchesFilter(r, where, resolved.rel.target, data))
        : resolved.rows;
      return op === 'none' ? matched.length === 0 : matched.length > 0;
    },
  );
}

// ─── sort ───────────────────────────────────────────────────────────────────────

/** Resolve a sort `by` to a comparable value for a row (aggregate alias already attached; to-one path walked). */
function sortValue(row: Row, by: string, entity: string, data: InMemoryDataset): unknown {
  if (!by.includes('.')) return row[by];
  const segments = by.split('.');
  let current: Row | undefined = row;
  let currentEntity = entity;
  for (let i = 0; i < segments.length - 1 && current; i++) {
    const resolved = relatedRows(current, currentEntity, segments[i], data);
    current = resolved?.rows[0];
    currentEntity = resolved?.rel.target ?? currentEntity;
  }
  return current?.[segments[segments.length - 1]];
}

function applySort(rows: Row[], sort: SortKey[], entity: string, data: InMemoryDataset): Row[] {
  return [...rows].sort((a, b) => {
    for (const key of sort) {
      const av = sortValue(a, key.by, entity, data);
      const bv = sortValue(b, key.by, entity, data);
      if (av == null && bv == null) continue;
      if (av == null) return key.nulls === 'first' ? -1 : 1;
      if (bv == null) return key.nulls === 'first' ? 1 : -1;
      if (av === bv) continue;
      const cmp = (av as number) < (bv as number) ? -1 : 1;
      return key.dir === 'desc' ? -cmp : cmp;
    }
    return 0;
  });
}

// ─── aggregate ──────────────────────────────────────────────────────────────────

function computeAggregate(row: Row, entity: string, agg: Aggregation, data: InMemoryDataset): number {
  const resolved = relatedRows(row, entity, agg.over, data);
  if (!resolved) return 0;
  const members = agg.transitive ? reachable(resolved.rows, resolved.rel.target, agg.over, data) : resolved.rows;
  const set = agg.filter ? members.filter((r) => matchesFilter(r, agg.filter!, resolved.rel.target, data)) : members;
  if (agg.fn === 'count') return set.length;
  const values = set.map((r) => Number(r[agg.field!])).filter((n) => !Number.isNaN(n));
  if (values.length === 0) return 0;
  switch (agg.fn) {
    case 'sum':
      return values.reduce((s, n) => s + n, 0);
    case 'min':
      return Math.min(...values);
    case 'max':
      return Math.max(...values);
    case 'avg':
      return values.reduce((s, n) => s + n, 0) / values.length;
    default:
      return 0;
  }
}

/**
 * Everything reached from `first` along `relation` at any depth, `first` included: what a transitive
 * count counts. A record reached two ways counts once, and the visited set is what stops a cycle.
 * Answering with the first step alone would be a plausible wrong number.
 */
function reachable(first: Row[], entity: string, relation: string, data: InMemoryDataset): Row[] {
  const seen = new Set<string | number>();
  const out: Row[] = [];
  let frontier = first;
  while (frontier.length) {
    const next: Row[] = [];
    for (const r of frontier) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      out.push(r);
      next.push(...(relatedRows(r, entity, relation, data)?.rows ?? []));
    }
    frontier = next;
  }
  return out;
}

/**
 * An included record with its counts on it. A count over a relation the record's class does not
 * declare is left off rather than answered 0: under an untyped relation the members are of several
 * classes, and "this kind has no such relation" is not "nobody has responded".
 */
function withAggregates(row: Row, entity: string, aggregates: Aggregation[], data: InMemoryDataset): Row {
  const out: Row = { ...row };
  for (const agg of aggregates) {
    if (!data.relations?.[entity]?.[agg.over]) continue;
    out[agg.as] = computeAggregate(row, entity, agg, data);
  }
  return out;
}

// ─── scope (drill-down) ───────────────────────────────────────────────────────────

/** Restrict rows to those reached from `anchorId` via the anchor's `via` relation. */
function scopeRows(rows: Row[], entity: string, scope: Scope, data: InMemoryDataset, sort?: SortKey[]): Row[] {
  /*
    `direction: 'in'` reads the records whose `via` holds an anchor, so `via` is the result's own
    relation. Where it is a to-one, the result row holds the key, which is the shape an outward walk
    already reads: each row names its parent. Read it that way, walks and per-anchor limits included.
    It used to be looked up only as the anchor's relation, which the anchor's entity does not have, so
    "the books these people wrote" through `Book.writtenBy` answered with no books. The one case that
    covered `in` had an anchor of the same entity as the result.
  */
  const own = scope.direction === 'in' ? data.relations?.[entity]?.[scope.via] : undefined;
  const outward = scope.direction !== 'in' || own?.cardinality === 'one';

  // Prefer the declared anchor type; otherwise find a relation named `via` that targets this entity.
  let rel = own?.cardinality === 'one' ? own : scope.anchor ? data.relations?.[scope.anchor]?.[scope.via] : undefined;
  if (!rel) {
    for (const rels of Object.values(data.relations ?? {})) {
      const cand = rels[scope.via];
      if (cand && cand.target === entity) {
        rel = cand;
        break;
      }
    }
  }
  if (!rel) return []; // unresolvable drill-down → empty (fail closed, never silently return all rows)
  const fk = rel.foreignKey;

  // An empty anchor list is an answer, not an absence: "the children of none of these" is nothing.
  // Treating it as unscoped would return the whole entity, which is the failure worth being
  // deliberate about — it is the one that looks like data rather than like a bug.
  const anchors = (Array.isArray(scope.anchorId) ? scope.anchorId : [scope.anchorId]).map(String);
  const anchorSet = new Set(anchors);

  // `direction: 'in'` asks the opposite question: not "what does this anchor point at" but "what
  // points at it". A to-many relation is a key on the target row, so what points at an anchor is
  // whatever the anchor's own key names: read the anchors as rows, and follow their key outward.
  const parentOf = (r: Row) => String(r[fk]);
  const idOf = (r: Row) => String(r['id']);
  const pointingAtAnchors = !outward
    ? new Set((data.tables[rel.target] ?? []).filter((r) => anchorSet.has(idOf(r))).map(parentOf))
    : undefined;
  const matches = pointingAtAnchors
    ? (r: Row) => pointingAtAnchors.has(idOf(r))
    : (r: Row) => anchorSet.has(parentOf(r));

  // A to-many's members are also listed on the row holding them, which is what a record held by two
  // rows is read from: it has room for one key.
  const listedByAnchors =
    outward && rel !== own && scope.anchor && rel.cardinality === 'many'
      ? new Set(
          (data.tables[scope.anchor] ?? [])
            .filter((r) => anchorSet.has(idOf(r)))
            .flatMap((r) => [...listed(r, scope.via)]),
        )
      : undefined;

  let kept: Row[];
  if (outward && (scope.levels || scope.transitive)) {
    const reached = walk(rows, entity, scope, rel, anchorSet, data, sort);
    if (scope.levels) return reached;
    kept = reached;
  } else {
    kept = rows.filter((r) => matches(r) || (listedByAnchors?.has(r['id']) ?? false));
  }

  if (scope.limitPerAnchor === undefined) return kept;

  // Per-anchor, in the order the rows already carry: the query's order when it has one, since
  // `executeQueryIR` sorts before a bounded walk, and otherwise whichever order they are stored in.
  const takenPerAnchor = new Map<string, number>();
  return kept.filter((r) => {
    const key = outward ? parentOf(r) : idOf(r);
    const taken = takenPerAnchor.get(key) ?? 0;
    if (taken >= scope.limitPerAnchor!) return false;
    takenPerAnchor.set(key, taken + 1);
    return true;
  });
}

/**
 * The rows a walk of more than one step reaches, level by level from the anchors.
 *
 * It goes through every record on the way, whatever its type: a job in a section of a section is
 * below the outer one, though a query for jobs never answers with the section between them. So the
 * walk covers the whole dataset, following the relation each record's own type declares by that name,
 * and only the rows it kept are narrowed to what was asked for.
 *
 * `levels[depth]` bounds how many records, of any type, are kept under each record at that depth, and
 * ends the walk; without it the walk ends when nothing new appears. Both stop on a record already
 * seen, so a cycle terminates and a record reachable two ways is walked once.
 */
function walk(
  rows: Row[],
  entity: string,
  scope: Scope,
  first: InMemoryRelation,
  anchors: Set<string>,
  data: InMemoryDataset,
  sort?: SortKey[],
): Row[] {
  const inward = scope.direction === 'in';
  // A to-one's key is on the row holding it and a to-many's on the rows held, so a relation of the same
  // name kept the other way round from the first step's would be read backwards. It is not followed.
  const keyIn = (type: string) => {
    const relation = data.relations?.[type]?.[scope.via];
    return relation?.cardinality === first.cardinality ? relation.foreignKey : undefined;
  };
  const typeOf = new Map<Row, string>(rows.map((r) => [r, entity]));
  const own = new Set(rows.map((r) => String(r.id)));
  for (const [type, table] of Object.entries(data.tables)) {
    if (type !== entity) for (const r of table) if (!own.has(String(r.id))) typeOf.set(r, type);
  }
  // A bound keeps the first of the query's order, which is among every record it counts.
  const everything = scope.levels && sort ? applySort([...typeOf.keys()], sort, entity, data) : [...typeOf.keys()];

  const seen = new Set<string>();
  const kept: Row[] = [];
  // Each record the walk stands on, and the key its children name it under. Read inward, the key is
  // the pointing record's own instead.
  let frontier = new Map<string, string | undefined>([...anchors].map((id) => [id, first.foreignKey]));
  for (let depth = 0; frontier.size > 0 && depth < (scope.levels?.length ?? Infinity); depth++) {
    const perRecord = scope.levels?.[depth] ?? Infinity;
    const taken = new Map<string, number>();
    const next = new Map<string, string | undefined>();
    const keys = new Set(frontier.values());
    for (const r of everything) {
      const id = String(r.id);
      if (seen.has(id)) continue;
      const type = typeOf.get(r)!;
      for (const key of inward ? [keyIn(type)] : keys) {
        const held = key === undefined ? undefined : r[key];
        if (typeof held !== 'string' && typeof held !== 'number') continue;
        const parent = String(held);
        if (!frontier.has(parent) || (!inward && frontier.get(parent) !== key)) continue;
        const count = taken.get(parent) ?? 0;
        if (count >= perRecord) continue;
        taken.set(parent, count + 1);
        seen.add(id);
        if (type === entity) kept.push(r);
        next.set(id, keyIn(type));
        break;
      }
    }
    frontier = next;
  }
  return kept;
}

// ─── include ────────────────────────────────────────────────────────────────────

function hydrate(row: Row, entity: string, include: IncludeMap, data: InMemoryDataset): Row {
  const out: Row = { ...row };
  for (const [key, spec] of Object.entries(include)) {
    // Aliased include (`over`) resolves from that relation and attaches under the alias `key`.
    const relName = spec !== true && spec.over ? spec.over : key;
    const resolved = relatedRows(row, entity, relName, data);
    if (!resolved) {
      out[key] = resolved === undefined ? null : [];
      continue;
    }
    let rows = resolved.rows;
    if (spec !== true) {
      // Below an untyped relation each member is read as its own class, which is what decides the
      // relations its counts and includes can follow.
      const classOf = (r: Row) => {
        const type = r[RECORD_TYPE_KEY];
        return resolved.rel.target || (typeof type === 'string' ? type : '');
      };
      if (spec.filter) rows = rows.filter((r) => matchesFilter(r, spec.filter!, resolved.rel.target, data));
      // Before the sort, as at the top level, so the included records can be ordered by a count.
      if (spec.aggregate) rows = rows.map((r) => withAggregates(r, classOf(r), spec.aggregate!, data));
      if (spec.sort) rows = applySort(rows, spec.sort, resolved.rel.target, data);
      if (spec.page) {
        const offset = 'offset' in spec.page ? (spec.page.offset ?? 0) : 0;
        rows = rows.slice(offset, offset + spec.page.limit);
      }
      if (spec.include) rows = rows.map((r) => hydrate(r, classOf(r), spec.include!, data));
      if (spec.select) rows = rows.map((r) => selected(r, spec.select!, spec.aggregate, spec.include));
    }
    const asObject = resolved.rel.cardinality === 'one' || (spec !== true && spec.first === true);
    out[key] = asObject ? (rows[0] ?? null) : rows;
  }
  return out;
}

// ─── top level ──────────────────────────────────────────────────────────────────

/** Execute a QueryIR over an in-memory dataset. (Structure/manifest validity is a separate pass.) */
export function executeQueryIR(query: QueryIR, data: InMemoryDataset): Row[] {
  const entity = query.entity;
  let rows = (data.tables[entity] ?? []).slice();

  if (query.scope) {
    // A bounded walk keeps the first records of the order where it must drop some, so the order is
    // applied before the walk chooses; the sort below then orders what was kept.
    const bounded = query.scope.levels !== undefined || query.scope.limitPerAnchor !== undefined;
    if (bounded && query.sort) rows = applySort(rows, query.sort, entity, data);
    rows = scopeRows(rows, entity, query.scope, data, query.sort);
  }
  if (query.filter) rows = rows.filter((r) => matchesFilter(r, query.filter!, entity, data));

  for (const agg of query.aggregate ?? []) {
    rows = rows.map((r) => ({ ...r, [agg.as]: computeAggregate(r, entity, agg, data) }));
  }

  if (query.sort) rows = applySort(rows, query.sort, entity, data);

  if (query.page) {
    const offset = 'offset' in query.page ? (query.page.offset ?? 0) : 0;
    rows = rows.slice(offset, offset + query.page.limit);
  }

  if (query.include) rows = rows.map((r) => hydrate(r, entity, query.include!, data));

  // Scalar projection: keep only `id`, the selected props, and derived fields (aggregate aliases +
  // included relations, which `select` never strips). Cursor paging (`page.after`) is intentionally
  // not handled here — a stable cursor is adapter-specific and can't be minted in JS.
  if (query.select) rows = rows.map((r) => selected(r, query.select!, query.aggregate, query.include));

  return rows;
}

/**
 * A row narrowed to `id`, the selected fields and what the query derived on it (count aliases and
 * included relations, which `select` never strips), and the entity a polymorphic read named.
 */
function selected(row: Row, select: string[], aggregate?: Aggregation[], include?: IncludeMap): Row {
  const keep = new Set<string>([
    'id',
    RECORD_TYPE_KEY,
    ...select,
    ...(aggregate ?? []).map((a) => a.as),
    ...Object.keys(include ?? {}),
  ]);
  const out = {} as Row;
  for (const k of Object.keys(row)) if (keep.has(k)) out[k] = row[k];
  return out;
}
