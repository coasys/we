/**
 * Entities over scope instances — the signal-tree half of what a declared manifest means.
 *
 * Mirrors `compileEntities` in `@we/backend-inmemory` exactly, with rows replaced by instance
 * statements: `Space.findAll(dataset, { where, include })`, `space.save()`, `settings.addInstalledTemplates(t)`
 * all mean what they always meant, but a read is an `ASK` hydration and a write an `EMIT` of
 * CREATE/UPDATE/DELETE ops — and a transaction's writes land as one `EMIT BATCH`.
 *
 * Reads run through the shared query engine (`compileQuery` → `QueryIR` → `executeQueryIR`), so
 * filtering, ordering, paging, relation hydration and count projections are the engine's semantics
 * rather than a second implementation of them.
 */
import type { Tree } from '@ad4m-spec/core';
import type {
  EntityStatic,
  IncludeExtras,
  IncludeOf,
  ParentRef,
  ParentScope,
  RecordInstance,
  TypedEntityQuery,
} from '@we/backend-shared';
import {
  type CreateOptions,
  type EntityManifest,
  type EntitySchema,
  readJsonValue,
  RecordExistsError,
  writtenJsonValue,
} from '@we/backend-shared';
import { checkEntityWrite, getFileStore } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { LivePage as Page, LiveQuery } from '@we/query';
import {
  compileQuery,
  createLiveQuery,
  executeQueryIR,
  type Filter,
  type InMemoryDataset,
  type QueryIR,
} from '@we/query';

import {
  type AnyRow,
  copyTables,
  createOp,
  deleteOp,
  emitOps,
  encodeField,
  engineRelations,
  type EntitySpec,
  fieldStmt,
  findRow,
  manyForeignKey,
  pushedPatternFor,
  pushedRows,
  type PushedTest,
  resolvedEntity,
  reversesOf,
  type ScopeDataset,
  type SpecRegistry,
  tablesNow,
  updateOp,
  watchDataset,
  writeIn,
} from './scopeData';

export type { AnyRow };

export interface EntityRuntime {
  /** The acting agent, recorded as each row's author — the ownership checks templates rely on. */
  selfId(): string | undefined;
  /**
   * What a read of records waits on before it answers, while a test holds them (`holdReads` on the
   * ports): a `findAll`, a `findOne`, a count and every read a live query makes. Absent, or answering
   * undefined, a read answers at once. Writes are never held.
   */
  readGate?(): Promise<void> | undefined;
  /** The backend's declared entity specs — everything a read may hydrate. */
  registry: SpecRegistry;
  /** Hand a read's value test to the scope (default on). Off: every read hydrates whole tables. */
  pushDown?: boolean;
}

/**
 * A read the scope can narrow: one entity, no include/aggregate/scope walk, no relation test, a
 * table whose rows owe nothing to other tables (it declares no reverse view) — and a top-level
 * `eq`/`in` on a string or number property. The engine still runs the whole query over what the
 * scope answers, so a pushed test only has to keep every row the query would keep. (A reverse view
 * is only ever a field of the entity declaring it — see `hydrateTables`.)
 */
function pushableTest(ir: QueryIR, spec: EntitySpec): PushedTest | undefined {
  if (spec.abstract || ir.include || ir.aggregate?.length || ir.scope) return undefined;
  if (spec.relations.some((r) => r.reverseOf)) return undefined;
  const hasRel = (f: Filter): boolean =>
    'rel' in f
      ? true
      : 'and' in f
        ? f.and.some(hasRel)
        : 'or' in f
          ? f.or.some(hasRel)
          : 'not' in f
            ? hasRel(f.not)
            : false;
  if (!ir.filter || hasRel(ir.filter)) return undefined;
  const conjuncts = 'and' in ir.filter ? ir.filter.and : [ir.filter];
  for (const c of conjuncts) {
    if (!('field' in c) || (c.op !== 'eq' && c.op !== 'in')) continue;
    const prop = spec.props.find((p) => p.name === c.field);
    if (!prop || prop.file || (prop.type !== 'string' && prop.type !== 'number')) continue;
    const want = prop.type === 'string' ? 'string' : 'number';
    const values = (Array.isArray(c.value) ? c.value : [c.value]) as unknown[];
    if (!values.length || !values.every((v) => typeof v === want)) continue;
    return { field: c.field, values: values as (string | number)[] };
  }
  return undefined;
}

/** Compiled relation shape, resolved once per manifest rather than per query. */
interface RelationInfo {
  name: string;
  sym: string;
  target: string;
  cardinality: 'one' | 'many';
  /** Where the link is stored: on this row for `one`, on the target rows for `many`. */
  foreignKey: string;
  /** The forward relation this one reads backwards — a read view, never a statement. */
  reverseOf?: string;
}

/**
 * One field written to an existing row — where `''` and `null` clear it, as they do in production.
 *
 * Production removes a cleared property rather than storing an empty one, so the record then has no
 * value for it: it still reads back as its declared default, and no query matches it — not
 * `{ field: '' }`, not `{ field: { not: x } }`. Here the same rule lands as the op vocabulary:
 * a cleared field emits `SET(F)` (no value) rather than `SET(F '')`.
 */
/** The ids in a relation value — a list of ids or records — or null when it is not one. '' clears. */
function idsIn(value: unknown): string[] | null {
  if (value === '' || value === null || value === undefined) return [];
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const entry of value as unknown[]) {
    const id = typeof entry === 'string' ? entry : (entry as { id?: unknown } | null)?.id;
    if (typeof id === 'string' && id) ids.push(id);
  }
  return ids;
}

/**
 * The one id a to-one relation is written as: an id, or a record standing for its id. A list is
 * refused rather than read as its first entry — it is a to-many's value, and a caller writing one to
 * a to-one has the relation's cardinality wrong, which no guess fixes for them.
 */
