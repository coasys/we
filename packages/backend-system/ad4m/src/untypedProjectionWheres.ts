/**
 * A projection's or a count's `where` over an untyped relation, answered here rather than dropped.
 *
 * Workaround for coasys/ad4m#1417 (item 2). The executor resolves a projection's `where` keys
 * through the relation's target class, and a relation declared with no target (`thread`,
 * `responses`, a collection's `children`) has none, so the condition is skipped without an error and
 * every member is listed or counted. `{ from: 'thread', count: true, where: { kind: 'reply' } }`
 * counted a call held about the post as a reply. Refusing the query would blank the list it sits in,
 * so the adapter answers it instead:
 *
 * 1. The projection is sent without its `where` as a plain list: each row comes back with the ids of
 *    every member.
 * 2. Those ids, for the whole page at once, are asked again with the `where` as a top-level query, of
 *    each concrete class that declares every field the `where` names (a member of any other class has
 *    no value for one of them, and so cannot match). That is the executor's whole top-level grammar,
 *    not the projection's equality-only one.
 * 3. Each row's projection is then what it asked for, from its members that matched: the count, the
 *    first one for `limit: 1`, or the list cut to its `limit`.
 *
 * What it costs: one more read per page and per projection, of at most every member of every row
 * (in batches of 300 ids), per class that could match — for a `where` on `kind` that is
 * three (`CollectionBlock`, `Involvement`, `ModelRun`), each answering at once with an id list. The member lists come back in full, so a post with a thousand replies sends
 * a thousand ids where a count sent one number. The order a projection asks for is not applied:
 * the executor drops it on any projection (#1417 item 1), and the members keep the order it lists them.
 * A live read re-runs both steps on each change to its own rows; a member whose `kind` changes, with
 * nothing else about the rows changing, shows on the next one.
 *
 * Only on a one-class read through the renderer (`$query`), at the top level and below typed
 * includes. Delete this once a pinned executor resolves the `where` against each member's own class.
 */
import type { DatasetHandle, EntityClass } from '@we/backend-shared';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { LivePage, LiveQuery, QueryOptions } from '@we/query';
import { mapLiveQuery } from '@we/query';

import { copyRow } from './recordTypes';
import { coreEntities, relationsOf } from './relationPredicates';

type Row = Record<string, unknown>;
type Spec = Record<string, unknown>;

/** Fields every record answers, whatever its class. */
const UNIVERSAL = new Set(['id', 'author', 'createdAt', 'updatedAt', 'timestamp']);

/** How many member ids go into one read. */
const BATCH = 300;

/** What a class declares, with what it inherits: its properties and relations by name. */
function fieldsOf(entity: string): Set<string> {
  const schema = CORE_MANIFEST.entities[entity];
  if (!schema) return new Set();
  return new Set([
    ...(schema.extends ? fieldsOf(schema.extends) : []),
    ...Object.keys(schema.properties ?? {}),
    ...Object.keys(relationsOf(entity)),
  ]);
}

/** The fields a `where` names, through its combinators. */
function fieldsNamed(where: Spec): string[] {
  return Object.entries(where).flatMap(([key, value]) =>
    key === 'AND' || key === 'OR'
      ? (Array.isArray(value) ? value : [value]).flatMap((part) =>
          part && typeof part === 'object' ? fieldsNamed(part as Spec) : [],
        )
      : key === 'NOT'
        ? value && typeof value === 'object'
          ? fieldsNamed(value as Spec)
          : []
        : [key],
  );
}

/** Whether `relation` on `entity` is one WE declares with no target class. */
function untyped(entity: string, relation: string): boolean {
  return relationsOf(entity)[relation]?.target === '';
}

/** A projection this answers: one over an untyped relation, with a `where` that says something. */
function answered(entity: string, spec: unknown): spec is Spec & { from: string; where: Spec } {
  if (!spec || typeof spec !== 'object') return false;
  const { from, where } = spec as Spec;
  return (
    typeof from === 'string' &&
    untyped(entity, from) &&
    !!where &&
    typeof where === 'object' &&
    Object.keys(where).length > 0
  );
}

/** One level of a read: the entity its rows are, and its include map. */
interface Level {
  entity: string;
  opts: QueryOptions;
}

/** Whether a read has a projection this answers, at its own level or below a typed include. */
function asks({ entity, opts }: Level): boolean {
  return Object.entries(opts.include ?? {}).some(([key, spec]) =>
    key.startsWith('$') ? answered(entity, spec) : below(entity, key, spec).some(asks),
  );
}

/** The level an include opens, when its relation is typed and it is a sub-query. */
function below(entity: string, relation: string, spec: unknown): Level[] {
  if (!spec || typeof spec !== 'object' || 'from' in spec) return [];
  const target = relationsOf(entity)[relation]?.target;
  return target ? [{ entity: target, opts: spec as QueryOptions }] : [];
}

