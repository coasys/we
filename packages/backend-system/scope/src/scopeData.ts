/**
 * The signal layer: everything this backend says to a `Scope`, and how the answers come back.
 *
 * A We dataset is an ad4m-spec scope. Every record is an instance tree; every field or relation is
 * a statement the instance carries. This module holds the whole correspondence:
 *
 * - **Hydration** — one `ASK /SYM(<f:F>|…|.)*` per declared entity: the alternation-of-captures
 *   pattern that returns every statement of every instance of a shape in one answer. Matches decode
 *   to plain rows (`id`/`author`/`createdAt`/`updatedAt` from INSTANCE provenance, fields from
 *   capture children), and the to-many foreign keys + reverse relations the query engine reads are
 *   synthesised across the decoded tables — the same two-sided bookkeeping the in-memory backend
 *   writes eagerly, derived here at read time.
 * - **Writes** — `EMIT CREATE(SHAPE name, ID id, …fields)`, `UPDATE(INSTANCE id, SET/ADD/REMOVE)`,
 *   `DELETE(INSTANCE id)`, and `BATCH` for a transaction's staged writes. A REFUSAL becomes an
 *   Error — never dropped.
 * - **Live** — one LIVE ask per declared entity; a pushed re-answer fires the dataset's listeners.
 * - **Transactions** — `runScopeTransaction` stages writes, replays them against a shadow of the
 *   hydrated tables (so a write check sees the group's own writes, as the contract requires), then
 *   lands them as one `EMIT BATCH`.
 *
 * Value encodings the signals have no TYPE for: `datetime` and `json` ride as strings, JSON
 * prefixed `json:` — recorded in MAPPING.md.
 */
import {
  child,
  emit as emitSignal,
  emitBatch,
  handleOf,
  isRefusal,
  matchAddress,
  matchList,
  receiptIds,
  refusalKind,
  refusalMessage,
  refusalWhat,
  type Scope,
  symbolName,
  t,
  type Tree,
} from '@ad4m-spec/core';
import type { EntityManifest, EntitySchema, ScalarType } from '@we/backend-shared';
import { getFileStore } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { InMemoryDataset, InMemoryRelation, Row } from '@we/query';

export type AnyRow = Row & Record<string, unknown>;
export type Tables = Record<string, AnyRow[]>;

/** The dataset handle the scope lifecycle mints — `scope` is the store. */
export interface ScopeDataset {
  /** The scope's address — also the entity registry's `uuid` key. */
  id: string;
  uuid: string;
  name?: string;
  sharedUri?: string;
  scope: Scope;
  /** Hydration cache: bumped by every own emit and every live push. */
  cache: { epoch: number; tables?: Promise<Tables> };
  /** Local write listeners — mirrors the in-memory backend's per-dataset notify. */
  listeners: Set<() => void>;
}

// ─── Entity specs: what a manifest declares, as symbols ───────────────────────

export interface PropSpec {
  name: string;
  sym: string;
  type: ScalarType;
  /** `format: 'file'`: the field holds a file address the file store resolves on read. */
  file?: boolean;
}

export interface RelSpec {
  name: string;
  sym: string;
  target: string;
  many: boolean;
  ordered: boolean;
  /** Set when this relation reads another's link backwards — never a shape field of its own. */
  reverseOf?: string;
}

export interface EntitySpec {
  name: string;
  /** The shape's ceptr symbol (`symbolName(name)`). */
  sym: string;
  classIri?: string;
  abstract?: boolean;
  props: PropSpec[];
  relations: RelSpec[];
  /** Capture-label → prop/relation lookup, built once per spec. */
  byCapture: Map<string, PropSpec | RelSpec>;
}

/** The spec registry one backend shares: entity name → what its shape and fields are called. */
export type SpecRegistry = Map<string, EntitySpec>;

/** Everything an entity declares, including what it inherits (as the in-memory `resolved`). */
export function resolvedEntity(manifest: EntityManifest, name: string): EntitySchema {
  const entity = manifest.entities[name] ?? CORE_MANIFEST.entities[name];
  if (!entity) throw new Error(`manifest: "${name}" is not declared here or in the core vocabulary`);
  const parent = entity.extends ? resolvedEntity(manifest, entity.extends) : undefined;
  if (!parent) return entity;
  return {
    ...entity,
    properties: { ...parent.properties, ...entity.properties },
    relations: { ...parent.relations, ...entity.relations },
  };
}

