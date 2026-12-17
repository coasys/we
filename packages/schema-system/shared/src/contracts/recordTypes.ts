import { isExpressionToken } from '@we/expressions';

import { NAMED_REQUIRE_KEYS, writesRequires } from '../requiresShape';

/**
 * The record types, workflows and operations a template names, and the fields it reads and writes on
 * each type: what `meta.requires.recordTypes` / `workflows` / `operations` resolve, and what an install
 * checks against a space.
 *
 * A type is named by a query's `entity` (one name or a literal list) where the query reads the space
 * (no `dataset`), and by the first argument of `record.create` / `record.update` / `record.delete`. A
 * drag source's `entity` (`props.drag`, a `we-draggable`'s props) is not a name the template asks of
 * the space: it tells a drop target what was dragged.
 * Fields are read through a query's `where`, `select`, `include` and `order`, and written through the
 * fields object `record.create` and `record.update` are given.
 *
 * A name computed at run time (`entity: { $: 'row.relation.target' }`) is generic over the space's
 * types, as an operation's `{ category: 'any' }` is: an inspector or a record form for whatever record
 * is in front of it. It names no type, so nothing is required for it; it is counted, so a report can
 * say a template works over any type.
 *
 * Field reads written in expressions over query results (`item.title`) are not attributed: an
 * expression does not say which type a name holds. So the field list is what a template is known to
 * use, never more than it uses.
 */
export interface NamedRecordTypes {
  /** By type name, the fields read and written, with the first place each type was named. */
  types: Map<string, { at: string; reads: Set<string>; writes: Set<string> }>;
  /** Places a type is chosen at run time. */
  computed: string[];
  /** By workflow name, the first place it was named. */
  workflows: Map<string, string>;
  /** By operation path (`<namespace>.<name>`), the first place it was named. */
  operations: Map<string, string>;
}

const WHERE_COMBINATORS = new Set(['and', 'or', 'not']);
/** A record's own keys (Records spec, "Record metadata"): never a field a type declares. */
const RECORD_METADATA = new Set(['id', 'type', 'author', 'createdAt', 'updatedAt']);
const RECORD_VERBS = new Set(['record.create', 'record.update', 'record.delete']);
/** The workflows contract's actions whose first argument names a workflow. */
const WORKFLOW_ACTIONS = new Set(['workflows.start', 'workflows.save', 'workflows.remove']);

