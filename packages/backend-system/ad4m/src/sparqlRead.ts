/**
 * A read, compiled to plain SPARQL.
 *
 * ADAM keeps each link as a direct triple and a reifier that holds its author, time and proof
 * verdict. It keeps a type index for each class: `GRAPH <ad4m://derived/all> { ?s a <Class> }`.
 * With these two facts, WE's query can be asked of the perspective as standard SPARQL through
 * `perspective.querySparql`. No model query and no model class is needed for the read.
 *
 * Two queries answer one read:
 *
 * 1. The id query selects the instances: the class from the type index, the `where`, the `order`,
 *    the `limit` and the `offset`, and the `parent` (one step, or a property path for a walk).
 * 2. The hydration query reads the fields of those instances, with the author and time of each link
 *    from its reifier. An `include` of a relation is one more hydration query, for the targets.
 *
 * The compiler refuses a query that SPARQL cannot answer the same way as the model path does. A
 * refusal is a value (`reason`), not an error: the caller then reads through the model. The
 * refusals are listed in `docs/sparql-read.md`.
 *
 * Meaning of an absent value: it matches no comparison. This is what `compareValue` in `@we/query`
 * says, and every leaf below is wrapped in `COALESCE(..., false)` so that an unbound variable
 * cannot turn a `NOT` into an error.
 */
import {
  compileQuery,
  type EntityManifestEntry,
  type EntityManifestProperty,
  type Filter,
  type Scalar,
} from '@we/backend-shared';

import { toAd4mPredicate } from './containment';
import { GRAPH_ALL, ontology, RDF_JSON, RDF_REIFIES, RDF_TYPE, xsd } from './iris';

/** One row of a `querySparql` answer: each variable by name, with its lexical form. */
export type SparqlRow = Record<string, string | undefined>;

/** What the reader needs from a perspective. `PerspectiveProxy` has it. */
export interface SparqlPerspective {
  querySparql<T = SparqlRow[]>(query: string, options?: unknown): Promise<T>;
}

/** What the reader needs from the host. */
export interface SparqlReadContext {
  /** The entity entries of the perspective, with their storage predicates. */
  entries: () => EntityManifestEntry[];
  /**
   * Whether a field is filled by code (a getter, a filtered relation, a language lookup) and so has
   * no link to read. The model class knows it. The entry does not.
   */
  readsByCode: (entity: string, field: string) => boolean;
}

/** The result of a compile: the SPARQL and what it needs, or the reason it cannot be compiled. */
export type SparqlPlan = { ok: true; read: CompiledRead } | { ok: false; reason: string };

export interface CompiledRead {
  /** The id query. */
  ids: string;
  entry: EntityManifestEntry;
  /** The fields a row carries. */
  fields: Field[];
  /** The relations to include: field name, the entry they point to, and the fields of the target. */
  includes: Array<{ field: Field; entry: EntityManifestEntry; fields: Field[] }>;
}

interface Field {
  name: string;
  predicate: string;
  type: EntityManifestProperty['type'];
  relation: boolean;
  collection: boolean;
  reverse: boolean;
}

class Refusal extends Error {}

const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

// ── Terms ────────────────────────────────────────────────────────────────────────────────────────

const REIFIES = `<${RDF_REIFIES}>`;
const PROOF_VALID = `<${ontology('proofValid')}>`;
const TIMESTAMP = `<${ontology('timestamp')}>`;
const AUTHOR = `<${ontology('author')}>`;

