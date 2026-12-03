/**
 * The AD4M read: WE's query, asked of a perspective as plain SPARQL.
 *
 * ADAM keeps each link as a direct triple with a reifier that holds its author and time, and it keeps
 * a type index for each class: `GRAPH derived:all { ?s a <Class> }`. The default graph of
 * `perspective.querySparql` holds only the links that the caller can see and whose proof is valid.
 *
 * A read has three steps:
 *
 * 1. The id query selects the instances: the class from the type index, the `where`, the `order`, the
 *    page and the `parent` (`sparqlWhere.ts`).
 * 2. The hydration reads the fields, the included records and the counts (`sparqlRows.ts`).
 * 3. The model class of each row makes the instance from it.
 *
 * A live read does the same, and subscribes to each query that it asks. A change to the answer of one
 * of them starts the read again.
 *
 * A read that SPARQL cannot answer correctly fails with a `SparqlRefusal`. Nothing else answers it.
 * The refusals are listed in `docs/sparql-read.md`.
 */
import {
  compileQuery,
  createLiveQuery,
  type Filter,
  type IncludeMap,
  type LivePage as Page,
  type LiveQuery,
  mapLiveQuery,
  type QueryIR,
  type SortKey,
} from '@we/backend-shared';

import { toAd4mPredicate } from './containment';
import { type ModelClass, type ReadShape, shapeOfModel } from './readShape';
import { nameRecordTypes } from './recordTypes';
import { parentPredicate } from './relationPredicates';
import { type Row, type RowPerspective, RowReader } from './sparqlRows';
import { isIriText, refuse } from './sparqlText';
import { type Anchor, graphsOf, type IdQuery, WhereCompiler } from './sparqlWhere';

/** A live SPARQL query of the SDK: what the reader uses of it. */
interface WatchedQuery {
  readonly first: Promise<unknown>;
  subscribe(listener: (snapshot: { status: string; initial: boolean }) => void): () => void;
  dispose(): void;
}

/** What the reader needs from a perspective. `PerspectiveProxy` has it. */
export interface ReadPerspective extends RowPerspective {
  owners?: readonly string[];
  liveSparql(query: string): WatchedQuery;
}

const OPTIONS = new Set(['where', 'order', 'limit', 'offset', 'include', 'select', 'parent', 'subscribe']);

/** The order of a read that asks for none. */
const OLDEST_FIRST: SortKey[] = [{ by: 'createdAt', dir: 'asc' }];

interface Walk {
  anchor: Anchor;
  /** The number of instances to keep for each anchor, at each depth. Absent: all, in one query. */
  bounds?: number[];
}

interface Plan {
  shapes: ReadShape[];
  ir: QueryIR;
  sort: SortKey[];
  limit?: number;
  offset?: number;
  walk?: Walk;
  /** The anchor list is empty, so no instance can match. */
  empty: boolean;
}

/** The neutral parent of a query, in either of the forms that reach the adapter. */
interface Parent {
  id?: string;
  ids?: string[];
  relation?: string;
  entity?: string;
  predicate?: string;
  direction?: 'out' | 'in';
  transitive?: boolean;
  limitPerAnchor?: number;
  levels?: number[];
}

function walkOf(parent: Parent): Walk {
  const named = parent.relation
    ? parentPredicate({ id: parent.id!, relation: parent.relation, entity: parent.entity })
    : undefined;
  const predicate = named?.predicate ?? toAd4mPredicate(parent.predicate) ?? refuse('a parent with no relation');
  const ids = parent.ids ?? (parent.id === undefined ? refuse('a parent with no id') : [parent.id]);
  const bounds = parent.levels ?? (parent.limitPerAnchor === undefined ? undefined : [parent.limitPerAnchor]);
  return {
    anchor: {
      ids: ids.filter(isIriText),
      predicate,
      inbound: parent.direction === 'in',
      transitive: parent.transitive === true && !parent.levels,
    },
    ...(bounds ? { bounds } : {}),
  };
}

function planOf(models: readonly ModelClass[], options: Record<string, unknown>): Plan {
  const unknown = Object.keys(options).filter((key) => options[key] !== undefined && !OPTIONS.has(key));
  if (unknown.length) refuse(`the query option ${unknown.join(', ')}`);
  const { where, order, limit, offset, include, select, parent } = options as {
    where?: Record<string, unknown>;
    order?: Record<string, 'asc' | 'desc'>;
    limit?: number;
    offset?: number;
    include?: Record<string, unknown>;
    select?: string[];
    parent?: Parent;
  };
  const shapes = models.map((model) => shapeOfModel(model, model.getModelMetadata().className));
  const { ir, unsupported } = compileQuery({
    entity: shapes[0].name,
    ...(where ? { where } : {}),
    ...(order ? { order } : {}),
    ...(limit === undefined ? {} : { limit }),
    ...(offset === undefined ? {} : { offset }),
    ...(include ? { include } : {}),
    ...(select ? { select } : {}),
  });
  if (unsupported.length) refuse(unsupported.join(', '));
  const walk = parent ? walkOf(parent) : undefined;
  return {
    shapes,
    ir,
    sort: ir.sort?.length ? ir.sort : OLDEST_FIRST,
    limit,
    offset,
    ...(walk ? { walk } : {}),
    empty: walk !== undefined && walk.anchor.ids.length === 0,
  };
}