function toOneId(entity: string, relation: string, value: unknown): string | undefined {
  if (Array.isArray(value)) {
    throw new Error(
      `${entity}.${relation} is a to-one relation: write the one record's id, not a list (a list is a to-many's value)`,
    );
  }
  const id = typeof value === 'string' ? value : (value as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' && id ? id : undefined;
}

/** `toOneId` without the refusal — for comparisons where a wrong-typed value is no new fact. */
function toOneIdQuiet(value: unknown): string | undefined {
  const id = typeof value === 'string' ? value : (value as { id?: unknown } | null | undefined)?.id;
  return typeof id === 'string' && id ? id : undefined;
}

/**
 * `order` arrives in two dialects — the ORM's `ASC`/`DESC` and the flat `$query` dialect's
 * lowercase — because the same entity API serves both callers. Normalizing here keeps that
 * detail out of every store.
 */
function normalizeOrder(order: unknown): Record<string, 'asc' | 'desc'> | undefined {
  if (!order || typeof order !== 'object') return undefined;
  const out: Record<string, 'asc' | 'desc'> = {};
  for (const [key, dir] of Object.entries(order as Record<string, unknown>)) {
    out[key] = String(dir).toLowerCase() === 'desc' ? 'desc' : 'asc';
  }
  return out;
}

/*
  What a read may say to this backend, at each depth. A read reaches a handle in one of two spellings:
  the neutral one (`select`, `scope`), as the query adapter lowers it, or the record contract's
  (`properties`, `parent`, `DESC`), as stores and declared operations write it. Both are read here.
  Anything else used to be dropped without a word, so a read meant for another backend answered a
  different question; it is refused instead.
*/
const READ_KEYS = new Set([
  'where',
  'order',
  'limit',
  'offset',
  'include',
  'select',
  'properties',
  'scope',
  'parent',
  // What every adapter's `lower` emits. Whether a read follows the data is the method called
  // (`query` or `findAll`), so it means nothing here.
  'subscribe',
]);
const RELATION_KEYS = new Set([
  'where',
  'order',
  'limit',
  'offset',
  'select',
  'properties',
  'include',
  // The record contract's flag for reading an untyped relation's members each as its own class,
  // which is how this engine always reads them.
  'polymorphic',
]);
const PROJECTION_KEYS = new Set(['from', 'count', 'transitive', 'where', 'order', 'select', 'limit']);

/** The keys a read says that this backend does not read, as paths: `include.author.deepQuery`. */
function unreadKeys(query: Record<string, unknown>): string[] {
  const unread = Object.keys(query).filter((key) => !READ_KEYS.has(key));
  const include = query.include;
  return include && typeof include === 'object' ? [...unread, ...unreadInInclude(include, 'include')] : unread;
}

function unreadInInclude(include: object, path: string): string[] {
  const unread: string[] = [];
  for (const [key, spec] of Object.entries(include as Record<string, unknown>)) {
    if (!spec || typeof spec !== 'object') continue;
    const allowed = key.startsWith('$') ? PROJECTION_KEYS : RELATION_KEYS;
    for (const inner of Object.keys(spec)) if (!allowed.has(inner)) unread.push(`${path}.${key}.${inner}`);
    const nested = (spec as Record<string, unknown>).include;
    if (nested && typeof nested === 'object') unread.push(...unreadInInclude(nested, `${path}.${key}.include`));
  }
  return unread;
}

/** An instance carrying only what its row did: the class's field defaults stand in for nothing asked. */
function keepOnly(instance: Record<string, unknown>, row: Record<string, unknown>): void {
  for (const key of Object.keys(instance)) if (!(key in row)) delete instance[key];
}

/**
 * The records an include hydrated, each narrowed to its row where that include named a field list,
 * at every depth. Hydration builds an included record as an instance of its class, whose defaults
 * filled every field the include had left out: a card asking for a record's `src` alone got an empty
 * `altText` that reads as a real one.
 */
function narrowIncluded(instance: Record<string, unknown>, row: Record<string, unknown>, include: object): void {
  for (const [key, spec] of Object.entries(include)) {
    if (key.startsWith('$') || !spec || typeof spec !== 'object') continue;
    const { select, properties, include: nested } = spec as Record<string, unknown>;
    const narrow = Array.isArray(select ?? properties);
    const rows = row[key];
    const records = instance[key];
    const pairs: [unknown, unknown][] =
      Array.isArray(rows) && Array.isArray(records)
        ? rows.map((r, i) => [records[i], r])
        : rows && typeof rows === 'object'
          ? [[records, rows]]
          : [];
    for (const [record, from] of pairs) {
      if (!record || typeof record !== 'object' || !from || typeof from !== 'object') continue;
      if (narrow) keepOnly(record as Record<string, unknown>, from as Record<string, unknown>);
      if (nested && typeof nested === 'object') {
        narrowIncluded(record as Record<string, unknown>, from as Record<string, unknown>, nested);
      }
    }
  }
}

/**
 * An include with each relation's `properties` read as `select`, at every depth — the record
 * contract's name for a field list, which this engine read at the top of a read and ignored below it.
 */
function selectInIncludes(include: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(include).map(([key, spec]) => {
      if (!spec || typeof spec !== 'object' || key.startsWith('$')) return [key, spec];
      const { properties, include: nested, ...rest } = spec as Record<string, unknown>;
      return [
        key,
        {
          ...rest,
          ...(rest.select === undefined && Array.isArray(properties) ? { select: properties } : {}),
          ...(nested && typeof nested === 'object'
            ? { include: selectInIncludes(nested as Record<string, unknown>) }
            : {}),
        },
      ];
    }),
  );
}

/**
 * An instance this backend hands out: the neutral base contract, honestly — every row is stamped
 * with id/author/createdAt/updatedAt by the scope's provenance and hydration attaches save/delete —
 * plus the manifest-declared fields, which are dynamic here and so typed as the open remainder.
 */
export type ScopeInstance = RecordInstance & Record<string, unknown>;

/**
 * A query as this backend takes it: the contract's typed shape, or the untyped record a dynamic
 * caller (the schema renderer, a space-defined entity) passes.
 */
type AnyQuery = Record<string, unknown> | TypedEntityQuery<RecordInstance>;

export interface EntityClassLike {
  new (): Record<string, unknown>;
  entityName: string;
  findAll<Q extends TypedEntityQuery<RecordInstance>>(
    dataset: unknown,
    query?: Q | AnyQuery,
  ): Promise<(ScopeInstance & IncludeExtras<RecordInstance, IncludeOf<Q>>)[]>;
  findOne<Q extends TypedEntityQuery<RecordInstance>>(
    dataset: unknown,
    query?: Q | AnyQuery,
  ): Promise<(ScopeInstance & IncludeExtras<RecordInstance, IncludeOf<Q>>) | null>;
  create(dataset: unknown, data?: Record<string, unknown>, options?: CreateOptions): Promise<ScopeInstance>;
  update(dataset: unknown, id: string, data: Record<string, unknown>): Promise<ScopeInstance | null>;
  delete(dataset: unknown, id: string): Promise<unknown>;
  count(dataset: unknown, query?: AnyQuery): Promise<number>;
  setRelation(
    dataset: unknown,
    id: string,
    relation: string,
    targetIds: readonly string[],
    batch?: string,
  ): Promise<void>;
  addRelation(dataset: unknown, id: string, relation: string, targetId: string, batch?: string): Promise<void>;
  removeRelation(dataset: unknown, id: string, relation: string, targetId: string, batch?: string): Promise<void>;
  query<Q extends TypedEntityQuery<RecordInstance>>(
    dataset: unknown,
    query?: Q | AnyQuery,
  ): LiveQuery<Page<ScopeInstance & IncludeExtras<RecordInstance, IncludeOf<Q>>>>;
}