/** The class IRI a manifest entity binds to — its `flag` value, `namespace` prefix, or `we://<name>` minted. */
export function classIriOf(name: string, entity: EntitySchema): string {
  if (entity.flag) return entity.flag.value;
  return entity.namespace ? `${entity.namespace}${name}` : `we://${name.charAt(0).toLowerCase()}${name.slice(1)}`;
}

/** Compile a manifest's entities into the spec registry (idempotent — a redeclare overwrites). */
export function registerSpecs(manifest: EntityManifest, registry: SpecRegistry): SpecRegistry {
  for (const name of Object.keys(manifest.entities)) {
    const entity = resolvedEntity(manifest, name);
    const spec: EntitySpec = {
      name,
      sym: symbolName(name),
      classIri: classIriOf(name, entity),
      abstract: entity.abstract,
      props: Object.entries(entity.properties).map(([propName, p]) => ({
        name: propName,
        sym: symbolName(propName),
        type: p.type,
        ...(p.format === 'file' ? { file: true } : {}),
      })),
      relations: Object.entries(entity.relations).map(([relName, r]) => ({
        name: relName,
        sym: symbolName(relName),
        target: r.target,
        many: r.cardinality !== 'one',
        ordered: r.ordered === true,
        ...(r.reverseOf ? { reverseOf: r.reverseOf } : {}),
      })),
      byCapture: new Map(),
    };
    for (const f of [...spec.props, ...spec.relations.filter((r) => !r.reverseOf)]) {
      spec.byCapture.set(f.name, f);
    }
    registry.set(name, spec);
  }
  return registry;
}

/** The relation map the shared query engine needs, for every registered entity at once. */
export function engineRelations(registry: SpecRegistry): NonNullable<InMemoryDataset['relations']> {
  const out: NonNullable<InMemoryDataset['relations']> = {};
  for (const spec of registry.values()) {
    out[spec.name] ??= {};
    for (const rel of spec.relations) {
      out[spec.name][rel.name] = {
        target: rel.target,
        cardinality: rel.many ? 'many' : 'one',
        foreignKey: rel.many ? manyForeignKey(spec.name, rel.name) : rel.name,
        ...(rel.ordered ? { ordered: true } : {}),
      } satisfies InMemoryRelation;
    }
  }
  return out;
}

export const manyForeignKey = (entity: string, relation: string) => `__${entity}_${relation}`;

// ─── Value encoding ─────────────────────────────────────────────────────────

const JSON_PREFIX = 'json:';

/** A field's stored literal: scalars pass through; `json` is a `json:`-prefixed string. */
export function encodeField(type: ScalarType, value: unknown): string | number | boolean {
  if (type === 'json') return JSON_PREFIX + JSON.stringify(value ?? null);
  if (type === 'number' || type === 'boolean') return value as number | boolean;
  return String(value);
}

/** Back from a statement's literal — `json:` decodes, a malformed one stays a string. */
export function decodeField(type: ScalarType, value: unknown): unknown {
  if (type === 'json' && typeof value === 'string' && value.startsWith(JSON_PREFIX)) {
    try {
      return JSON.parse(value.slice(JSON_PREFIX.length));
    } catch {
      return value;
    }
  }
  return value;
}

// ─── Hydration: ASK → rows ──────────────────────────────────────────────────

/**
 * The alternation-of-captures hydration pattern: one star over `<f:F>|…|.`, which captures every
 * statement of every declared field on every matching instance — the idiom that lets one ask
 * hydrate a whole table (several `*<cap>` stars would starve each other).
 */
export function patternFor(spec: EntitySpec): string {
  const captures = spec.relations.filter((r) => !r.reverseOf).map((r) => `<${r.name}:${r.sym}>`);
  captures.unshift(...spec.props.map((p) => `<${p.name}:${p.sym}>`));
  if (!captures.length) return `/${spec.sym}`;
  return `/${spec.sym}(${[...captures, '.'].join('|')})*`;
}