/** The read as sent: every projection this answers turned into the plain list of its members. */
function sent({ entity, opts }: Level): QueryOptions {
  if (!opts.include) return opts;
  const include = Object.fromEntries(
    Object.entries(opts.include).map(([key, spec]) => {
      if (key.startsWith('$')) {
        if (!answered(entity, spec)) return [key, spec];
        return [key, { from: spec.from, ...(spec.transitive ? { transitive: true } : {}) }];
      }
      const [level] = below(entity, key, spec);
      return [key, level ? sent(level) : spec];
    }),
  );
  return { ...opts, include };
}

/** A class's one-shot read, as the registry hands it out. */
export interface MemberReader {
  findAll(dataset: unknown, query?: Record<string, unknown>, ctl?: unknown): Promise<unknown[]>;
}

export interface UntypedWhereDeps {
  /** The class a member is asked of, for the dataset: only its one-shot read is used. */
  entity: (name: string, dataset: DatasetHandle) => MemberReader | undefined;
}

/** The ids among `ids` that match `where`, asked of every class that could hold such a record. */
async function matching(
  dataset: DatasetHandle,
  where: Spec,
  ids: string[],
  deps: UntypedWhereDeps,
  ctl?: { signal?: AbortSignal },
): Promise<Set<string>> {
  const named = fieldsNamed(where).filter((field) => !UNIVERSAL.has(field));
  const classes = coreEntities().filter((name) => named.every((field) => fieldsOf(name).has(field)));
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH) batches.push(ids.slice(i, i + BATCH));
  const found = await Promise.all(
    classes.flatMap((name) => {
      const Model = deps.entity(name, dataset);
      if (!Model) return [];
      return batches.map(async (batch) => {
        const rows = (await Model.findAll(
          dataset,
          {
            where: { ...where, id: batch },
            // One field the where names, so a member is not hydrated in full to be counted.
            ...(named.length ? { properties: [named[0]] } : {}),
          },
          ctl,
        )) as Row[];
        return rows.map((row) => row.id).filter((id): id is string => typeof id === 'string');
      });
    }),
  );
  return new Set(found.flat());
}

/** The ids a projection listed on a row. */
const membersOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : value == null ? [] : [value]).filter((id): id is string => typeof id === 'string');

/**
 * `rows` with every projection this sent as a list answered, on them and below them. The rows given
 * are never changed — one question's rows are shared by every reader of it — so each record comes
 * back as a copy of its class carrying the answers.
 */
async function fill(
  rows: readonly unknown[],
  level: Level,
  dataset: DatasetHandle,
  deps: UntypedWhereDeps,
  ctl?: { signal?: AbortSignal },
): Promise<unknown[]> {
  const out = rows.map((row) => (!!row && typeof row === 'object' ? copyRow(row as Row, {}) : row));
  const records = out.filter((row): row is Row => !!row && typeof row === 'object');
  for (const [key, spec] of Object.entries(level.opts.include ?? {})) {
    if (key.startsWith('$')) {
      if (!answered(level.entity, spec)) continue;
      const ids = [...new Set(records.flatMap((row) => membersOf(row[key])))];
      const kept = ids.length ? await matching(dataset, spec.where, ids, deps, ctl) : new Set<string>();
      for (const row of records) {
        const members = membersOf(row[key]).filter((id) => kept.has(id));
        const limit = typeof spec.limit === 'number' ? spec.limit : undefined;
        row[key] = spec.count
          ? members.length
          : limit === 1
            ? (members[0] ?? null)
            : limit !== undefined
              ? members.slice(0, limit)
              : members;
      }
      continue;
    }
    for (const sub of below(level.entity, key, spec)) {
      if (!asks(sub)) continue;
      const isItem = (item: unknown): item is Row => !!item && typeof item === 'object';
      const nested = records.flatMap((row) => {
        const value = row[key];
        return (Array.isArray(value) ? value : value == null ? [] : [value]).filter(isItem);
      });
      if (!nested.length) continue;
      const filled = await fill(nested, sub, dataset, deps, ctl);
      const answer = new Map<unknown, unknown>(nested.map((item, i) => [item, filled[i]]));
      for (const row of records) {
        const value = row[key];
        row[key] = Array.isArray(value)
          ? (value as unknown[]).map((item) => answer.get(item) ?? item)
          : (answer.get(value) ?? value);
      }
    }
  }
  return out;
}

/**
 * A model handle of `entity` whose reads answer a projection's `where` over an untyped relation. A
 * read with none goes straight through, untouched.
 */
export function withUntypedProjectionWheres(Model: EntityClass, entity: string, deps: UntypedWhereDeps): EntityClass {
  return {
    query(dataset, opts): LiveQuery<LivePage<unknown>> {
      const level = { entity, opts };
      if (!asks(level)) return Model.query(dataset, opts);
      const live = Model.query(dataset, sent(level));
      return mapLiveQuery(live, async (page) => ({
        ...page,
        results: await fill(page.results, level, dataset, deps),
      }));
    },
    async findAll(dataset, opts, ctl) {
      const level = { entity, opts };
      if (!asks(level)) return Model.findAll(dataset, opts, ctl);
      return fill(await Model.findAll(dataset, sent(level), ctl), level, dataset, deps, ctl);
    },
  };
}