/** The ids that the filter requires, so the query can start from them. */
function requiredIds(filter: Filter | undefined): string[] | undefined {
  if (!filter) return undefined;
  if ('and' in filter) return filter.and.map(requiredIds).find(Boolean);
  if (!('field' in filter) || filter.field !== 'id' || (filter.op !== 'eq' && filter.op !== 'in')) return undefined;
  const list = Array.isArray(filter.value) ? filter.value : [filter.value];
  return list.every((x): x is string => typeof x === 'string') ? list : undefined;
}

interface Found {
  id: string;
  /** The position of the class in `Plan.shapes`. */
  shape: number;
}

const found = (rows: Array<Record<string, string | undefined>>): Found[] =>
  rows.flatMap((row) => (row.s ? { id: row.s, shape: Number(row._class ?? 0) } : []));

/**
 * The instances that a bounded walk reaches, breadth first. Each depth keeps the first `bound`
 * instances of each anchor, in the order of the query. The next depth starts from those.
 */
async function walked(reader: RowReader, where: WhereCompiler, plan: Plan, walk: Walk): Promise<Found[]> {
  const seen = new Set<string>();
  const out: Found[] = [];
  let frontier = walk.anchor.ids;
  for (const bound of walk.bounds!) {
    if (!frontier.length || bound <= 0) break;
    const rows = await reader.query(
      where.perAnchor(
        {
          shapes: plan.shapes,
          anchor: { ...walk.anchor, ids: frontier },
          sort: plan.sort,
          aggregates: plan.ir.aggregate ?? [],
        },
        // Two anchors can reach one instance, so ask each anchor for enough to fill its bound.
        bound * frontier.length,
        [...seen],
      ),
    );
    const next: string[] = [];
    for (const anchor of frontier) {
      let kept = 0;
      for (const row of rows) {
        if (kept === bound) break;
        if (row._a !== anchor || !row.s || seen.has(row.s)) continue;
        seen.add(row.s);
        out.push(...found([row]));
        next.push(row.s);
        kept += 1;
      }
    }
    frontier = next;
  }
  return out;
}

/** The instances of a read, in order. */
async function selected(reader: RowReader, where: WhereCompiler, plan: Plan): Promise<Found[]> {
  if (plan.empty) return [];
  const query: IdQuery = {
    shapes: plan.shapes,
    filter: plan.ir.filter,
    sort: plan.sort,
    aggregates: plan.ir.aggregate ?? [],
    ids: requiredIds(plan.ir.filter),
    limit: plan.limit,
    offset: plan.offset,
  };
  const walk = plan.walk;
  if (!walk?.bounds) return found(await reader.query(where.ids({ ...query, anchor: walk?.anchor })));

  // The bounds choose among all the instances that the walk reaches. `where`, `order` and the page
  // then apply to what was reached.
  const reached = await walked(reader, where, plan, walk);
  if (!reached.length) return [];
  const ids = reached.map((x) => x.id);
  if (plan.ir.sort?.length) return found(await reader.query(where.ids({ ...query, ids })));
  const matched = new Set(
    found(await reader.query(where.ids({ ...query, ids, limit: undefined, offset: undefined }))).map((x) => x.id),
  );
  const kept = reached.filter((x) => matched.has(x.id));
  const from = plan.offset ?? 0;
  return kept.slice(from, plan.limit === undefined ? undefined : from + plan.limit);
}

/** One instance of a read, as plain data. */
interface Read {
  shape: number;
  row: Row;
}

async function readRows(
  plan: Plan,
  dataset: ReadPerspective,
  source: RowPerspective,
  options?: unknown,
): Promise<Read[]> {
  const where = new WhereCompiler(graphsOf(dataset));
  const reader = new RowReader(source, where, options);
  const instances = await selected(reader, where, plan);

  const { select, include, aggregate } = plan.ir;
  const rows = new Map<number, Map<string, Row>>();
  for (const shape of new Set(instances.map((x) => x.shape))) {
    const ids = instances.filter((x) => x.shape === shape).map((x) => x.id);
    rows.set(shape, await reader.read(plan.shapes[shape], ids, { select, include, aggregate }));
  }
  return instances.map(({ id, shape }) => {
    const row = rows.get(shape)!.get(id)!;
    // A read of several classes says which class each row is.
    return { shape, row: plan.shapes.length > 1 ? { ...row, __subjectClass: plan.shapes[shape].classIri } : row };
  });
}