// ─── Push-down: a filter the scope runs ───────────────────────────────────────

/**
 * The one filter a read hands the scope: a value test on a scalar property, captured so the row
 * still carries the field. `eq` → `<f:F="v">`, `in` → `<f:F={"a","b"}>`.
 */
export interface PushedTest {
  field: string;
  values: (string | number)[];
}

/**
 * The hydration pattern narrowed by one value test, `/E(<all>*, <f:F="v">, <all>*)`. Both scopes
 * run it: memory-scope as a Semtrex sequence (the test child between two star groups), the AD4M
 * adapter as `where.F` in its `modelQuery`. Only `=` and `{…}` are pushed — a range or `~` inside
 * a capture is refused by the adapter, and outside one the memory scope consumes the child
 * uncaptured.
 */
export function pushedPatternFor(spec: EntitySpec, test: PushedTest): string | undefined {
  const field = spec.props.find((p) => p.name === test.field);
  if (!field || !test.values.length) return undefined;
  const captures = [
    ...spec.props.map((p) => `<${p.name}:${p.sym}>`),
    ...spec.relations.filter((r) => !r.reverseOf).map((r) => `<${r.name}:${r.sym}>`),
  ];
  const star = `(${[...captures, '.'].join('|')})*`;
  const lit = (v: string | number) => (typeof v === 'number' ? String(v) : JSON.stringify(v));
  const value = test.values.length === 1 ? lit(test.values[0]) : `{${test.values.map(lit).join(',')}}`;
  return `/${spec.sym}(${star},<${field.name}:${field.sym}=${value}>,${star})`;
}

/**
 * One MATCH whose captures may repeat (two star groups, or an adapter that reports a capture per
 * group): every label's statements concatenated in order, an identical statement kept once.
 */
export function mergeCaptures(match: Tree): Tree {
  const order: string[] = [];
  const merged = new Map<string, Tree[]>();
  const seen = new Map<string, Set<string>>();
  const rest: Tree[] = [];
  for (const c of match.children ?? []) {
    if (c.symbol === 'INSTANCE' || c.symbol === 'SHAPE' || !c.children) {
      rest.push(c);
      continue;
    }
    if (!merged.has(c.symbol)) {
      order.push(c.symbol);
      merged.set(c.symbol, []);
      seen.set(c.symbol, new Set());
    }
    for (const stmt of c.children) {
      const key = JSON.stringify([stmt.symbol, stmt.value, stmt.provenance?.author, stmt.provenance?.time]);
      if (seen.get(c.symbol)!.has(key)) continue;
      seen.get(c.symbol)!.add(key);
      merged.get(c.symbol)!.push(stmt);
    }
  }
  return { ...match, children: [...rest, ...order.map((sym) => t(sym, undefined, ...merged.get(sym)!))] };
}

/** File-format fields: the stored address back as the data URI a read hands out. */
export async function resolveFiles(dataset: ScopeDataset, spec: EntitySpec, rows: AnyRow[]): Promise<void> {
  const files = getFileStore();
  if (!files) return;
  await Promise.all(
    spec.props
      .filter((p) => p.file)
      .flatMap((p) =>
        rows.map(async (row) => {
          const v = row[p.name];
          // A `literal:` address is its own content: AD4M reads it back already decoded, as the
          // signed expression `{author, timestamp, data}` with the file JSON in `data`.
          if (v && typeof v === 'object' && typeof (v as { data?: unknown }).data === 'string') {
            try {
              const file = JSON.parse((v as { data: string }).data) as { file_type?: string; data_base64?: string };
              if (file.data_base64) row[p.name] = `data:${file.file_type ?? ''};base64,${file.data_base64}`;
            } catch {
              /* not a file: left as read */
            }
            return;
          }
          if (typeof v !== 'string' || !v || v.startsWith('data:')) return;
          const file = await files.fetch(dataset, v).catch(() => null);
          if (file) row[p.name] = `data:${file.file_type};base64,${file.data_base64}`;
        }),
      ),
  );
}