export function recordTypesNamedBy(schema: unknown): NamedRecordTypes {
  const types: NamedRecordTypes['types'] = new Map();
  const computed: string[] = [];
  const workflows = new Map<string, string>();
  const operations = new Map<string, string>();

  const type = (name: string, at: string) => {
    let entry = types.get(name);
    if (!entry) types.set(name, (entry = { at, reads: new Set(), writes: new Set() }));
    return entry;
  };
  const fieldsOfWhere = (where: unknown, into: Set<string>) => {
    if (Array.isArray(where)) return where.forEach((w) => fieldsOfWhere(w, into));
    if (!where || typeof where !== 'object' || isExpressionToken(where)) return;
    for (const [key, value] of Object.entries(where)) {
      if (WHERE_COMBINATORS.has(key)) fieldsOfWhere(value, into);
      else if (!key.startsWith('$')) into.add(key);
    }
  };
  const fieldNames = (value: unknown): string[] => {
    if (typeof value === 'string') return [value];
    if (Array.isArray(value)) return value.flatMap(fieldNames);
    if (value && typeof value === 'object' && !isExpressionToken(value)) {
      const by = (value as { by?: unknown; field?: unknown }).by ?? (value as { field?: unknown }).field;
      return typeof by === 'string' ? [by] : [];
    }
    return [];
  };

  const query = (node: Record<string, unknown>, at: string) => {
    const names =
      typeof node.entity === 'string'
        ? [node.entity]
        : Array.isArray(node.entity)
          ? node.entity.filter((n): n is string => typeof n === 'string')
          : [];
    if (isExpressionToken(node.entity)) computed.push(at);
    // An empty name is a form opened on no kind yet (`{ entity: '' }`): it names nothing.
    for (const name of names.filter(Boolean)) {
      const entry = type(name, at);
      fieldsOfWhere(node.where, entry.reads);
      for (const f of fieldNames(node.select)) entry.reads.add(f);
      for (const f of fieldNames(node.order)) entry.reads.add(f);
      if (node.include && typeof node.include === 'object' && !isExpressionToken(node.include))
        for (const f of Object.keys(node.include)) entry.reads.add(f);
    }
  };

  const invoke = (node: Record<string, unknown>, at: string) => {
    const ref = node.$invoke as string;
    const args: unknown[] = Array.isArray(node.args) ? (node.args as unknown[]) : [];
    if (RECORD_VERBS.has(ref)) {
      const name = args[0];
      if (typeof name !== 'string' || !name) {
        if (isExpressionToken(name)) computed.push(at);
        return;
      }
      const entry = type(name, at);
      const fields = ref === 'record.create' ? args[1] : ref === 'record.update' ? args[2] : undefined;
      if (fields && typeof fields === 'object' && !Array.isArray(fields) && !isExpressionToken(fields))
        for (const f of Object.keys(fields)) entry.writes.add(f);
      return;
    }
    if (WORKFLOW_ACTIONS.has(ref) && typeof args[0] === 'string' && args[0]) {
      if (!workflows.has(args[0])) workflows.set(args[0], at);
      return;
    }
    if (ref.startsWith('ops.')) {
      const path = ref.slice(4);
      if (!operations.has(path)) operations.set(path, at);
    }
  };

  const walk = (value: unknown, at: string, dragged = false): void => {
    if (Array.isArray(value)) return value.forEach((entry, i) => walk(entry, `${at}[${i}]`));
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (isExpressionToken(node)) return;
    if (typeof node.$invoke === 'string') invoke(node, at);
    // A query reads the space unless it names another dataset.
    if ('entity' in node && node.dataset === undefined && !dragged) query(node, at);
    for (const [key, entry] of Object.entries(node)) {
      /*
        A drag source's `entity` (`props.drag`, a `we-draggable`'s props) says what kind of record is
        being dragged, for whatever it is dropped on. It asks nothing of the space's types, and the
        record may be another dataset's.
      */
      const drag = (key === 'drag' && at.endsWith('props')) || (key === 'props' && node.type === 'we-draggable');
      walk(entry, at ? `${at}.${key}` : key, drag);
    }
  };
  walk(schema, '');
  return { types, computed, workflows, operations };
}

/** The alias lists a template writes in `meta.requires`: name in the body to IRI. */
export interface RequiredNames {
  recordTypes: Record<string, string>;
  workflows: Record<string, string>;
  operations: Record<string, string>;
}

/** `meta.requires.recordTypes` / `workflows` / `operations`, each read as name → IRI, empty where absent. */
export function requiredNames(schema: unknown): RequiredNames {
  const requires = (schema as { meta?: { requires?: Record<string, unknown> } } | null)?.meta?.requires;
  const list = (value: unknown): Record<string, string> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>).filter(
            (e): e is [string, string] => typeof e[1] === 'string',
          ),
        )
      : {};
  return {
    recordTypes: list(requires?.recordTypes),
    workflows: list(requires?.workflows),
    operations: list(requires?.operations),
  };
}

/** What one type a template names needs of a space: its IRI and the fields it uses, by field IRI. */
export interface RecordTypeNeed {
  iri: string;
  /** By field name: the field's IRI, and whether the template writes it. */
  fields: Record<string, { iri: string; write: boolean }>;
}

/** Where the fields of a listed type get their IRIs when a template is judged. */
export interface RecordTypeSources {
  /** WE's built-in types, by name: IRI and field IRIs. */
  core: Record<string, { iri: string; fields: Record<string, string> }>;
  /** Types the template's own bundle declares, by name. */
  own?: Record<string, { iri: string; fields: Record<string, string> }>;
  /**
   * Field IRIs of any other listed type, where the space or a catalog knows them. Without it, a listed
   * type's field is formed under the type's IRI namespace by the Records rule.
   */
  listed?: (iri: string) => Record<string, string> | undefined;
}

/**
 * Every type a template names, resolved through `requires.recordTypes` to what it needs of a space; and
 * the names it does not list, which a validator refuses and an install cannot satisfy. A built-in type
 * or one the template's own bundle brings is no exception: the list says which IRI each name means, and
 * the bundle or WE is what satisfies the entry. Their manifests give the fields' IRIs where the listed
 * IRI is theirs.
 */
