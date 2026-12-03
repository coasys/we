/**
 * The id query: which instances a read answers with, in which order.
 *
 * The query asks the dataset that ADAM gives to `querySparql`. The default graph holds only the links
 * that the caller can see and whose proof is valid, so the query needs no guard of its own. ADAM keeps
 * one `?s a <Class>` in a derived graph for each instance, and the winning value of each single-valued
 * field in another.
 *
 * A comparison has the meaning that `@we/query` gives it: an absent value (no link, or an empty
 * string) matches no comparison. So each comparison is an `EXISTS` over the values of the field.
 */
import type { Aggregation, Filter, Op, Scalar, SortKey } from '@we/backend-shared';

import { fieldOfShape, type ReadField, type ReadShape } from './readShape';
import { dateTime, iri, isIriText, number, refuse, text, values, withPrefixes } from './sparqlText';

/** The derived graphs that a read of this perspective asks. */
export interface Graphs {
  types: string;
  current: string;
}

/**
 * A perspective that has more than one owner gives a caller only the Shared links of the derived
 * graphs that hold Shared evidence.
 */
export function graphsOf(perspective: { owners?: readonly string[] }): Graphs {
  return (perspective.owners?.length ?? 0) > 1
    ? { types: 'derived:shared', current: 'derived:current-shared' }
    : { types: 'derived:all', current: 'derived:current' };
}

/** A walk from anchors: `anchor --predicate--> instance`, or the other way when `inbound`. */
export interface Anchor {
  ids: string[];
  predicate: string;
  inbound: boolean;
  transitive: boolean;
}

export interface IdQuery {
  /** The classes whose instances are read. One instance of two of them is the first one. */
  shapes: ReadShape[];
  /** Read only these instances. */
  ids?: readonly string[];
  anchor?: Anchor;
  filter?: Filter;
  sort: SortKey[];
  aggregates: Aggregation[];
  limit?: number;
  offset?: number;
}

/** The names that stand for the time and author of an instance when no field has the name. */
const TIME_FIELDS = new Set(['createdAt', 'updatedAt', 'author', 'timestamp']);

const FULL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/;

const SIGNS = { lt: '<', lte: '<=', gt: '>', gte: '>=' } as const;
const TEXT_FUNCTIONS = { contains: 'CONTAINS', startsWith: 'STRSTARTS', endsWith: 'STRENDS' } as const;

type Leaf = Extract<Filter, { field: string }>;

const any = (tests: string[]): string => (tests.length ? `(${tests.join(' || ')})` : 'false');

/** The predicates whose links give an instance its time and author. */
const forwardPredicates = (shape: ReadShape): string[] => [
  ...new Set([...shape.fields.values()].filter((f) => !f.reverse && !f.getter && f.predicate).map((f) => f.predicate)),
];

export class WhereCompiler {
  private counter = 0;

  constructor(readonly graphs: Graphs) {}

  private fresh(base: string): string {
    return `?_${base}${this.counter++}`;
  }

  private targetOf(field: ReadField): ReadShape {
    return field.target?.() ?? refuse(`a filtered count over ${field.name}, which names no target class`);
  }

  /** The pattern that binds `o` to each value of `field` on `s`. */
  link(field: ReadField, s: string, o: string, path: '' | '+' = ''): string {
    const predicate = `${iri(field.predicate)}${path}`;
    let pattern: string;
    if (field.reverse) pattern = `${o} ${predicate} ${s} .`;
    else if (field.current && !path) pattern = `GRAPH ${this.graphs.current} { ${s} ${predicate} ${o} }`;
    else pattern = `${s} ${predicate} ${o} .`;
    const target = field.target?.();
    return target ? `${pattern} GRAPH ${this.graphs.types} { ${o} a ${iri(target.classIri)} }` : pattern;
  }