/** Whether the scope's DESCRIBE carries a SHAPE of this name. */
export async function hasShape(dataset: ScopeDataset, name: string): Promise<boolean> {
  const answer = await dataset.scope.send(t('DESCRIBE'));
  if (isRefusal(answer)) return true;
  const dna = answer.children?.find((c) => c.symbol === 'SOCIAL_DNA');
  return (dna?.children ?? []).some(
    (c) => c.symbol === 'SHAPE' && c.children?.some((k) => k.symbol === 'NAME' && k.value === name),
  );
}

/** The rows a pushed pattern answers, decoded as a hydrated table's are. */
export async function pushedRows(dataset: ScopeDataset, spec: EntitySpec, pattern: string): Promise<AnyRow[]> {
  const answer = await dataset.scope.send(t('ASK', undefined, t('PATTERN', pattern)));
  if (isRefusal(answer) && !(await hasShape(dataset, spec.name))) return [];
  if (isRefusal(answer)) {
    throw new Error(
      `push-down ${spec.name}: ${refusalKind(answer)} ${refusalWhat(answer)} ${refusalMessage(answer) ?? ''}`,
    );
  }
  const rows = matchList(answer)
    .map((m) => decodeMatch(spec, mergeCaptures(m)))
    .filter((r): r is AnyRow => r !== undefined);
  await resolveFiles(dataset, spec, rows);
  return rows;
}

const isProp = (f: PropSpec | RelSpec): f is PropSpec => (f as PropSpec).type !== undefined;

const timeOf = (prov: { time?: string } | undefined): string => prov?.time ?? '';

/**
 * One MATCH → one row. `id`/`author`/`createdAt`/`timestamp` come from the INSTANCE child's value
 * and provenance (the create's); `updatedAt` is the newest statement time the match reports.
 * Single-valued fields take the newest statement (multi-author scopes let several coexist — the
 * record reads last-write-wins); to-many relations keep statement order, which is the order the
 * members were assigned.
 */
export function decodeMatch(spec: EntitySpec, match: Tree): AnyRow | undefined {
  const id = matchAddress(match);
  if (id === undefined) return undefined;
  const inst = child(match, 'INSTANCE');
  const prov = inst?.provenance;
  const createdAt = timeOf(prov);
  let updatedAt = createdAt;

  const row: AnyRow = {
    id,
    __subjectClass: spec.name,
    author: prov?.author ?? '',
    timestamp: createdAt,
    createdAt,
    updatedAt,
  };

  // Newest statement wins per single-valued field; relations collect all their statements.
  const singles = new Map<string, { time: string; value: unknown }>();
  for (const cap of match.children ?? []) {
    if (cap.symbol === 'INSTANCE' || cap.symbol === 'SHAPE') continue;
    const field = spec.byCapture.get(cap.symbol);
    if (!field) continue;
    const statements = cap.children ?? [];
    for (const stmt of statements) {
      const t0 = timeOf(stmt.provenance);
      if (t0 > updatedAt) updatedAt = t0;
    }
    if (isProp(field)) {
      for (const stmt of statements) {
        const t0 = timeOf(stmt.provenance);
        const cur = singles.get(field.name);
        if (!cur || t0 >= cur.time) {
          singles.set(field.name, { time: t0, value: stmt.value });
        }
      }
    } else if (field.many) {
      const ids = statements.map((s) => s.value).filter((v): v is string => typeof v === 'string' && v.length > 0);
      row[field.name] = ids;
    } else {
      const latest = statements.reduce<Tree | undefined>(
        (best, s) => (timeOf(s.provenance) >= timeOf(best?.provenance) ? s : best),
        undefined,
      );
      if (latest && typeof latest.value === 'string' && latest.value) row[field.name] = latest.value;
    }
  }
  for (const [key, held] of singles) {
    const field = spec.byCapture.get(key) as PropSpec;
    row[key] = decodeField(field.type, held.value);
  }
  row.updatedAt = updatedAt;
  return row;
}