export function recordTypeNeeds(
  schema: unknown,
  sources: RecordTypeSources,
): { needs: Record<string, RecordTypeNeed>; unresolved: { name: string; at: string }[] } {
  const named = recordTypesNamedBy(schema);
  const listed = requiredNames(schema).recordTypes;
  const needs: Record<string, RecordTypeNeed> = {};
  const unresolved: { name: string; at: string }[] = [];
  for (const [name, use] of named.types) {
    const iri = listed[name];
    if (iri === undefined) {
      unresolved.push({ name, at: use.at });
      continue;
    }
    const known = [sources.own?.[name], sources.core[name]].find((source) => source?.iri === iri);
    const fieldIris = known?.fields ?? sources.listed?.(iri) ?? {};
    const namespace = iri.slice(0, iri.length - name.length);
    const fields: RecordTypeNeed['fields'] = {};
    for (const field of new Set([...use.reads, ...use.writes]))
      if (!RECORD_METADATA.has(field))
        fields[field] = { iri: fieldIris[field] ?? `${namespace}${field}`, write: use.writes.has(field) };
    needs[name] = { iri, fields };
  }
  return { needs, unresolved };
}

/**
 * What names mean where a template is being written or installed, by kind: name (for an operation, its
 * path `<namespace>.<name>`) to IRI. WE's built-in types and operations, a module's, the bundle carrying
 * the template, the space's own types. What fills a template's lists in, and what an entry naming one of
 * them is compared against.
 */
export interface NameSources {
  recordTypes: Readonly<Record<string, string>>;
  workflows: Readonly<Record<string, string>>;
  operations: Readonly<Record<string, string>>;
}

/** The three lists, each a kind of name a template body uses. */
export const NAME_KINDS = NAMED_REQUIRE_KEYS;
export type NameKind = (typeof NAME_KINDS)[number];

/** Each name a template uses and its `requires` does not list, by kind, with the first place it is used. */
export type UnlistedNames = Record<NameKind, { name: string; at: string }[]>;

/**
 * The record types, workflows and operations a template names that its `meta.requires` does not list.
 * Every one is an error once `requires` is written, whoever provides it: a template that leaves its
 * bundle, or is drawn by a host other than WE, has only the list to say what it needs.
 */
export function unlistedNames(schema: unknown): UnlistedNames {
  const named = recordTypesNamedBy(schema);
  const listed = requiredNames(schema);
  const missing = (kind: NameKind, uses: Iterable<[string, string]>) =>
    [...uses].filter(([name]) => listed[kind][name] === undefined).map(([name, at]) => ({ name, at }));
  return {
    recordTypes: missing(
      'recordTypes',
      [...named.types].map(([name, use]) => [name, use.at]),
    ),
    workflows: missing('workflows', named.workflows),
    operations: missing('operations', named.operations),
  };
}

/**
 * The template with its `meta.requires.recordTypes`, `workflows` and `operations` filled in from its
 * body: every name it uses that the list lacks, at the IRI `sources` give it. The walk is where the
 * list comes from; the list is what a host checks. An entry already written is kept, and a name no
 * source knows is left out, for the validator to report.
 *
 * Only a template that writes `requires` is filled: one that does not is written for one host, and
 * starting a `requires` for it would hold it to every other list at once. The same object comes back
 * when there is nothing to add.
 */
export function withRequiredNames<T>(schema: T, sources: Partial<NameSources>): T {
  if (!writesRequires(schema) || typeof (schema as { meta: { requires: unknown } }).meta.requires !== 'object')
    return schema;
  const unlisted = unlistedNames(schema);
  const meta = (schema as { meta: { requires: Record<string, unknown> } }).meta;
  let requires: Record<string, unknown> | undefined;
  for (const kind of NAME_KINDS) {
    const add: Record<string, string> = {};
    for (const { name } of unlisted[kind]) {
      const iri = sources[kind]?.[name];
      if (iri !== undefined) add[name] = iri;
    }
    if (!Object.keys(add).length) continue;
    requires ??= { ...meta.requires };
    requires[kind] = { ...requiredNames(schema)[kind], ...add };
  }
  return requires ? { ...schema, meta: { ...meta, requires } } : schema;
}

/** Several sources as one, the first to know a name winning: the bundle's own before WE's, say. */
export function mergeNameSources(...sources: (Partial<NameSources> | undefined)[]): NameSources {
  const merged: NameSources = { recordTypes: {}, workflows: {}, operations: {} };
  for (const kind of NAME_KINDS) {
    const into: Record<string, string> = {};
    for (const source of sources) for (const [name, iri] of Object.entries(source?.[kind] ?? {})) into[name] ??= iri;
    merged[kind] = into;
  }
  return merged;
}