  /**
   * The links that give an instance its times, with `t` bound to the time of each. The class marker is
   * written when the instance is made, so for the time of creation it is enough on its own.
   */
  private timed(shape: ReadShape, s: string, t: string, creation: boolean, author?: string): string {
    const reifier = this.fresh('r');
    const object = this.fresh('o');
    let predicate: string;
    let choose = '';
    if (creation && shape.flag) predicate = iri(shape.flag.predicate);
    else {
      predicate = this.fresh('p');
      choose = `${values(predicate, forwardPredicates(shape))} `;
    }
    const by = author ? ` ; ad4m:author ${author}` : '';
    return (
      `${choose}${s} ${predicate} ${object} . ` +
      `${reifier} rdf:reifies <<( ${s} ${predicate} ${object} )>> ; ad4m:timestamp ${t}${by} .`
    );
  }

  /** Binds `v` to the creation time, the last change time or the creator of `s`. */
  private provenance(shape: ReadShape, s: string, v: string, name: string): string {
    const creation = name !== 'updatedAt';
    const time = name === 'author' ? this.fresh('t') : v;
    const other = this.fresh('t');
    const past = creation ? '<' : '>';
    return (
      `${this.timed(shape, s, time, creation, name === 'author' ? v : undefined)} ` +
      `FILTER NOT EXISTS { ${this.timed(shape, s, other, creation)} FILTER(${other} ${past} ${time}) }`
    );
  }

  private equals(v: string, value: Scalar, time: boolean): string {
    if (time && (typeof value === 'number' || (typeof value === 'string' && FULL_DATE_TIME.test(value)))) {
      return `${v} = ${dateTime(new Date(value).toISOString())}`;
    }
    if (typeof value === 'string')
      return `((isIRI(${v}) || DATATYPE(${v}) = xsd:string) && STR(${v}) = ${text(value)})`;
    if (typeof value === 'number') return `(isNumeric(${v}) && ${v} = ${number(value)})`;
    return `(DATATYPE(${v}) = xsd:boolean && STR(${v}) = "${String(value)}")`;
  }

  /** The test of one value against an operator that compares it with something. */
  private test(v: string, leaf: Leaf, value: Scalar, time: boolean): string {
    const op: Op = leaf.op;
    switch (op) {
      case 'eq':
      case 'ne':
      case 'in':
      case 'nin':
        return this.equals(v, value, time);
      case 'lt':
      case 'lte':
      case 'gt':
      case 'gte': {
        const sign = SIGNS[op];
        if (time && (typeof value === 'number' || (typeof value === 'string' && FULL_DATE_TIME.test(value)))) {
          return `${v} ${sign} ${dateTime(new Date(value).toISOString())}`;
        }
        if (time) return `STR(${v}) ${sign} ${text(String(value))}`;
        if (typeof value === 'string') return `(DATATYPE(${v}) = xsd:string && STR(${v}) ${sign} ${text(value)})`;
        if (typeof value === 'number') return `(isNumeric(${v}) && ${v} ${sign} ${number(value)})`;
        return 'false';
      }
      case 'contains':
      case 'startsWith':
      case 'endsWith': {
        const needle = String(value);
        const [a, b] =
          leaf.caseSensitive === true ? [`STR(${v})`, text(needle)] : [`LCASE(STR(${v}))`, text(needle.toLowerCase())];
        // A JSON object has no text to search. A list is searched in its stored form.
        const object = `isLiteral(${v}) && DATATYPE(${v}) = rdf:JSON && STRSTARTS(STR(${v}), "{")`;
        return `(!(${object}) && ${TEXT_FUNCTIONS[op]}(${a}, ${b}))`;
      }
      default:
        return refuse(`the operator ${op}`);
    }
  }