/** The forward relation an entity's `reverseOf` view reads backwards — e.g. `partOf` ← `children`. */
export function reversesOf(registry: SpecRegistry): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const spec of registry.values()) {
    for (const rel of spec.relations) {
      if (!rel.reverseOf) continue;
      const names = out.get(rel.reverseOf) ?? [];
      if (!names.includes(rel.name)) names.push(rel.name);
      out.set(rel.reverseOf, names);
    }
  }
  return out;
}

/** A row by id — in its entity's table, or in any table for an untyped reach. */
export function findRow(tables: Tables, entity: string | undefined, id: string): AnyRow | undefined {
  if (entity) return tables[entity]?.find((r) => r.id === id);
  for (const rows of Object.values(tables)) {
    const found = rows.find((r) => r.id === id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Hydrate every registered entity's table in parallel — one ASK per concrete entity, then the
 * two-sided link bookkeeping the engine reads is synthesised across the decoded rows: each
 * to-many statement gives its member the `__<entity>_<relation>` foreign key and every declared
 * reverse view (the `respondsTo`/`partOf`/`inThread` fields) its value.
 */
export async function hydrateTables(dataset: ScopeDataset, registry: SpecRegistry): Promise<Tables> {
  const specs = [...registry.values()].filter((s) => !s.abstract);
  const answers = await Promise.all(
    specs.map((spec) => dataset.scope.send(t('ASK', undefined, t('PATTERN', patternFor(spec))))),
  );
  const tables: Tables = {};
  // An entity the scope has no shape for holds no records: its ask is refused (the symbol is not in
  // the scope's table), and the AD4M backend reads such a class as empty too. Anything else refused
  // is an error. DESCRIBE says which, once, only when something was refused.
  let described: Set<string> | undefined;
  if (answers.some(isRefusal)) {
    const answer = await dataset.scope.send(t('DESCRIBE'));
    const dna = isRefusal(answer) ? undefined : answer.children?.find((c) => c.symbol === 'SOCIAL_DNA');
    described = new Set(
      (dna?.children ?? [])
        .filter((c) => c.symbol === 'SHAPE')
        .map((c) => c.children?.find((k) => k.symbol === 'NAME')?.value)
        .filter((n): n is string => typeof n === 'string'),
    );
  }
  answers.forEach((answer, i) => {
    const spec = specs[i];
    if (isRefusal(answer) && described && !described.has(spec.name)) {
      tables[spec.name] = [];
      return;
    }
    if (isRefusal(answer)) {
      throw new Error(
        `hydrate ${spec.name}: ${refusalKind(answer)} ${refusalWhat(answer)} ${refusalMessage(answer) ?? ''}`,
      );
    }
    tables[spec.name] = matchList(answer)
      .map((match) => decodeMatch(spec, match))
      .filter((r): r is AnyRow => r !== undefined);
  });

  // File fields hold an address (`RESOLVE PUT`'s receipt); a read hands back the content as a data
  // URI, as the AD4M backend's file properties read. Inline data URIs are already content.
  await Promise.all(specs.map((spec) => resolveFiles(dataset, spec, tables[spec.name] ?? [])));

  // A to-many statement's member carries the holder under the relation's foreign key — the second
  // half of the membership the engine reads — and each declared reverse view (`partOf`, `respondsTo`,
  // `inThread`, `extractedFrom`) is projected from the forward relation it names, whichever table
  // the holder sits in.
  for (const spec of specs) {
    for (const rel of spec.relations) {
      if (rel.reverseOf || !rel.many) continue;
      const fk = manyForeignKey(spec.name, rel.name);
      for (const row of tables[spec.name] ?? []) {
        for (const id of (row[rel.name] as string[] | undefined) ?? []) {
          const member = findRow(tables, rel.target || undefined, id);
          if (member) member[fk] = row.id;
        }
      }
    }
    for (const rel of spec.relations) {
      if (!rel.reverseOf) continue;
      for (const rows of Object.values(tables)) {
        for (const row of rows) {
          const forward = row[rel.reverseOf];
          const ids: string[] = Array.isArray(forward)
            ? (forward as string[])
            : typeof forward === 'string' && forward
              ? [forward]
              : [];
          for (const id of ids) {
            // A view is a field of the entity that declares it (as a SHACL getter is on AD4M): only
            // that entity's rows carry it.
            const member = findRow(tables, spec.name, id);
            if (!member) continue;
            if (rel.many) member[manyForeignKey(spec.name, rel.name)] = row.id;
            else member[rel.name] = row.id;
          }
        }
      }
    }
  }
  return tables;
}

/** The dataset's tables, cached per epoch — a write or a live push bumps it. */
export function tablesNow(dataset: ScopeDataset, registry: SpecRegistry): Promise<Tables> {
  const cache = dataset.cache;
  cache.tables ??= hydrateTables(dataset, registry);
  return cache.tables;
}

/** Every table's rows copied deep enough that a write to a copy cannot reach the store's answer. */
export function copyTables(tables: Tables): Tables {
  const copy: Tables = {};
  for (const [entity, rows] of Object.entries(tables)) {
    copy[entity] = rows.map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [key, Array.isArray(value) ? [...(value as unknown[])] : value]),
        ) as AnyRow,
    );
  }
  return copy;
}