type Satisfies<A extends B, B> = A;
export type AssertEntityClassSatisfiesContract = Satisfies<EntityClassLike, EntityStatic<RecordInstance>>;

/**
 * Compile a manifest into entity classes backed by an ad4m-spec scope.
 *
 * The manifest carries the same weight as on the in-memory backend — the entities it names are the
 * entities reads and writes mean — and the SHAPE trees it installs are what the scope enforces on
 * its own side.
 */
export function compileEntities(manifest: EntityManifest, runtime: EntityRuntime): Record<string, EntityClassLike> {
  const classes: Record<string, EntityClassLike> = {};
  const registry = runtime.registry;

  /** Whether this compile can say what an entity declares — its own manifest's, or the core's. */
  const declaredHere = (name: string) => Boolean(manifest.entities[name] ?? CORE_MANIFEST.entities[name]);

  /** The relation map the query engine needs, for every registered entity at once. */
  const relationsFor = (): InMemoryDataset['relations'] => engineRelations(registry);

  /**
   * The parent named by id and relation, as the entity and relation holding it — what both a write
   * under a parent and a read under one need. Null when no record has that id, or its entity declares
   * no such relation (or only reads it backwards).
   */
  const relationUnder = async (
    dataset: ScopeDataset,
    parent: ParentRef,
  ): Promise<{ entity: string; relation: string; row: AnyRow } | null> => {
    const named = parent.entity
      ? (manifest.entities[parent.entity] ?? CORE_MANIFEST.entities[parent.entity])
      : undefined;
    const byName = parent.entity && !named?.abstract;
    const tables = await tablesNow(dataset, registry);
    for (const entityName of byName ? [parent.entity!] : Object.keys(tables)) {
      const row = tables[entityName]?.find((r) => r.id === parent.id);
      if (!row) continue;
      const spec = declaredHere(entityName) ? registry.get(entityName) : undefined;
      const rel = spec?.relations.find((r) => r.name === parent.relation);
      return rel && !rel.reverseOf ? { entity: entityName, relation: parent.relation, row } : null;
    }
    return null;
  };

  /*
    Instances whose relation writes are part of a create rather than writes of their own: the new
    record's relations named in its data, and the link to its parent. The create was checked as a
    whole, which is what the production adapter does too — its parent link is written with the record.
  */
  const writingCreate = new WeakSet<object>();

  /**
   * Everything an entity declares, including whatever it inherits — from the core vocabulary when
   * the parent is not in this manifest, which is the case for every space shape extending `WeNode`.
   */
  const resolved = (name: string): EntitySchema => resolvedEntity(manifest, name);

  /*
    The reverse relations, by the forward relation they read back: `responses` → `respondsTo`.
    Synthesised onto member rows at hydration — and onto shadow rows at write time, so a write's
    own check and the members a save sees both read the same links.
  */
  const linkReverseOnShadow = (forward: string, child: AnyRow, parentId: string, linked: boolean) => {
    for (const reverse of reversesOf(registry).get(forward) ?? []) {
      if (linked) child[reverse] = parentId;
      // Only if it still points here: a child since linked under another parent keeps that one.
      else if (child[reverse] === parentId) delete child[reverse];
    }
  };

  /*
    A deleted record takes every link to it with it, as it does on AD4M — `Ad4mModel.delete` removes
    the incoming links as well as its own, so a parent's `children` never names a record that is
    gone. Here a link is a statement on the *holder's* instance, so forgetting one is a
    `REMOVE(<REL> <id>)` op per holder.
  */
  const relationSymsByEntity = new Map<string, string[]>();
  for (const [name, spec] of registry) {
    relationSymsByEntity.set(
      name,
      spec.relations.filter((r) => !r.reverseOf).map((r) => r.name),
    );
  }

  /**
   * `REMOVE` ops dropping every statement that names `id`, across every row of the shadow — the
   * ops half of "the parent's list never names a record that is gone". Also edits the shadow.
   */
  const forgetLinksTo = (shadow: Record<string, AnyRow[]>, id: string): Tree[] => {
    const ops: Tree[] = [];
    for (const [entity, rows] of Object.entries(shadow)) {
      const spec = registry.get(entity);
      if (!spec) continue;
      for (const row of rows) {
        for (const rel of spec.relations) {
          if (rel.reverseOf) continue;
          const value = row[rel.name];
          if (rel.many) {
            if (Array.isArray(value) && value.includes(id)) {
              ops.push(updateOp(row.id as string, { remove: [fieldStmt(rel.sym, id)] }));
              row[rel.name] = (value as string[]).filter((v) => v !== id);
            }
          } else if (value === id) {
            // Single-value field, already checked to hold `id`: a plain clear, not a conditional one.
            ops.push(updateOp(row.id as string, { remove: [fieldStmt(rel.sym)] }));
            delete row[rel.name];
          }
        }
      }
    }
    return ops;
  };

  const datasetOf = (handle: unknown): ScopeDataset => {
    const entry = handle as ScopeDataset | undefined;
    if (!entry || typeof entry !== 'object' || !('scope' in entry)) {
      throw new Error(
        'Scope entities need the dataset handle the lifecycle port minted. ' +
          'Passing a DatasetRef (or nothing) reaches here instead — use `.handle`.',
      );
    }
    return entry;
  };

  for (const name of Object.keys(manifest.entities)) {
    const entity = resolved(name);
    const spec = registry.get(name);
    if (!spec) continue; // `registerSpecs` ran first — a missing spec is a wiring bug, not a skip
    const relations: RelationInfo[] = spec.relations.map((r) => ({
      name: r.name,
      sym: r.sym,
      target: r.target,
      cardinality: r.many ? 'many' : 'one',
      foreignKey: r.many ? manyForeignKey(name, r.name) : r.name,
      ...(r.reverseOf ? { reverseOf: r.reverseOf } : {}),
    }));
    const relationNames = new Set(relations.map((r) => r.name));
    const toOne = new Set(relations.filter((r) => r.cardinality === 'one').map((r) => r.name));
    const toMany = new Set(relations.filter((r) => r.cardinality === 'many').map((r) => r.name));
    const forwardRelation = new Map(spec.relations.filter((r) => !r.reverseOf).map((r) => [r.name, r]));
    const propSpec = new Map(spec.props.map((p) => [p.name, p]));

    /** Declared starting values — the manifest's `default`, and nothing invented on top. */
    const defaults = (): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [prop, spec_] of Object.entries(entity.properties)) {
        if (spec_.default !== undefined) out[prop] = spec_.default;
      }
      for (const relation of relations) if (relation.cardinality === 'many') out[relation.name] = [];
      return out;
    };

    /*
      A `json` property holds a value, and a row keeps its own copy of it: the caller's object is
      never the stored one, and an instance hands out a copy, so changing a value in place changes
      nothing until it is saved. Text written to one is parsed, as on every backend; see
      `writtenJsonValue`.
    */
    const jsonProps = new Set(
      Object.entries(entity.properties)
        .filter(([, spec_]) => spec_.type === 'json')
        .map(([prop]) => prop),
    );
    const stored = (data: Record<string, unknown>): Record<string, unknown> =>
      jsonProps.size
        ? Object.fromEntries(
            Object.entries(data).map(([key, value]) => [
              key,
              jsonProps.has(key) ? (writtenJsonValue(`${name}.${key}`, value) ?? null) : value,
            ]),
          )
        : data;
    const readBack = (key: string, value: unknown): unknown => {
      const read = readJsonValue(`${name}.${key}`, value);
      return read !== null && typeof read === 'object' ? structuredClone(read) : read;
    };
    const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

    /**
     * `format: 'file'` props hold content addresses: a write hands over either the string (a data
     * URI, or an address the block serializer already stored) or the raw `{data_base64, file_type}`
     * payload — what the shape store writes — which the registered file store turns into the
     * string the field carries. The signals have no file language, so this backend's store is the
     * inline data-URI one its ports registered.
     */
    const fileProps = new Set(
      Object.entries(entity.properties)
        .filter(([, spec_]) => spec_.format === 'file')
        .map(([prop]) => prop),
    );
    const fileValue = async (dataset: ScopeDataset, key: string, value: unknown): Promise<unknown> => {
      if (!fileProps.has(key) || typeof value !== 'object' || value === null) return value;
      const store = getFileStore();
      if (!store) throw new Error(`${name}.${key} is a file property but no file store is registered`);
      return store.store(dataset, value as { data_base64: string; file_type: string });
    };

    /** Instances remember where they came from, so `save()` and `delete()` need no argument. */
    const homes = new WeakMap<object, ScopeDataset>();

    /** What each instance held when it was read, so `save()` writes only what the caller changed since. */
    const loaded = new WeakMap<object, Record<string, unknown>>();

    /** A required property is refused a `''` or `null` before anything is written, as the SDK refuses it. */
    const checkClearable = (changed: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(changed)) {
        if ((value === '' || value === null) && entity.properties[key]?.required) {
          throw new Error(`Property "${key}" is required and cannot be cleared`);
        }
      }
    };

    /** The row as it stands now, for a check to read — copied before the write changes it. */
    const copied = (row: AnyRow | null) => {
      const before = row ? { ...row } : null;
      return () => before;
    };

    const checkDelete = (dataset: ScopeDataset, row: AnyRow) =>
      checkEntityWrite({ dataset, entity: name, kind: 'delete', id: row.id as string, record: copied(row) });

    /** A relation write on `instance`, unless it is part of the create that made it. */
    const checkRelation = (
      dataset: ScopeDataset,
      shadow: Record<string, AnyRow[]>,
      instance: AnyRow,
      relation: string,
      kind: 'add' | 'remove',
      entityName: string = name,
    ) => {
      if (writingCreate.has(instance)) return;
      const row = shadow[entityName]?.find((r) => r.id === instance.id);
      return checkEntityWrite({
        dataset,
        entity: entityName,
        kind,
        id: instance.id as string,
        relation,
        record: copied(row ?? null),
      });
    };

    class Entity {
      static entityName = name;

      constructor() {
        Object.assign(this, defaults());
      }

      /**
       * Emit the edits between what the read left and what the instance now holds — one UPDATE,
       * plus the relation-list rewrites, staged into the batch `batch` names.
       *
       * In a transaction the fields are taken now and written at its commit, so what is saved is
       * the instance as it stood at this call, and a record created earlier in the same group is
       * there to be saved onto by then.
       */
      async save(batch?: string): Promise<void> {
        const dataset = homes.get(this);
        if (!dataset) throw new Error(`${name}.save(): this instance was never loaded from a dataset`);
        const fields = stored({ ...(this as unknown as Record<string, unknown>) });
        await writeIn(batch, dataset, registry, async (shadow) => {
          const row = shadow[name]?.find((r) => r.id === fields.id);
          if (!row) throw new Error(`${name}.save(): row ${String(fields.id)} no longer exists`);
          const ops: Tree[] = [];
          const changed: Record<string, unknown> = {};
          const lists: Record<string, string[]> = {};
          const sets: Tree[] = [];
          for (const [key, value] of Object.entries(fields)) {
            if (typeof value === 'function' || key.startsWith('$')) continue;
            const relSpec = relations.find((r) => r.name === key);
            if (relSpec?.reverseOf) {
              // A read view — `partOf`, `respondsTo` — holds no statements; a caller that changed
              // it is told, rather than letting the edit write under a name nothing reads.
              const same =
                relSpec.cardinality === 'many'
                  ? loaded.get(this)?.[key] === value
                  : toOneIdQuiet(value) === row[key] || loaded.get(this)?.[key] === value;
              if (!same) {
                throw new Error(
                  `${name}.${key} reads ${relSpec.reverseOf} backwards and is never written — write ${relSpec.reverseOf} instead`,
                );
              }
              continue;
            }
            if (toMany.has(key)) {
              // Untouched since the read: the list as it was read is not a decision to write it back.
              if (loaded.get(this)?.[key] === value) continue;
              const ids = idsIn(value);
              const now = idsIn(row[key]);
              if (ids && (ids.length !== now?.length || ids.some((one, i) => one !== now[i]))) lists[key] = ids;
              continue;
            }
            if (jsonProps.has(key)) {
              if (!sameJson(row[key], value)) changed[key] = value;
              continue;
            }
            // A to-one relation written in an edit is stored as the one id it points at.
            if (toOne.has(key) && value !== '' && value !== null) {
              const id = toOneId(name, key, value);
              if (!id) continue;
              if (row[key] === id) continue;
              changed[key] = id;
              continue;
            }
            // Only what the caller changed since the read: a default standing in for a cleared field
            // is not a change, and must not write the field back.
            if (row[key] === value || loaded.get(this)?.[key] === value) continue;
            changed[key] = value;
          }
          if (!Object.keys(changed).length && !Object.keys(lists).length) return [];
          if (Object.keys(changed).length) {
            checkClearable(changed);
            await checkEntityWrite({
              dataset: dataset,
              entity: name,
              kind: 'edit',
              id: row.id as string,
              data: changed,
              record: copied(row),
            });
            for (const [key, raw] of Object.entries(changed)) {
              const prop = propSpec.get(key);
              const rel = forwardRelation.get(key);
              if (raw === '' || raw === null) {
                // A cleared field is a `SET` with no value — the same state `create` writes by
                // omitting the statement.
                sets.push(fieldStmt(prop?.sym ?? rel!.sym));
                delete row[key];
              } else {
                const value = await fileValue(dataset, key, raw);
                const encoded = prop ? encodeField(prop.type, value) : (value as string);
                sets.push(fieldStmt(prop?.sym ?? rel!.sym, encoded));
                row[key] = value;
              }
            }
            row.updatedAt = new Date().toISOString();
            ops.push(updateOp(row.id as string, { set: sets }));
          }
          for (const [key, ids] of Object.entries(lists)) {
            const relation = relations.find((r) => r.name === key)!;
            ops.push(...(await applySetList(dataset, shadow, row, relation, ids)));
          }
          // What was just saved is the new baseline, so changing a field back is a change again.
          loaded.set(this, fields);
          return ops;
        });
      }

      async delete(batch?: string): Promise<void> {
        const dataset = homes.get(this);
        if (!dataset) throw new Error(`${name}.delete(): this instance was never loaded from a dataset`);
        const id = (this as unknown as AnyRow).id as string;
        await writeIn(batch, dataset, registry, async (shadow) => {
          const rows = shadow[name] ?? [];
          const index = rows.findIndex((r) => r.id === id);
          const ops: Tree[] = [];
          if (index >= 0) {
            await checkDelete(dataset, rows[index]);
            rows.splice(index, 1);
            ops.push(deleteOp(id));
          }
          ops.push(...forgetLinksTo(shadow, id));
          return ops;
        });
      }

      static hydrate(dataset: ScopeDataset, row: AnyRow): Entity {
        const instance = new Entity() as Entity & Record<string, unknown>;
        homes.set(instance, dataset);
        for (const [key, value] of Object.entries(row)) {
          if (key.startsWith('__')) continue;
          const relation = relations.find((r) => r.name === key);
          const target = relation?.target ? classes[relation.target] : undefined;
          /*
            A hydrated relation comes back as rows; give the caller instances, so a related model
            behaves like one rather than like a plain object that happens to have fields.

            **An id is not a row.** A to-many relation that was not `include`d holds the ids it
            links, and a string handed to `hydrate` is spread character by character — so reading
            `column.arranges` without an include answered with a list of objects keyed `'0'`, `'1'`,
            `'2'`, each carrying one letter of an id. Nothing threw.
          */
          if (jsonProps.has(key)) {
            instance[key] = readBack(key, value);
            continue;
          }
          if (relation && target && value && typeof value === 'object') {
            const asEntity = target as unknown as typeof Entity;
            const hydrateOne = (entry: unknown) =>
              entry && typeof entry === 'object' ? asEntity.hydrate(dataset, entry as AnyRow) : entry;
            instance[key] = Array.isArray(value) ? value.map(hydrateOne) : hydrateOne(value);
            continue;
          }
          instance[key] = value;
        }
        loaded.set(instance, { ...instance });
        return instance;
      }

      static async rowsFor(dataset: ScopeDataset, query: Record<string, unknown> = {}): Promise<AnyRow[]> {
        const unread = unreadKeys(query);
        if (unread.length) {
          throw new Error(
            `${name}: the scope backend does not read ${unread.join(', ')}. Refused rather than ` +
              'answered as if it were not there, which is how a field list sent under the wrong name ' +
              'went unnoticed: a read the query adapter lowered carries only names its backend reads.',
          );
        }
        // `select` is the template dialect; `properties` is the record contract's name for the same list.
        const { where, order, limit, offset, include: asked, select = query.properties, parent } = query;
        const include = asked ? selectInIncludes(asked as Record<string, unknown>) : undefined;
        /*
          A parent named by id and relation — the ORM's `parent` — read as the drill-down it is.
          A parent that holds nothing through that relation has no children.
        */
        let scope = query.scope;
        if (parent && typeof parent === 'object') {
          const named = parent as ParentScope;
          const under = await relationUnder(dataset, named);
          if (!under) return [];
          scope = {
            anchor: under.entity,
            via: under.relation,
            anchorId: under.row.id,
            ...(named.levels ? { levels: named.levels } : {}),
            ...(named.transitive ? { transitive: true } : {}),
          };
        }
        const { ir, unsupported } = compileQuery({
          entity: name,
          ...(where ? { where: where as Record<string, unknown> } : {}),
          ...(normalizeOrder(order) ? { order: normalizeOrder(order) } : {}),
          ...(typeof limit === 'number' ? { limit } : {}),
          ...(typeof offset === 'number' ? { offset } : {}),
          ...(include ? { include } : {}),
          ...(Array.isArray(select) ? { select: select as string[] } : {}),
          ...(scope ? { scope: scope as Parameters<typeof compileQuery>[0]['scope'] } : {}),
        });
        if (unsupported.length) {
          throw new Error(
            `${name}: query uses ${unsupported.join(', ')}, which the neutral query IR does not carry. ` +
              'Surfacing it beats answering a different question than the one asked.',
          );
        }
        const spec = registry.get(name);
        const test = runtime.pushDown !== false && spec ? pushableTest(ir, spec) : undefined;
        const pattern = test && spec ? pushedPatternFor(spec, test) : undefined;
        if (spec && pattern) {
          // The scope narrows the table; the engine answers the whole query over it (see pushableTest).
          const rows = await pushedRows(dataset, spec, pattern);
          return executeQueryIR(ir, { tables: { [name]: rows }, relations: relationsFor() });
        }
        const data: InMemoryDataset = {
          tables: await tablesNow(dataset, registry),
          relations: relationsFor(),
        };
        return executeQueryIR(ir, data);
      }

      /**
       * Rows as instances. Under a field selection an instance carries only what was selected, as any
       * backend's does: the class's field defaults would otherwise stand in for fields the query never
       * asked for, and an empty title reads as a real one.
       */
      static async read(dataset: ScopeDataset, query: Record<string, unknown>): Promise<Entity[]> {
        const narrowed = Array.isArray(query.select ?? query.properties);
        const include = query.include as Record<string, unknown> | undefined;
        return (await Entity.rowsFor(dataset, query)).map((row) => {
          const instance = Entity.hydrate(dataset, row) as Entity & Record<string, unknown>;
          if (narrowed) keepOnly(instance, row);
          if (include) narrowIncluded(instance, row, include);
          return instance;
        });
      }

      static async findAll(handle: unknown, query: Record<string, unknown> = {}): Promise<Entity[]> {
        const dataset = datasetOf(handle);
        await runtime.readGate?.();
        return Entity.read(dataset, query);
      }

      static async findOne(handle: unknown, query: Record<string, unknown> = {}): Promise<Entity | null> {
        const found = await Entity.findAll(handle, { ...query, limit: 1 });
        return found[0] ?? null;
      }

      /**
       * Write one record — now, or at the commit of the transaction `options.batchId` names.
       *
       * The id is minted now either way, so the instance handed back carries it at once and a later
       * write in the same group can name it (`CREATE`'s `ID` child lets the caller's id stand on
       * both scope implementations). Everything else — the id check, the write check, the record
       * landing, its relations and its parent link — is the write, and waits for the commit with
       * the rest of the group.
       */
      static async create(
        handle: unknown,
        data: Record<string, unknown> = {},
        options?: CreateOptions,
      ): Promise<Entity> {
        const dataset = datasetOf(handle);
        // A record's id is not one of its values. Refused rather than honoured or dropped.
        if ('id' in data) {
          throw new Error(`${name}.create(): "id" is not a field — pass the id a caller chose as the "id" option`);
        }
        // A to-one given as a list is refused before anything is written.
        for (const [key, value] of Object.entries(data)) if (toOne.has(key) && value != null) toOneId(name, key, value);
        const chosen = options?.id;
        if (chosen !== undefined && (typeof chosen !== 'string' || !chosen)) {
          throw new Error(`${name}.create(): the "id" option must be a non-empty string`);
        }
        const now = new Date().toISOString();
        const row: AnyRow = {
          id: chosen ?? `urn:uuid:${crypto.randomUUID()}`,
          __subjectClass: name,
          author: runtime.selfId() ?? '',
          timestamp: now,
          createdAt: now,
          updatedAt: now,
        };
        for (const [key, value] of Object.entries(defaults())) {
          if (value === '' || value === null) continue;
          row[key] = value;
        }
        for (const [key, value] of Object.entries(stored(data))) {
          if (relationNames.has(key)) continue;
          if (value === '' || value === null) continue;
          row[key] = value;
        }
        const instance = Entity.hydrate(dataset, row);
        await writeIn(options?.batchId, dataset, registry, async (shadow) => {
          // Judged when the row would land, so an earlier create in the same group counts too.
          for (const rows of Object.values(shadow)) {
            if (rows.some((r) => r.id === row.id)) throw new RecordExistsError(row.id as string);
          }
          await checkEntityWrite({ dataset: handle, entity: name, kind: 'create', data, record: () => null });
          // The create's statements: every field that landed on the row, encoded — file payloads
          // through the registered store so the field carries its address string, not an object.
          const statements: Tree[] = [];
          for (const [key, raw] of Object.entries(row)) {
            if (
              key === 'id' ||
              key.startsWith('__') ||
              key === 'author' ||
              key === 'timestamp' ||
              key === 'createdAt' ||
              key === 'updatedAt'
            ) {
              continue;
            }
            const prop = propSpec.get(key);
            if (!prop) continue; // relations are linked through their own ops
            const value = await fileValue(dataset, key, raw);
            if (value !== raw) row[key] = value;
            statements.push(fieldStmt(prop.sym, encodeField(prop.type, value)));
          }
          (shadow[name] ??= []).push(row);
          const ops = [createOp(name, row.id as string, statements)];
          writingCreate.add(instance);
          try {
            for (const more of await Entity.linkNamedRelations(instance, data, shadow)) ops.push(...more);
          } finally {
            writingCreate.delete(instance);
          }
          if (options?.parent) {
            for (const more of await Entity.linkUnderParent(dataset, options.parent, row.id as string, shadow)) {
              ops.push(...more);
            }
          }
          return ops;
        });
        return instance;
      }

      /**
       * The relation links named in a create's data, as ops — `ADD`/`SET` clauses on the new
       * instance plus the members' bookkeeping on the shadow. Returns ops rather than emitting.
       */
      private static async linkNamedRelations(
        instance: Entity,
        data: Record<string, unknown>,
        shadow: Record<string, AnyRow[]>,
      ): Promise<Tree[][]> {
        const out: Tree[][] = [];
        for (const [key, value] of Object.entries(data)) {
          if (!relationNames.has(key) || value == null) continue;
          const relation = relations.find((r) => r.name === key)!;
          if (relation.reverseOf) {
            throw new Error(
              `${name}.${key} reads ${relation.reverseOf} backwards and is never written — write ${relation.reverseOf} instead`,
            );
          }
          if (relation.cardinality === 'one') {
            const id = toOneId(name, key, value);
            if (id)
              out.push(
                await applyAdd(datasetOfHandle(instance), shadow, instance as unknown as AnyRow, relation, id, true),
              );
            continue;
          }
          for (const one of Array.isArray(value) ? value : [value]) {
            const id = typeof one === 'string' ? one : (one as AnyRow | null)?.id;
            if (typeof id === 'string' && id) {
              out.push(
                await applyAdd(datasetOfHandle(instance), shadow, instance as unknown as AnyRow, relation, id, true),
              );
            }
          }
        }
        return out;
      }

      /** The parent link of a create, as ops on the parent's instance. */
      private static async linkUnderParent(
        dataset: ScopeDataset,
        parent: ParentRef,
        childId: string,
        shadow: Record<string, AnyRow[]>,
      ): Promise<Tree[][]> {
        const named = parent.entity
          ? (manifest.entities[parent.entity] ?? CORE_MANIFEST.entities[parent.entity])
          : undefined;
        const byName = parent.entity && !named?.abstract;
        for (const entityName of byName ? [parent.entity!] : Object.keys(shadow)) {
          const row = shadow[entityName]?.find((r) => r.id === parent.id);
          if (!row) continue;
          const rel = registry.get(entityName)?.relations.find((r) => r.name === parent.relation);
          if (!rel || rel.reverseOf) return [];
          const relation: RelationInfo = {
            name: rel.name,
            sym: rel.sym,
            target: rel.target,
            cardinality: rel.many ? 'many' : 'one',
            foreignKey: rel.many ? manyForeignKey(entityName, rel.name) : rel.name,
          };
          // The link is checked as an 'add' on the parent — the create marked the child, not it.
          return [await applyAdd(dataset, shadow, row, relation, childId, false, entityName)];
        }
        return [];
      }

      /**
       * Edit one record by id: the record read, the fields set on it and saved — the instance's own
       * `save()`, as AD4M's static update is.
       */
      static async update(handle: unknown, id: string, data: Record<string, unknown>): Promise<Entity | null> {
        const dataset = datasetOf(handle);
        const tables = await tablesNow(dataset, registry);
        const row = tables[name]?.find((r) => r.id === id);
        if (!row) return null;
        const instance = Entity.hydrate(dataset, row);
        Object.assign(instance, data);
        await instance.save();
        // The save bumped the cache — read the row back post-write, not the pre-write snapshot.
        const fresh = (await tablesNow(dataset, registry))[name]?.find((r) => r.id === id);
        return fresh ? Entity.hydrate(dataset, fresh) : null;
      }

      static async setRelation(
        handle: unknown,
        id: string,
        relation: string,
        targetIds: readonly string[],
        batch?: string,
      ) {
        await Entity.viaAccessor(handle, id, relation, 'set', [...targetIds], batch);
      }

      static async addRelation(handle: unknown, id: string, relation: string, targetId: string, batch?: string) {
        await Entity.viaAccessor(handle, id, relation, 'add', targetId, batch);
      }

      static async removeRelation(handle: unknown, id: string, relation: string, targetId: string, batch?: string) {
        await Entity.viaAccessor(handle, id, relation, 'remove', targetId, batch);
      }

      private static async viaAccessor(
        handle: unknown,
        id: string,
        relation: string,
        verb: 'set' | 'add' | 'remove',
        argument: unknown,
        batch?: string,
      ): Promise<void> {
        const info = relations.find((r) => r.name === relation);
        if (!info) {
          throw new Error(
            `${name}.${verb}Relation(): "${relation}" is not a relation of ${name}. ` +
              `It declares: ${[...relationNames].join(', ') || '(none)'}.`,
          );
        }
        if (info.reverseOf) {
          throw new Error(
            `${name}.${verb}Relation(): "${relation}" reads ${info.reverseOf} backwards — write ${info.reverseOf} instead`,
          );
        }
        if (info.cardinality === 'one') {
          throw new Error(
            `${name}.${verb}Relation(): "${relation}" is a to-one relation. The relation writes are ` +
              'for to-many relations; set a single link through the record itself.',
          );
        }
        const dataset = datasetOf(handle);
        await writeIn(batch, dataset, registry, async (shadow) => {
          const row = shadow[name]?.find((r) => r.id === id);
          // Not an error: a record deleted between reading it and arranging it is the ordinary race,
          // and the caller's intent — "this record's relation should read like that" — is satisfied
          // by there being no such record.
          if (!row) return [];
          if (verb === 'set') return applySetList(dataset, shadow, row, info, argument as string[]);
          const relatedId = typeof argument === 'string' ? argument : (argument as { id?: string } | null)?.id;
          if (!relatedId) return [];
          return verb === 'add'
            ? applyAdd(dataset, shadow, row, info, relatedId, false)
            : applyRemove(dataset, shadow, row, info, relatedId, false);
        });
      }

      /** Static delete by id — deleting what does not exist is a no-op, as with instance delete. */
      static async delete(handle: unknown, id: string): Promise<void> {
        const dataset = datasetOf(handle);
        const shadow = copyTables(await tablesNow(dataset, registry));
        const rows = shadow[name] ?? [];
        const index = rows.findIndex((r) => r.id === id);
        const ops: Tree[] = [];
        if (index >= 0) {
          await checkDelete(dataset, rows[index]);
          rows.splice(index, 1);
          ops.push(deleteOp(id));
        }
        ops.push(...forgetLinksTo(shadow, id));
        await emitOps(dataset, ops);
      }

      static async count(handle: unknown, query: Record<string, unknown> = {}): Promise<number> {
        return (await Entity.findAll(handle, query)).length;
      }

      /**
       * A live query: it opens on the current results, then reads again on every write to this
       * dataset — its own, and whatever a LIVE ask pushed — and makes a new snapshot when the
       * result differs.
       */
      static query(handle: unknown, q: Record<string, unknown> = {}) {
        const dataset = datasetOf(handle);
        return createLiveQuery({
          read: async () => {
            await runtime.readGate?.();
            return { results: await Entity.read(dataset, q) };
          },
          watch: (onChange) => {
            // Own writes notify through the listener set; other views' writes push through the
            // LIVE asks — both land as the same re-read.
            dataset.listeners.add(onChange);
            let stop: (() => void) | undefined;
            let cancelled = false;
            void watchDataset(dataset, registry, onChange).then((unsub) => {
              if (cancelled) unsub();
              else stop = unsub;
            });
            return () => {
              cancelled = true;
              dataset.listeners.delete(onChange);
              stop?.();
            };
          },
        });
      }
    }

    /** The instance's dataset, for the ops helpers that need the scope back. */
    const datasetOfHandle = (instance: Entity): ScopeDataset => homes.get(instance)!;

    /**
     * One relation write's ops plus its shadow edit — `add`/`set`/`remove` share it so they can
     * never disagree about what writing a relation means (or with the shadow the checks read).
     *
     * `holder` is the row or instance the link lands on; the shadow row it mirrors is found by id,
     * and a write on a record that is no longer there lands nothing — the caller's intent is met
     * by there being no such record, as a relation write onto a deleted row is on every backend.
     */
    const applyAdd = async (
      dataset: ScopeDataset,
      shadow: Record<string, AnyRow[]>,
      holder: AnyRow,
      relation: RelationInfo,
      relatedId: string,
      skipCheck: boolean,
      holderEntity: string = name,
    ): Promise<Tree[]> => {
      const holderRow = shadow[holderEntity]?.find((r) => r.id === holder.id);
      if (!holderRow) return [];
      if (!skipCheck) await checkRelation(dataset, shadow, holder, relation.name, 'add', holderEntity);
      if (relation.cardinality === 'one') {
        holderRow[relation.foreignKey] = relatedId;
        holder[relation.name] = relatedId;
        return [updateOp(holder.id as string, { set: [fieldStmt(relation.sym, relatedId)] })];
      }
      const current = Array.isArray(holder[relation.name]) ? (holder[relation.name] as string[]) : [];
      if (current.includes(relatedId)) return [];
      holder[relation.name] = [...current, relatedId];
      holderRow[relation.name] = holder[relation.name];
      const member = findRow(shadow, relation.target || undefined, relatedId);
      if (member) {
        member[relation.foreignKey] = holder.id;
        linkReverseOnShadow(relation.name, member, holder.id as string, true);
      }
      return [updateOp(holder.id as string, { add: [fieldStmt(relation.sym, relatedId)] })];
    };

    const applyRemove = async (
      dataset: ScopeDataset,
      shadow: Record<string, AnyRow[]>,
      holder: AnyRow,
      relation: RelationInfo,
      relatedId: string | undefined,
      skipCheck: boolean,
      holderEntity: string = name,
    ): Promise<Tree[]> => {
      const holderRow = shadow[holderEntity]?.find((r) => r.id === holder.id);
      if (!holderRow) return [];
      if (!skipCheck) await checkRelation(dataset, shadow, holder, relation.name, 'remove', holderEntity);
      if (relation.cardinality === 'one') {
        delete holderRow[relation.foreignKey];
        delete holder[relation.name];
        return [updateOp(holder.id as string, { set: [fieldStmt(relation.sym)] })];
      }
      const current = Array.isArray(holder[relation.name]) ? (holder[relation.name] as string[]) : [];
      holder[relation.name] = current.filter((id) => id !== relatedId);
      holderRow[relation.name] = holder[relation.name];
      const member = relatedId ? findRow(shadow, relation.target || undefined, relatedId) : undefined;
      if (member) {
        if (member[relation.foreignKey] === holder.id) delete member[relation.foreignKey];
        linkReverseOnShadow(relation.name, member, holder.id as string, false);
      }
      return relatedId === undefined
        ? []
        : [updateOp(holder.id as string, { remove: [fieldStmt(relation.sym, relatedId)] })];
    };

    const applySetList = async (
      dataset: ScopeDataset,
      shadow: Record<string, AnyRow[]>,
      holder: AnyRow,
      relation: RelationInfo,
      next: string[],
    ): Promise<Tree[]> => {
      const holderRow = shadow[name]?.find((r) => r.id === holder.id);
      if (!holderRow) return [];
      const current = Array.isArray(holderRow[relation.name]) ? (holderRow[relation.name] as string[]) : [];
      // Setting the list adds what is new and removes what is gone, so it is checked as each.
      if (next.some((id) => !current.includes(id))) await checkRelation(dataset, shadow, holder, relation.name, 'add');
      if (current.some((id) => !next.includes(id)))
        await checkRelation(dataset, shadow, holder, relation.name, 'remove');
      const rowsOf = (id: string): AnyRow | undefined => findRow(shadow, relation.target || undefined, id);
      for (const id of current) {
        if (next.includes(id)) continue;
        const member = rowsOf(id);
        if (member) {
          if (member[relation.foreignKey] === holder.id) delete member[relation.foreignKey];
          linkReverseOnShadow(relation.name, member, holder.id as string, false);
        }
      }
      for (const id of next) {
        const member = rowsOf(id);
        if (member) {
          member[relation.foreignKey] = holder.id;
          linkReverseOnShadow(relation.name, member, holder.id as string, true);
        }
      }
      holder[relation.name] = next;
      holderRow[relation.name] = next;
      // `REMOVE(REL)` clears the emitter's statements, then `ADD` writes the list in order.
      return [
        updateOp(holder.id as string, {
          remove: [fieldStmt(relation.sym)],
          add: next.map((id) => fieldStmt(relation.sym, id)),
        }),
      ];
    };

    Object.defineProperty(Entity, 'name', { value: name });

    // Relation helpers, named after the relation the way the ORM names them: `screenshots` →
    // `addScreenshots` / `getScreenshots` / `removeScreenshots`.
    for (const relation of relations) {
      const suffix = relation.name.charAt(0).toUpperCase() + relation.name.slice(1);
      const proto = Entity.prototype as unknown as Record<string, unknown>;

      if (relation.reverseOf) {
        // A read view offers `get` only — `partOf`, `respondsTo`, `inThread`, `extractedFrom` are
        // populated by hydration from the forward side, so writes to them refuse.

        proto[`get${suffix}`] = async function (this: AnyRow): Promise<unknown> {
          const dataset = homes.get(this);
          if (!dataset || !relation.target) return null;
          const target = classes[relation.target] as unknown as { hydrate(d: ScopeDataset, r: AnyRow): unknown };
          const row = (await tablesNow(dataset, registry))[relation.target]?.find((r) => r.id === this[relation.name]);
          return row ? target.hydrate(dataset, row) : null;
        };
        for (const verb of ['add', 'remove', 'set']) {
          proto[`${verb}${suffix}`] = (): Promise<never> => {
            return Promise.reject(
              new Error(
                `${name}.${relation.name} reads ${relation.reverseOf} backwards and is never written — write ${relation.reverseOf} instead`,
              ),
            );
          };
        }
        continue;
      }

      proto[`add${suffix}`] = async function (this: AnyRow, related: unknown, batch?: string): Promise<void> {
        const dataset = homes.get(this);
        if (!dataset) throw new Error(`${name}.add${suffix}(): this instance was never loaded from a dataset`);
        const relatedId = typeof related === 'string' ? related : (related as AnyRow)?.id;
        if (typeof relatedId !== 'string' || !relatedId)
          throw new Error(`${name}.add${suffix}(): expected a related instance or its id`);
        await writeIn(batch, dataset, registry, async (shadow) => {
          const row = shadow[name]?.find((r) => r.id === this.id);
          if (!row) return [];
          const ops = await applyAdd(dataset, shadow, row, relation, relatedId, false);
          // The caller's instance shows the link it just wrote, as the in-memory one does.
          this[relation.name] = row[relation.name];
          return ops;
        });
      };

      proto[`get${suffix}`] = async function (this: AnyRow): Promise<unknown> {
        const dataset = homes.get(this);
        if (!dataset || !relation.target) return relation.cardinality === 'one' ? null : [];
        const target = classes[relation.target] as unknown as { hydrate(d: ScopeDataset, r: AnyRow): unknown };
        const tables = await tablesNow(dataset, registry);
        const rows = tables[relation.target] ?? [];
        if (relation.cardinality === 'one') {
          const row = rows.find((r) => r.id === this[relation.name]);
          return row ? target.hydrate(dataset, row) : null;
        }
        return rows.filter((r) => r[relation.foreignKey] === this.id).map((r) => target.hydrate(dataset, r));
      };

      proto[`remove${suffix}`] = async function (this: AnyRow, related: unknown, batch?: string): Promise<void> {
        const dataset = homes.get(this);
        if (!dataset) return;
        await writeIn(batch, dataset, registry, async (shadow) => {
          const relatedId = typeof related === 'string' ? related : (related as AnyRow)?.id;
          const row = shadow[name]?.find((r) => r.id === this.id);
          if (!row || typeof relatedId !== 'string') return [];
          const ops = await applyRemove(dataset, shadow, row, relation, relatedId, false);
          this[relation.name] = row[relation.name];
          return ops;
        });
      };

      /*
        The whole list at once, in this order — the accessor an *ordered* relation is written through.
        A `REMOVE(REL)` + `ADD(REL id…)` pair: per-author statement replacement is all the scope's
        update vocabulary offers, and the shadow keeps the member keys in step.
      */
      if (relation.cardinality === 'many') {
        proto[`set${suffix}`] = async function (this: AnyRow, related: unknown[], batch?: string): Promise<void> {
          const dataset = homes.get(this);
          if (!dataset) throw new Error(`${name}.set${suffix}(): this instance was never loaded from a dataset`);
          await writeIn(batch, dataset, registry, async (shadow) => {
            const next = (Array.isArray(related) ? related : [])
              .map((entry) => (typeof entry === 'string' ? entry : (entry as AnyRow)?.id))
              .filter((id): id is string => typeof id === 'string' && id.length > 0);
            const row = shadow[name]?.find((r) => r.id === this.id);
            if (!row) return [];
            const ops = await applySetList(dataset, shadow, row, relation, next);
            this[relation.name] = row[relation.name];
            return ops;
          });
        };
      } else {
        /*
          A to-one relation is pointed rather than listed, and AD4M's `@HasOne` offers `set<Name>` for
          it — `space.setBoard(board)`, `space.setRoot(collection)`. Without the same accessor here, a
          store written against that worked on one backend and threw on the other.
        */
        proto[`set${suffix}`] = proto[`add${suffix}`];
      }
    }

    classes[name] = Entity as unknown as EntityClassLike;
  }

  return classes;
}