  private idLeaf(s: string, leaf: Leaf): string {
    const list = Array.isArray(leaf.value) ? leaf.value : [leaf.value];
    const equal = any(
      list
        .filter((x): x is string => typeof x === 'string')
        .map((x) => (isIriText(x) ? `${s} = <${x}>` : `STR(${s}) = ${text(x)}`)),
    );
    switch (leaf.op) {
      case 'eq':
      case 'in':
        return equal;
      case 'ne':
      case 'nin':
        return `(!${equal})`;
      case 'exists':
        return leaf.value === false ? 'false' : 'true';
      case 'contains':
      case 'startsWith':
      case 'endsWith':
        return this.test(s, leaf, list[0], false);
      default:
        return `STR(${s}) ${SIGNS[leaf.op]} ${text(String(list[0]))}`;
    }
  }

  private leaf(shape: ReadShape, s: string, leaf: Leaf): string {
    const name = leaf.field;
    if (name === 'id') return this.idLeaf(s, leaf);
    const field = fieldOfShape(shape, name);
    if (field?.getter) return refuse(`a comparison on ${shape.name}.${name}, which a getter computes`);
    if (field?.resolveLanguage && leaf.op !== 'exists') {
      return refuse(`a comparison on ${shape.name}.${name}, whose content a language holds`);
    }
    const time = !field && TIME_FIELDS.has(name) && name !== 'author';
    const v = this.fresh('v');
    // A field that the class does not have is absent on each instance.
    let pattern = 'FILTER(false)';
    if (field) pattern = this.link(field, s, v);
    else if (TIME_FIELDS.has(name)) pattern = this.provenance(shape, s, v, name);

    const present = `EXISTS { ${pattern} FILTER(STR(${v}) != "") }`;
    const absent = `(!${present})`;
    // An empty string is an absent value, so it matches no comparison.
    const match = (list: Scalar[]): string =>
      list.length
        ? `EXISTS { ${pattern} FILTER(STR(${v}) != "" && ${any(list.map((x) => this.test(v, leaf, x, time)))}) }`
        : 'false';

    const value = leaf.value;
    switch (leaf.op) {
      case 'exists':
        return value === false ? absent : present;
      case 'eq':
        return value === null ? absent : match([value as Scalar]);
      case 'ne':
        return value === null ? present : `(${present} && !${match([value as Scalar])})`;
      case 'in':
      case 'nin': {
        const list = Array.isArray(value) ? value : refuse(`the operator ${leaf.op} needs a list`);
        const known = list.filter((x) => x !== null);
        const orAbsent = known.length < list.length ? [absent] : [];
        return leaf.op === 'in' ? any([match(known), ...orAbsent]) : `(${present} && !${match(known)})`;
      }
      default:
        return value === null ? 'false' : match([value as Scalar]);
    }
  }

  /** The SPARQL boolean expression that says whether `s` matches `filter`. */
  filter(shape: ReadShape, s: string, filter: Filter): string {
    if ('and' in filter) {
      return filter.and.length ? `(${filter.and.map((f) => this.filter(shape, s, f)).join(' && ')})` : 'true';
    }
    if ('or' in filter) return any(filter.or.map((f) => this.filter(shape, s, f)));
    if ('not' in filter) return `(!${this.filter(shape, s, filter.not)})`;
    if ('rel' in filter) {
      const field = fieldOfShape(shape, filter.rel);
      if (!field) return filter.op === 'none' ? 'true' : 'false';
      if (!field.relation) return refuse(`${shape.name}.${filter.rel} is not a relation`);
      if (field.getter) return refuse(`a quantifier on ${shape.name}.${filter.rel}, which a getter computes`);
      const member = this.fresh('m');
      let inner = '';
      if (filter.where) {
        const target =
          field.target?.() ?? refuse(`a nested where over ${shape.name}.${filter.rel}, which names no target class`);
        inner = ` FILTER(${this.filter(target, member, filter.where)})`;
      }
      const exists = `EXISTS { ${this.link(field, s, member)}${inner} }`;
      return filter.op === 'none' ? `(!${exists})` : exists;
    }
    return this.leaf(shape, s, filter);
  }