/** The tables changed outside this backend's own writes — every cached read re-asks. */
export function bumpEpoch(dataset: ScopeDataset): void {
  dataset.cache.epoch += 1;
  dataset.cache.tables = undefined;
}

// ─── Writes: ops as trees ───────────────────────────────────────────────────

/** A field statement: `F v` for a value, bare `F` inside a clearing SET/REMOVE. */
export function fieldStmt(sym: string, value?: string | number | boolean): Tree {
  return value === undefined ? t(sym) : t(sym, value);
}

/** `CREATE ( SHAPE "Name", ID id, …statements )`. */
export function createOp(shapeName_: string, id: string, statements: Tree[]): Tree {
  return t('CREATE', undefined, t('SHAPE', shapeName_), t('ID', id), ...statements);
}

/**
 * `UPDATE ( INSTANCE id, SET(…), REMOVE(…), ADD(…) )` — clauses with no children are dropped.
 * REMOVE precedes ADD on purpose: the scope applies clauses in order, and a list rewrite is a
 * `REMOVE(REL)` clearing the emitter's statements followed by the new members' `ADD`s — emitted in
 * the other order the REMOVE would take back out what the ADD just wrote.
 */
export function updateOp(id: string, clauses: { set?: Tree[]; add?: Tree[]; remove?: Tree[] }): Tree {
  const kids: Tree[] = [t('INSTANCE', id)];
  if (clauses.set?.length) kids.push(t('SET', undefined, ...clauses.set));
  if (clauses.remove?.length) kids.push(t('REMOVE', undefined, ...clauses.remove));
  if (clauses.add?.length) kids.push(t('ADD', undefined, ...clauses.add));
  return t('UPDATE', undefined, ...kids);
}

export function deleteOp(id: string): Tree {
  return t('DELETE', undefined, t('INSTANCE', id));
}

/**
 * Emit ops — one `BATCH` when there are several — and throw on a REFUSAL. The epoch bump and the
 * local listeners fire after the scope accepts, so watchers see the landed state.
 */
export async function emitOps(dataset: ScopeDataset, ops: Tree[]): Promise<string[]> {
  if (!ops.length) return [];
  const signal = ops.length === 1 ? emitSignal({ ops }) : emitBatch({ ops });
  const answer = await dataset.scope.send(signal);
  if (isRefusal(answer)) {
    throw new Error(
      `${refusalKind(answer)}: ${refusalWhat(answer)}${refusalMessage(answer) ? ` — ${refusalMessage(answer)}` : ''}`,
    );
  }
  bumpEpoch(dataset);
  for (const listener of [...dataset.listeners]) listener();
  return receiptIds(answer);
}

// ─── Live: one LIVE ask per entity ───────────────────────────────────────────

/**
 * Watch the dataset: a LIVE ask per registered entity, each push firing `onChange`. Membership is
 * only half the signal — the hydration pattern carries every field's captures, so a statement-level
 * edit changes the answer's hash and pushes too (a bare `/<SYM>` ask would not).
 */