/** The include map in the terms of the model classes, which make an instance of each included record. */
function modelInclude(include: IncludeMap | undefined): Record<string, unknown> | undefined {
  if (!include) return undefined;
  return Object.fromEntries(
    Object.entries(include).map(([key, spec]) => [
      key,
      spec === true ? true : { include: modelInclude(spec.include), properties: spec.select },
    ]),
  );
}

type MakeInstances = (
  perspective: unknown,
  raw: { instances: Row[] },
  include?: Record<string, unknown>,
  properties?: string[],
) => unknown[];

function instancesOf(plan: Plan, dataset: ReadPerspective, rows: readonly Read[]): unknown[] {
  const include = modelInclude(plan.ir.include);
  const instances = rows.flatMap(({ shape, row }) => {
    const model = plan.shapes[shape].model as unknown as { parseModelResult: MakeInstances };
    // The model keeps and changes what it is given, so it gets its own copy.
    return model.parseModelResult.call(model, dataset, { instances: [structuredClone(row)] }, include, plan.ir.select);
  });
  return nameRecordTypes(instances, dataset);
}

/** The ids that `options` asks of `models`, in order. It reads no other data of the instances. */
export async function findIds(
  models: readonly ModelClass[],
  dataset: ReadPerspective,
  options: Record<string, unknown>,
): Promise<string[]> {
  const plan = planOf(models, options);
  const where = new WhereCompiler(graphsOf(dataset));
  return (await selected(new RowReader(dataset, where, undefined), where, plan)).map((x) => x.id);
}

/** The instances that `options` asks of `models`, read once. */
export async function findEntities(
  models: readonly ModelClass[],
  dataset: ReadPerspective,
  options: Record<string, unknown>,
  ctl?: { signal?: AbortSignal },
): Promise<unknown[]> {
  const plan = planOf(models, options);
  const call = ctl?.signal ? { signal: ctl.signal } : undefined;
  return instancesOf(plan, dataset, await readRows(plan, dataset, dataset, call));
}

/**
 * A perspective whose queries are watched. Each query that a read asks has a live query, which says
 * when its answer changes. The rows come from a one-time query: the updates of a live query do not
 * keep the order of its rows.
 */
function watched(dataset: ReadPerspective) {
  const watches = new Map<string, { live: WatchedQuery; open: Promise<unknown> }>();
  let changed = () => {};
  let stopped = false;

  const release = (keep: ReadonlySet<string>) => {
    for (const [query, { live }] of watches) {
      if (keep.has(query)) continue;
      watches.delete(query);
      live.dispose();
    }
  };

  const watch = (query: string): Promise<unknown> => {
    const known = watches.get(query);
    if (known) return known.open;
    if (stopped) return Promise.reject(new Error('The live read was disposed'));
    const live = dataset.liveSparql(query);
    live.subscribe((snapshot) => {
      if (snapshot.status === 'ready' && !snapshot.initial) changed();
    });
    const open = live.first.catch((error: unknown) => {
      watches.delete(query);
      live.dispose();
      throw error;
    });
    watches.set(query, { live, open });
    return open;
  };

  return {
    start(onChange: () => void): () => void {
      changed = onChange;
      return () => {
        stopped = true;
        release(new Set());
      };
    },
    /** Run one read, and then keep only the watches of the queries that it asked. */
    async read<T>(run: (source: RowPerspective) => Promise<T>): Promise<T> {
      const used = new Set<string>();
      const result = await run({
        uuid: dataset.uuid,
        // The watch opens before the query, so no change can fall between them.
        querySparql: async <R>(query: string) => {
          used.add(query);
          await watch(query);
          return dataset.querySparql<R>(query);
        },
        getExpression: (address) => dataset.getExpression(address),
      });
      release(used);
      return result;
    },
  };
}

/** The instances that `options` asks of `models`, kept up to date. */
export function watchEntities(
  models: readonly ModelClass[],
  dataset: ReadPerspective,
  options: Record<string, unknown>,
): LiveQuery<Page<unknown>> {
  const source = watched(dataset);
  let plan: Plan | undefined;
  const planned = () => (plan ??= planOf(models, options));
  const rows = createLiveQuery<Read[]>({
    read: () => {
      const current = planned();
      return source.read((perspective) => readRows(current, dataset, perspective));
    },
    watch: (onChange) => source.start(onChange),
  });
  return mapLiveQuery(rows, (data) => ({ results: instancesOf(planned(), dataset, data) }));
}