  /** The patterns, the aggregate and the order term of one sort key. */
  private sortKey(
    shape: ReadShape,
    sort: SortKey,
    i: number,
    aggregates: Aggregation[],
  ): { pattern: string; select: string; order: string } {
    const dir = sort.dir === 'desc' ? 'DESC' : 'ASC';
    if (sort.by === 'id') return { pattern: '', select: '', order: `${dir}(?s)` };
    const v = `?_s${i}`;
    const key = `?_k${i}`;
    const best = sort.dir === 'desc' ? 'MAX' : 'MIN';
    // An absent value sorts last in each direction, unless the key asks for it first.
    const [present, absent] = sort.nulls === 'first' ? [1, 0] : [0, 1];
    const order = `ASC(IF(BOUND(${key}) && STR(${key}) != "", ${present}, ${absent})) ${dir}(${key})`;

    const aggregate = aggregates.find((a) => a.as === sort.by);
    if (aggregate) {
      if (aggregate.fn !== 'count') return refuse(`the aggregate ${aggregate.fn}`);
      const field = fieldOfShape(shape, aggregate.over);
      let pattern = '';
      if (field) {
        const test = aggregate.filter ? ` FILTER(${this.filter(this.targetOf(field), v, aggregate.filter)})` : '';
        pattern = `OPTIONAL { ${this.link(field, '?s', v, aggregate.transitive ? '+' : '')}${test} }`;
      }
      return { pattern, select: `(COUNT(DISTINCT ${v}) AS ${key})`, order: `${dir}(${key})` };
    }

    const [first, ...rest] = sort.by.split('.');
    const field = fieldOfShape(shape, first);
    if (!field && (first === 'createdAt' || first === 'updatedAt' || first === 'timestamp')) {
      const function_ = first === 'updatedAt' ? 'MAX' : 'MIN';
      return {
        pattern: `OPTIONAL { ${this.timed(shape, '?s', v, false)} }`,
        select: `(${function_}(${v}) AS ${key})`,
        order,
      };
    }
    // A field that the class does not have is absent on each instance, so the key stays unbound.
    let pattern = '';
    if (field) {
      let at = field;
      let from = '?s';
      const steps: string[] = [];
      for (const [depth, name] of rest.entries()) {
        const target = at.target?.() ?? refuse(`a sort by ${sort.by} through a relation that names no target class`);
        const hop = `?_h${i}_${depth}`;
        steps.push(this.link(at, from, hop));
        from = hop;
        const next = fieldOfShape(target, name);
        if (!next) return { pattern: '', select: `(SAMPLE(${v}) AS ${key})`, order };
        at = next;
      }
      if (at.getter || at.resolveLanguage) return refuse(`a sort by ${sort.by}, which code computes`);
      steps.push(this.link(at, from, v));
      pattern = `OPTIONAL { ${steps.join(' ')} }`;
    }
    return { pattern, select: `(${best}(${v}) AS ${key})`, order };
  }

  private anchorPattern(anchor: Anchor, from: string): string {
    const path = `${iri(anchor.predicate)}${anchor.transitive ? '+' : ''}`;
    return anchor.inbound ? `?s ${path} ${from} .` : `${from} ${path} ?s .`;
  }