/** An IRI term. An id that would need escaping is refused, so the query cannot be broken by its data. */
function iri(value: string): string {
  if (!value || /[\s<>"{}|\\^`]/.test(value)) return refuse(`"${value}" cannot be written as an IRI`);
  return `<${value}>`;
}

/** A string literal. */
function text(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}

/** A number literal. `1e21` and its kind are written as a double, so the lexical form stays valid. */
function number(value: number): string {
  if (!Number.isFinite(value)) return refuse('a number that is not finite');
  return Number.isInteger(value) && Math.abs(value) < 1e15 ? String(value) : `"${value}"^^<${xsd('double')}>`;
}

/**
 * A link that passes the default read guard: the triple, and its reifier with a valid proof.
 * `k` makes the variables of one link different from those of another.
 */
function link(subject: string, predicate: string, object: string, k: string): string {
  return (
    `${subject} <${predicate}> ${object} . ` +
    `?_r${k} ${REIFIES} <<( ${subject} <${predicate}> ${object} )>> . ` +
    `?_r${k} ${PROOF_VALID} ?_pv${k} . FILTER(?_pv${k} = "true")`
  );
}

// ── Fields ───────────────────────────────────────────────────────────────────────────────────────

function fieldOf(entry: EntityManifestEntry, name: string, ctx: SparqlReadContext): Field {
  const property = entry.properties.find((p) => p.name === name);
  if (!property) return refuse(`"${name}" is not a field of ${entry.name}`);
  if (!property.predicate) return refuse(`"${name}" has no predicate`);
  if (property.resolveLanguage) return refuse(`"${name}" is stored in a language`);
  if (ctx.readsByCode(entry.name, name)) return refuse(`"${name}" is filled by code`);
  const relation = property.isCollection || property.relatedEntity !== undefined || property.reverse === true;
  return {
    name,
    predicate: toAd4mPredicate(property.predicate),
    type: property.type,
    relation,
    collection: property.isCollection,
    reverse: property.reverse === true,
  };
}

function allFields(entry: EntityManifestEntry, ctx: SparqlReadContext, select?: string[]): Field[] {
  const names = select ?? entry.properties.map((p) => p.name);
  // A field named in `select` that the entry does not have is not an error: the model path drops it.
  return names
    .filter((n) => entry.properties.some((p) => p.name === n))
    .map((n) => {
      // The order of an ordered relation is kept by the model, so a read that returns it is not compiled.
      if (entry.properties.find((p) => p.name === n)?.ordered) refuse(`the ordered relation ${n}`);
      return fieldOf(entry, n, ctx);
    });
}

// ── The id query ─────────────────────────────────────────────────────────────────────────────────

const WHERE_KEYS = new Set(['where', 'order', 'limit', 'offset', 'include', 'properties', 'parent', 'subscribe']);

interface Parent {
  id?: string;
  ids?: string[];
  predicate?: string;
  transitive?: boolean;
  direction?: 'in';
  limitPerAnchor?: number;
  levels?: unknown;
}

class IdQuery {
  private readonly optionals = new Map<string, string>();
  private readonly aggregates: string[] = [];
  private counter = 0;

  constructor(
    private readonly entry: EntityManifestEntry,
    private readonly ctx: SparqlReadContext,
  ) {}

  /** The variable that holds a field's values, bound by an optional guarded link. */
  private bind(field: Field): string {
    const known = this.optionals.get(field.name);
    if (known) return known;
    const v = `?v${this.optionals.size}`;
    const k = `f${this.optionals.size}`;
    const pattern = field.reverse ? link(v, field.predicate, '?s', k) : link('?s', field.predicate, v, k);
    this.optionals.set(field.name, v);
    this.optionalPatterns.push(`OPTIONAL { ${pattern} }`);
    return v;
  }

  readonly optionalPatterns: string[] = [];

  private present(field: Field, v: string): string {
    return field.type === 'string' ? `(BOUND(${v}) && STR(${v}) != "")` : `BOUND(${v})`;
  }

  /** The value of a leaf as a SPARQL term, checked against the field's type. */
  private term(field: Field, value: Scalar): string {
    if (field.type === 'uri' || field.relation) {
      return typeof value === 'string' ? text(value) : refuse(`a ${typeof value} against the link ${field.name}`);
    }
    if (field.type === 'number' && typeof value === 'number') return number(value);
    if (field.type === 'boolean' && typeof value === 'boolean') return String(value);
    if (field.type === 'string' && typeof value === 'string') return text(value);
    return refuse(`a ${value === null ? 'null' : typeof value} against the ${field.type} ${field.name}`);
  }

  private operand(field: Field, v: string): string {
    return field.type === 'uri' || field.relation ? `STR(${v})` : v;
  }

  private leaf(filter: Extract<Filter, { field: string }>, negated: boolean): string {
    const { op, value } = filter;
    if (filter.field === 'id') {
      const values = Array.isArray(value) ? value : [value];
      const any = values.length
        ? values.map((x) => (typeof x === 'string' ? `?s = ${iri(x)}` : refuse('an id that is not text'))).join(' || ')
        : 'false';
      if (op === 'eq' || op === 'in') return `(${any})`;
      if (op === 'ne' || op === 'nin') return `(!(${any}))`;
      return refuse(`the operator ${op} on id`);
    }
    const field = fieldOf(this.entry, filter.field, this.ctx);
    // A field with many values matches on any one of them. That is wrong under a `not`, where it
    // would need to be "none of them", so it is refused there.
    if (field.collection && (negated || op === 'ne' || op === 'nin')) {
      return refuse(`a negated comparison on the collection ${field.name}`);
    }
    const v = this.bind(field);
    const subject = this.operand(field, v);
    const present = this.present(field, v);
    if (op === 'exists') return value === false ? `(!${present})` : `(${present})`;
    if (value === null) return refuse(`the operator ${op} with null`);
    const equal = (x: Scalar) => `COALESCE(${subject} = ${this.term(field, x)}, false)`;
    switch (op) {
      case 'eq':
        return `(${equal(value as Scalar)})`;
      case 'ne':
        return `(${present} && !${equal(value as Scalar)})`;
      case 'in':
      case 'nin': {
        if (!Array.isArray(value)) return refuse(`the operator ${op} needs a list`);
        const any = value.length ? value.map(equal).join(' || ') : 'false';
        return op === 'in' ? `(${any})` : `(${present} && !(${any}))`;
      }
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte': {
        const sign = { lt: '<', lte: '<=', gt: '>', gte: '>=' }[op];
        return `COALESCE(${subject} ${sign} ${this.term(field, value as Scalar)}, false)`;
      }
      case 'contains':
      case 'startsWith':
      case 'endsWith': {
        if (field.type !== 'string' || field.relation || typeof value !== 'string') {
          return refuse(`the text operator ${op} on ${field.name}`);
        }
        const fn = { contains: 'CONTAINS', startsWith: 'STRSTARTS', endsWith: 'STRENDS' }[op];
        const [a, b] =
          filter.caseSensitive === true ? [`STR(${v})`, text(value)] : [`LCASE(STR(${v}))`, text(value.toLowerCase())];
        return `COALESCE(${fn}(${a}, ${b}), false)`;
      }
      default:
        return refuse(`the operator ${String(op)}`);
    }
  }

  filter(filter: Filter, negated = false): string {
    if ('and' in filter)
      return filter.and.length ? `(${filter.and.map((f) => this.filter(f, negated)).join(' && ')})` : 'true';
    if ('or' in filter)
      return filter.or.length ? `(${filter.or.map((f) => this.filter(f, negated)).join(' || ')})` : 'false';
    if ('not' in filter) return `(!${this.filter(filter.not, !negated)})`;
    if ('rel' in filter) {
      if (filter.where) return refuse(`a ${filter.op} with a nested where`);
      const field = fieldOf(this.entry, filter.rel, this.ctx);
      if (!field.relation) return refuse(`${filter.rel} is not a relation`);
      const k = `x${this.counter++}`;
      const pattern = field.reverse
        ? link(`?_o${k}`, field.predicate, '?s', k)
        : link('?s', field.predicate, `?_o${k}`, k);
      return filter.op === 'none' ? `(NOT EXISTS { ${pattern} })` : `(EXISTS { ${pattern} })`;
    }
    return this.leaf(filter, negated);
  }

  /** The parent as patterns. A step keeps the guard. A walk is a property path, which cannot. */
  parent(parent: Parent): string {
    if (parent.limitPerAnchor !== undefined || parent.levels !== undefined) {
      return refuse('a per-anchor limit or a level walk');
    }
    if (!parent.predicate) return refuse('a parent that names no predicate');
    const anchors = parent.ids ?? (parent.id !== undefined ? [parent.id] : refuse('a parent with no id'));
    if (!anchors.length) return 'FILTER(false)';
    const values = `VALUES ?_a { ${anchors.map(iri).join(' ')} }`;
    const predicate = toAd4mPredicate(parent.predicate);
    const inbound = parent.direction === 'in';
    if (parent.transitive) {
      return `${values} ${inbound ? `?s <${predicate}>+ ?_a` : `?_a <${predicate}>+ ?s`} .`;
    }
    return `${values} ${inbound ? link('?s', predicate, '?_a', 'p') : link('?_a', predicate, '?s', 'p')}`;
  }

  /** A sort key as the aggregate that stands for it in a grouped query, and its direction. */
  order(by: string, dir: 'asc' | 'desc'): string {
    const best = dir === 'desc' ? 'MAX' : 'MIN';
    const sort = dir === 'desc' ? 'DESC' : 'ASC';
    if (by === 'id') return `${sort}(?s)`;
    if (by === 'createdAt' || by === 'updatedAt') {
      // The time of an instance is the time of its first (or last) link that passes the guard.
      const k = this.aggregates.length;
      this.optionalPatterns.push(
        `OPTIONAL { ?_rt ${REIFIES} <<( ?s ?_tp ?_to )>> . ?_rt ${TIMESTAMP} ?_t . ` +
          `?_rt ${PROOF_VALID} ?_tpv . FILTER(?_tpv = "true") }`,
      );
      const agg = `${by === 'createdAt' ? 'MIN' : 'MAX'}(?_t)`;
      const alias = `?k${k}`;
      this.aggregates.push(`(${agg} AS ${alias})`);
      return `ASC(IF(BOUND(${alias}), 0, 1)) ${sort}(${alias})`;
    }
    if (by.includes('.') || by.startsWith('$')) return refuse(`a sort by ${by}`);
    const field = fieldOf(this.entry, by, this.ctx);
    if (field.collection) return refuse(`a sort by the collection ${by}`);
    const v = this.bind(field);
    const alias = `?k${this.aggregates.length}`;
    this.aggregates.push(`(${best}(${v}) AS ${alias})`);
    return `ASC(IF(BOUND(${alias}), 0, 1)) ${sort}(${alias})`;
  }

  build(parts: { filter?: Filter; sort: Array<[string, 'asc' | 'desc']>; parent?: Parent; page: string }): string {
    const parent = parts.parent ? this.parent(parts.parent) : '';
    const test = parts.filter ? this.filter(parts.filter) : '';
    const order = parts.sort.map(([by, dir]) => this.order(by, dir));
    const where = [
      `GRAPH <${GRAPH_ALL}> { ?s <${RDF_TYPE}> ${iri(this.entry.targetClass)} }`,
      parent,
      ...this.optionalPatterns,
      test ? `FILTER(${test})` : '',
    ]
      .filter(Boolean)
      .join('\n  ');
    // The instance id breaks every tie, so a page is stable.
    return (
      `SELECT ?s ${this.aggregates.join(' ')} WHERE {\n  ${where}\n}\nGROUP BY ?s\n` +
      `ORDER BY ${[...order, 'ASC(?s)'].join(' ')}${parts.page}`
    );
  }
}

// ── The hydration query ──────────────────────────────────────────────────────────────────────────

/** The query that reads the fields of `ids`, with each link's author and time. */
export function hydrationQuery(entry: EntityManifestEntry, ids: string[], fields: Field[]): string {
  const forward = fields.filter((f) => !f.reverse);
  const reverse = fields.filter((f) => f.reverse);
  const branch = (list: Field[], side: 'f' | 'r', at: number): string => {
    if (!list.length) return '';
    const values = list.map((f) => `<${f.predicate}>`).join(' ');
    const [s, o] = side === 'f' ? ['?s', '?o'] : ['?o', '?s'];
    return (
      `{ VALUES ?p { ${values} } ${s} ?p ${o} . ?_r${at} ${REIFIES} <<( ${s} ?p ${o} )>> . ` +
      `?_r${at} ${TIMESTAMP} ?t . ?_r${at} ${AUTHOR} ?a . ` +
      `?_r${at} ${PROOF_VALID} ?_pv${at} . FILTER(?_pv${at} = "true") BIND("${side}" AS ?d) }`
    );
  };
  const branches = [branch(forward, 'f', 0), branch(reverse, 'r', 1)].filter(Boolean).join(' UNION ');
  return (
    `SELECT ?s ?p ?o ?d ?t ?a (DATATYPE(?o) AS ?dt) (isIRI(?o) AS ?iri) WHERE {\n` +
    `  VALUES ?s { ${ids.map(iri).join(' ')} }\n` +
    `  GRAPH <${GRAPH_ALL}> { ?s <${RDF_TYPE}> ${iri(entry.targetClass)} }\n` +
    `  ${branches || 'FILTER(false)'}\n}`
  );
}

/** A link's value, in the type its datatype says. */
function decode(row: SparqlRow): unknown {
  const value = row.o ?? '';
  if (row.dt === RDF_JSON) return JSON.parse(value);
  if (row.dt === xsd('boolean')) return value === 'true';
  if (row.dt && [xsd('integer'), xsd('decimal'), xsd('double')].includes(row.dt)) return Number(value);
  return value;
}

/** The rows of one instance. A field has the value of its latest link; a collection has all of them. */
export function assemble(fields: Field[], ids: string[], answer: SparqlRow[]): Array<Record<string, unknown>> {
  const bySubject = new Map<string, SparqlRow[]>();
  for (const row of answer) {
    if (row.s === undefined) continue;
    const list = bySubject.get(row.s) ?? [];
    list.push(row);
    bySubject.set(row.s, list);
  }
  return ids.map((id) => {
    const links = (bySubject.get(id) ?? []).sort((a, b) => String(a.t).localeCompare(String(b.t)));
    const out: Record<string, unknown> = { id };
    for (const field of fields) {
      const mine = links.filter((l) => l.p === field.predicate && (l.d === 'r') === field.reverse);
      if (field.collection) {
        const seen = new Set<string>();
        out[field.name] = mine.flatMap((l) => (seen.has(l.o ?? '') ? [] : (seen.add(l.o ?? ''), [decode(l)])));
      } else if (mine.length) {
        out[field.name] = decode(mine[mine.length - 1]);
      }
    }
    // Author and time are the first link's author and the first and last link's times.
    if (links.length) {
      out.author = links[0].a;
      out.createdAt = links[0].t;
      out.updatedAt = links[links.length - 1].t;
    }
    return out;
  });
}

// ── The compile ──────────────────────────────────────────────────────────────────────────────────

function includeSpec(
  entry: EntityManifestEntry,
  ctx: SparqlReadContext,
  name: string,
  spec: unknown,
): CompiledRead['includes'][number] {
  if (name.startsWith('$')) return refuse(`the projection ${name}`);
  const field = fieldOf(entry, name, ctx);
  if (!field.relation) return refuse(`${name} is not a relation`);
  const related = entry.properties.find((p) => p.name === name)?.relatedEntity;
  const target = related ? ctx.entries().find((e) => e.name === related) : undefined;
  if (!target) return refuse(`the relation ${name} has no single target class`);
  const options = spec === true || spec === undefined ? {} : (spec as Record<string, unknown>);
  const extra = Object.keys(options).filter((k) => k !== 'select' && k !== 'properties');
  if (extra.length) return refuse(`an include with ${extra.join(', ')}`);
  const select = (options.select ?? options.properties) as string[] | undefined;
  return { field, entry: target, fields: allFields(target, ctx, select) };
}

/**
 * Compile a flat query of one entity. `opts` is what `lower` produces: `where`, `order`, `limit`,
 * `offset`, `include`, `properties` (the select) and `parent`. Another key is refused.
 */
export function planSparql(entityName: string, opts: Record<string, unknown>, ctx: SparqlReadContext): SparqlPlan {
  try {
    const entry = ctx.entries().find((e) => e.name === entityName);
    if (!entry?.targetClass) return refuse(`${entityName} has no entry`);
    for (const key of Object.keys(opts)) if (!WHERE_KEYS.has(key)) refuse(`the option ${key}`);

    const { ir, unsupported } = compileQuery({
      entity: entityName,
      ...(opts.where ? { where: opts.where as Record<string, unknown> } : {}),
      ...(opts.order ? { order: opts.order as Record<string, 'asc' | 'desc'> } : {}),
    });
    if (unsupported.length) return refuse(unsupported.join(', '));

    const query = new IdQuery(entry, ctx);
    const limit = opts.limit as number | undefined;
    const offset = opts.offset as number | undefined;
    const page = `${limit !== undefined ? `\nLIMIT ${Math.trunc(limit)}` : ''}${offset ? `\nOFFSET ${Math.trunc(offset)}` : ''}`;
    const ids = query.build({
      filter: ir.filter,
      sort: (ir.sort ?? []).map((k): [string, 'asc' | 'desc'] => [k.by, k.dir]),
      parent: opts.parent as Parent | undefined,
      page,
    });

    const select = opts.properties as string[] | undefined;
    const includes = Object.entries((opts.include ?? {}) as Record<string, unknown>).map(([name, spec]) =>
      includeSpec(entry, ctx, name, spec),
    );
    // An included relation needs its own ids, so the relation is always read, whatever `select` says.
    const wanted = select ? [...new Set([...select, ...includes.map((i) => i.field.name)])] : undefined;
    return { ok: true, read: { ids, entry, fields: allFields(entry, ctx, wanted), includes } };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    throw error;
  }
}

// ── The read ─────────────────────────────────────────────────────────────────────────────────────

/** Run a compiled read: the id query, then the hydration, then one more hydration per include. */
export async function runSparql(
  perspective: SparqlPerspective,
  read: CompiledRead,
  callOptions?: unknown,
): Promise<Array<Record<string, unknown>>> {
  const idRows = await perspective.querySparql<SparqlRow[]>(read.ids, callOptions);
  const ids = (Array.isArray(idRows) ? idRows : []).flatMap((r) => (r.s ? [r.s] : []));
  if (!ids.length) return [];
  const answer = await perspective.querySparql<SparqlRow[]>(hydrationQuery(read.entry, ids, read.fields), callOptions);
  const rows = assemble(read.fields, ids, answer);

  for (const include of read.includes) {
    const targets = [
      ...new Set(rows.flatMap((r) => [r[include.field.name]].flat().filter((x): x is string => typeof x === 'string'))),
    ];
    if (!targets.length) continue;
    const found = await perspective.querySparql<SparqlRow[]>(
      hydrationQuery(include.entry, targets, include.fields),
      callOptions,
    );
    // A target with no link of its own class is not an instance of it, and is left out.
    const records = new Map(
      assemble(include.fields, targets, found)
        .filter((r) => Object.keys(r).length > 1)
        .map((r) => [r.id as string, r]),
    );
    for (const row of rows) {
      const value = row[include.field.name];
      if (Array.isArray(value)) row[include.field.name] = value.flatMap((id) => records.get(id as string) ?? []);
      else if (typeof value === 'string') row[include.field.name] = records.get(value) ?? null;
    }
  }
  return rows;
}
