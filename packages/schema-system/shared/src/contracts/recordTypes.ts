import { isExpressionToken } from '@we/expressions';

/**
 * The record types, workflows and operations a template names, and the fields it reads and writes on
 * each type: what `meta.requires.recordTypes` / `workflows` / `operations` resolve, and what an install
 * checks against a space.
 *
 * A type is named by a query's `entity` (one name or a literal list) where the query reads the space
 * (no `dataset`), and by the first argument of `record.create` / `record.update` / `record.delete`.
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
    for (const name of names) {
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
      if (typeof name !== 'string') {
        if (isExpressionToken(name)) computed.push(at);
        return;
      }
      const entry = type(name, at);
      const fields = ref === 'record.create' ? args[1] : ref === 'record.update' ? args[2] : undefined;
      if (fields && typeof fields === 'object' && !Array.isArray(fields) && !isExpressionToken(fields))
        for (const f of Object.keys(fields)) entry.writes.add(f);
      return;
    }
    if (WORKFLOW_ACTIONS.has(ref) && typeof args[0] === 'string') {
      if (!workflows.has(args[0])) workflows.set(args[0], at);
      return;
    }
    if (ref.startsWith('ops.')) {
      const path = ref.slice(4);
      if (!operations.has(path)) operations.set(path, at);
    }
  };

  const walk = (value: unknown, at: string): void => {
    if (Array.isArray(value)) return value.forEach((entry, i) => walk(entry, `${at}[${i}]`));
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (isExpressionToken(node)) return;
    if (typeof node.$invoke === 'string') invoke(node, at);
    // A query reads the space unless it names another dataset.
    if ('entity' in node && node.dataset === undefined) query(node, at);
    for (const [key, entry] of Object.entries(node)) walk(entry, at ? `${at}.${key}` : key);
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

/** Where a name's meaning comes from when a template is judged. */
export interface RecordTypeSources {
  /** Types the template can count on without listing them (WE's built-ins), by name: IRI and field IRIs. */
  core: Record<string, { iri: string; fields: Record<string, string> }>;
  /** Types the template's own bundle declares, by name. */
  own?: Record<string, { iri: string; fields: Record<string, string> }>;
  /**
   * Field IRIs of a type listed only in `requires.recordTypes`, where the space or a catalog knows them.
   * Without it, a listed type's field is formed under the type's IRI namespace by the Records rule.
   */
  listed?: (iri: string) => Record<string, string> | undefined;
}

/**
 * Every type a template names, resolved to what it needs of a space; and the names that resolve to
 * nothing (neither built in, declared by its bundle, nor listed in `requires.recordTypes`). The second list
 * is what a validator refuses and an install cannot satisfy.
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
    const known = sources.own?.[name] ?? (listed[name] === undefined ? sources.core[name] : undefined);
    const iri = known?.iri ?? listed[name];
    if (iri === undefined) {
      unresolved.push({ name, at: use.at });
      continue;
    }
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