  /**
   * The parts of the id query. `anchorVariable` names the anchor of each row, for a read that keeps a
   * number of rows for each anchor.
   */
  private parts(query: IdQuery, anchorVariable?: string, exclude: readonly string[] = []) {
    // The newest or oldest instances of one class, in the form that an ordered index can answer: the
    // class marker is required, and the order is on its time.
    const only = query.sort.length === 1 ? query.sort[0] : undefined;
    const indexed =
      query.shapes.length === 1 &&
      only?.by === 'createdAt' &&
      only.nulls === undefined &&
      query.shapes[0].flag !== undefined &&
      !query.shapes[0].fields.has('createdAt');

    const selects = new Set<string>();
    const orders: string[] = [];
    const branches = query.shapes.map((shape, rank) => {
      const lines: string[] = [];
      if (query.ids) lines.push(values('?s', query.ids));
      lines.push(`GRAPH ${this.graphs.types} { ?s a ${iri(shape.classIri)} }`);
      if (query.anchor) {
        const { ids } = query.anchor;
        if (anchorVariable) lines.push(this.anchorPattern(query.anchor, anchorVariable));
        else if (ids.length === 1) lines.push(this.anchorPattern(query.anchor, iri(ids[0])));
        else lines.push(values('?_a', ids), this.anchorPattern(query.anchor, '?_a'));
      }
      if (exclude.length) lines.push(`FILTER(?s NOT IN (${exclude.map(iri).join(', ')}))`);
      if (indexed) {
        lines.push(this.timed(shape, '?s', '?t', true));
        const order = `${only.dir === 'desc' ? 'DESC' : 'ASC'}(MIN(?t))`;
        if (!orders.length) orders.push(order);
      } else {
        for (const [i, sort] of query.sort.entries()) {
          const key = this.sortKey(shape, sort, i, query.aggregates);
          if (key.pattern) lines.push(key.pattern);
          if (key.select) selects.add(key.select);
          if (rank === 0) orders.push(key.order);
        }
      }
      if (query.filter) lines.push(`FILTER(${this.filter(shape, '?s', query.filter)})`);
      if (query.shapes.length > 1) lines.push(`BIND(${rank} AS ?_rank)`);
      return lines.join('\n  ');
    });
    if (query.shapes.length > 1) selects.add('(MIN(?_rank) AS ?_class)');
    return {
      select: [...selects].join(' '),
      where: branches.length === 1 ? branches[0] : branches.map((b) => `{ ${b} }`).join('\n  UNION\n  '),
      // The instance id breaks each tie, so a page is stable.
      order: [...orders, 'ASC(?s)'].join(' '),
    };
  }

  /** The query that gives the ids of a read, in order, as `?s`. With several classes, `?_class` too. */
  ids(query: IdQuery): string {
    const { select, where, order } = this.parts(query);
    const page =
      (query.limit !== undefined ? ` LIMIT ${number(query.limit)}` : '') +
      (query.offset ? ` OFFSET ${number(query.offset)}` : '');
    return withPrefixes(`SELECT ?s ${select} WHERE {\n  ${where}\n}\nGROUP BY ?s\nORDER BY ${order}${page}`);
  }

  /**
   * The ids that each anchor has, at most `limit` for each: `?_a` is the anchor, `?s` the instance.
   * `LATERAL` runs the query of one anchor for each anchor. `exclude` names instances not to answer.
   */
  perAnchor(query: IdQuery & { anchor: Anchor }, limit: number, exclude: readonly string[] = []): string {
    const { select, where, order } = this.parts(query, '?_a', exclude);
    return withPrefixes(
      `SELECT ?_a ?s ${query.shapes.length > 1 ? '?_class' : ''} WHERE {\n` +
        `  ${values('?_a', query.anchor.ids)}\n` +
        `  LATERAL {\n  SELECT ?_a ?s ${select} WHERE {\n  ${where}\n  }\n` +
        `  GROUP BY ?_a ?s\n  ORDER BY ${order}\n  LIMIT ${number(limit)}\n  }\n}`,
    );
  }

  /** The number of instances that each of `ids` reaches through `field`, at any depth when `transitive`. */
  counts(field: ReadField, ids: readonly string[], filter: Filter | undefined, transitive: boolean): string {
    const test = filter ? ` FILTER(${this.filter(this.targetOf(field), '?m', filter)})` : '';
    return withPrefixes(
      `SELECT ?s (COUNT(DISTINCT ?m) AS ?n) WHERE {\n  ${values('?s', ids)}\n  ` +
        `${this.link(field, '?s', '?m', transitive ? '+' : '')}${test}\n}\nGROUP BY ?s`,
    );
  }
}