export async function watchDataset(
  dataset: ScopeDataset,
  registry: SpecRegistry,
  onChange: () => void,
): Promise<() => void> {
  const specs = [...registry.values()].filter((s) => !s.abstract);
  const answers = await Promise.all(
    specs.map((spec) => dataset.scope.send(t('ASK', undefined, t('PATTERN', patternFor(spec)), t('LIVE')))),
  );
  const unsubs: (() => void)[] = [];
  const handles: string[] = [];
  answers.forEach((answer, i) => {
    if (isRefusal(answer)) return;
    const handle = handleOf(answer);
    if (!handle) return;
    handles.push(handle);
    unsubs.push(
      dataset.scope.on(handle, () => {
        bumpEpoch(dataset);
        onChange();
      }),
    );
    void i;
  });
  return () => {
    for (const unsub of unsubs) unsub();
    for (const handle of handles) {
      void dataset.scope.send(t('CANCEL', undefined, t('HANDLE', handle)));
    }
  };
}

// ─── Transactions ───────────────────────────────────────────────────────────

/** One write a transaction has staged: validated and applied against the shadow at commit. */
export interface StagedWrite {
  dataset: ScopeDataset;
  registry: SpecRegistry;
  /** Reads the shadow, runs its check, applies itself to it, and returns the ops it needs. */
  apply(shadow: Tables): Promise<Tree[]>;
}

/** The write groups open now, by the token their writes carry. */
const openTransactions = new Map<string, StagedWrite[]>();

export function stagedIn(batch: unknown): StagedWrite[] | undefined {
  return typeof batch === 'string' ? openTransactions.get(batch) : undefined;
}

/** Make `write` now, or stage it in `batch`'s group when that is open. */
export async function writeIn(
  batch: unknown,
  dataset: ScopeDataset,
  registry: SpecRegistry,
  write: (shadow: Tables) => Promise<Tree[]>,
): Promise<void> {
  const staged = stagedIn(batch);
  if (staged) {
    staged.push({ dataset, registry, apply: write });
  } else {
    // A copy of the hydrated state: the write rehearses its ops on it without touching the cache.
    const shadow = copyTables(await tablesNow(dataset, registry));
    const ops = await write(shadow);
    await emitOps(dataset, ops);
  }
}

/** Commits run one at a time, so two of them can never interleave op building. */
let committing: Promise<unknown> = Promise.resolve();

/**
 * Make a group's staged writes as one `EMIT BATCH` per touched dataset.
 *
 * Each write's `apply` runs its check against a shadow of the hydrated tables and applies itself
 * to it, so the next write in the group is judged against what the group has already written — the
 * contract's "the write check sees the group's own writes", kept here even though the scope has no
 * speculative mode. All checks complete before anything is emitted, so a refused write lands
 * nothing. The scope then judges the batch itself — atomically on memory-scope; adapter-ad4m
 * applies a BATCH's ops in sequence (see MAPPING.md).
 */
export function commit(staged: StagedWrite[]): Promise<void> {
  const run = async () => {
    const byDataset = new Map<ScopeDataset, { shadow: Tables; ops: Tree[] }>();
    for (const write of staged) {
      let entry = byDataset.get(write.dataset);
      if (!entry) {
        entry = { shadow: copyTables(await tablesNow(write.dataset, write.registry)), ops: [] };
        byDataset.set(write.dataset, entry);
      }
      entry.ops.push(...(await write.apply(entry.shadow)));
    }
    for (const [dataset, entry] of byDataset) await emitOps(dataset, entry.ops);
  };
  const done = committing.then(run, run);
  committing = done.catch(() => {});
  return done;
}

/**
 * This backend's transaction runner, registered by its ports — the same contract the in-memory
 * runner keeps: staged writes commit together or not at all; reads inside see committed state only.
 */
export function makeScopeTransactionRunner(_registry: SpecRegistry) {
  return async function runScopeTransaction<R>(
    _dataset: unknown,
    run: (tx: { batchId?: string }) => Promise<R>,
  ): Promise<R> {
    const batchId = `batch:${crypto.randomUUID()}`;
    const staged: StagedWrite[] = [];
    openTransactions.set(batchId, staged);
    let result: R;
    try {
      result = await run({ batchId });
    } finally {
      openTransactions.delete(batchId);
    }
    await commit(staged);
    return result;
  };
}
