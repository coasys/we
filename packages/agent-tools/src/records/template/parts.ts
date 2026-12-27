/**
 * Parts — a piece of a template kept to use again: a node, and what it reads from the template's
 * root, carried on it so it works wherever it is put.
 *
 * A node of a template rarely stands alone. Its lists read the root's queries (`local.books`), its
 * buttons set the root's local state, and inside a list it reads the row it is drawn for (`book`).
 * Lifting it means taking the first two with it — the queries and local state it names are hoisted
 * onto it, where any node may carry them — and refusing the third: a name bound by a list around it
 * has no meaning once it is out of that list, so the list is what should be kept instead.
 *
 * Pure: no store, no network. The tool that keeps a part (`library.ts`) adds the example rows.
 */
import { type LocalStateField, type SchemaNode, stripNodeIds, type TemplateSchema } from '@we/schema-shared';

type Fields = Record<string, unknown>;
type Node = SchemaNode & { $queries?: Fields; $localState?: Fields; props?: Fields; id?: string };

/** The handlers that name a local field directly, rather than through `local.`. */
const LOCAL_HANDLERS = ['$setLocal', '$toggleLocal', '$toggleLocalIn', '$callLocal', '$resetLocal'];
/** The structural nodes that bind a name for what they draw, by their `as`. */
const BINDERS = new Set(['$each', '$single', '$agent']);

const isNode = (value: unknown): value is Node =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  typeof (value as { type?: unknown }).type === 'string';

/** Every node under `node`, itself first, with the names the binders above it bind (outermost first). */
function walk(node: unknown, visit: (node: Node, bound: string[]) => boolean | void, bound: string[] = []): void {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit, bound);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (isNode(node)) {
    if (visit(node, bound) === false) return;
    const as = BINDERS.has(node.type ?? '') ? node.props?.as : undefined;
    const inner = typeof as === 'string' && as ? [...bound, as] : bound;
    for (const [key, value] of Object.entries(node)) {
      if (key === '$queries' || key === '$localState' || key === 'meta') continue;
      walk(value, visit, key === 'props' || key === 'children' || key === 'routes' ? inner : bound);
    }
    return;
  }
  for (const value of Object.values(node)) walk(value, visit, bound);
}

/** Every expression string under `value`, and every local field a handler names. */
function reads(value: unknown): { expressions: string[]; locals: string[] } {
  const expressions: string[] = [];
  const locals: string[] = [];
  (function scan(v: unknown) {
    if (Array.isArray(v)) return v.forEach(scan);
    if (!v || typeof v !== 'object') return;
    for (const [key, inner] of Object.entries(v)) {
      if (key === '$' && typeof inner === 'string') expressions.push(inner);
      else if (LOCAL_HANDLERS.includes(key) && typeof inner === 'string') locals.push(inner.split('.')[0]);
      else scan(inner);
    }
  })(value);
  return { expressions, locals };
}

const word = (name: string) => new RegExp(`(^|[^\\w.$])${name.replace(/\$/g, '\\$')}\\b`);

/** What lifting a node made: the part, the fields it reads of each query, and the record types those ask for. */
export interface LiftedPart {
  /** The node, with the root queries and local state it reads hoisted onto it. Node ids as they were. */
  node: SchemaNode;
  /** For each query it carries, the fields of a row it reads (empty when it only counts them). */
  fields: Record<string, string[]>;
  /** The queries it carries, by name, as the template asked them. */
  queries: Record<string, unknown>;
  /** The record types those queries read. */
  recordTypes: string[];
}

/**
 * Lift the node `id` out of `template`, with what it reads from the root. An error, in a sentence the
 * model can act on, where it reads something it cannot carry.
 */
export function liftPart(template: SchemaNode, id: string): LiftedPart | { error: string } {
  let found: { node: Node; bound: string[] } | undefined;
  walk(template, (node, bound) => {
    if (node.id !== id) return;
    found = { node, bound };
    return false;
  });
  if (!found) return { error: `The layout has no node ${id}.` };
  const { node, bound } = found;
  if (node === template) return { error: 'That is the whole layout; keep a part of it.' };
  if (node.type === '$routes' || node.type === '$views')
    return { error: 'A page outlet cannot be kept; keep what is drawn on a page.' };

  const { expressions, locals } = reads(node);
  const all = expressions.join('\n');

  // A name a list around it binds has no meaning out of that list.
  const outer = bound.filter((name) => word(name).test(all));
  if (outer.length)
    return {
      error: `It reads ${outer.map((n) => `"${n}"`).join(', ')} from a list around it, which it cannot take with it. Keep the list it is in instead.`,
    };

  const root = template as Node;
  const named = new Set(locals);
  for (const match of all.matchAll(/\blocal\.([A-Za-z_]\w*)/g)) named.add(match[1]);
  const queries: Fields = {};
  const state: Fields = {};
  for (const name of named) {
    if (root.$queries && name in root.$queries) queries[name] = root.$queries[name];
    else if (root.$localState && name in root.$localState) state[name] = root.$localState[name];
  }

  // The fields of each query's rows it reads, through the lists it draws them in.
  const fields: Record<string, string[]> = Object.fromEntries(Object.keys(queries).map((q) => [q, []]));
  walk(node, (inner) => {
    if (!BINDERS.has(inner.type ?? '')) return;
    const items = (inner.props?.items as { $?: unknown } | undefined)?.$;
    const as = inner.props?.as;
    const query = typeof items === 'string' ? /^\s*local\.([A-Za-z_]\w*)\s*$/.exec(items)?.[1] : undefined;
    if (!query || !(query in fields) || typeof as !== 'string') return;
    const { expressions: inside } = reads(inner);
    for (const match of inside.join('\n').matchAll(new RegExp(`\\b${as}\\.([A-Za-z_]\\w*)`, 'g')))
      if (match[1] !== 'id' && !fields[query].includes(match[1])) fields[query].push(match[1]);
  });

  const recordTypes = [
    ...new Set(
      Object.values(queries).flatMap((q) => {
        // A `$queries` entry is the query itself; a `{ $query }` is what a prop holds, read the same.
        const query = q as { entity?: unknown; $query?: { entity?: unknown } } | undefined;
        const entity = query?.entity ?? query?.$query?.entity;
        return Array.isArray(entity) ? entity.map(String) : typeof entity === 'string' ? [entity] : [];
      }),
    ),
  ];

  const own = node;
  const lifted = {
    ...node,
    ...(Object.keys(queries).length ? { $queries: { ...queries, ...own.$queries } } : {}),
    ...(Object.keys(state).length ? { $localState: { ...state, ...own.$localState } } : {}),
  } as SchemaNode;
  return { node: lifted, fields, queries, recordTypes };
}

/** Each row kept to only the fields the part reads: nothing else of anybody's goes with it. */
export function sampleRows(rows: Record<string, unknown>[], fields: string[]): Record<string, unknown>[] {
  return rows.slice(0, 6).map((row) => Object.fromEntries(fields.filter((f) => f in row).map((f) => [f, row[f]])));
}

/** The kept part as a template: what a library record holds. */
export function partTemplate(
  lifted: LiftedPart,
  meta: { name: string; description?: string; icon?: string },
  sample?: Record<string, Record<string, unknown>[]>,
): TemplateSchema {
  return {
    ...(lifted.node as object),
    schemaVersion: 2,
    meta: {
      name: meta.name,
      description: meta.description ?? '',
      icon: meta.icon ?? 'puzzle-piece',
      role: 'part',
      ...(lifted.recordTypes.length ? { recordTypes: lifted.recordTypes } : {}),
      ...(sample && Object.keys(sample).length ? { sample } : {}),
    },
  };
}

/**
 * A part as a node to put into a template: without the template's bookkeeping or its examples, and
 * without ids, which the template it goes into gives it afresh.
 */
export function insertablePart(part: TemplateSchema): SchemaNode {
  const { meta: _meta, schemaVersion: _version, id: _id, author: _author, templateVersion: _tv, ...node } = part;
  const copy = structuredClone(node) as SchemaNode;
  stripNodeIds(copy);
  return copy;
}

/**
 * A part drawn where it is not in a space: its queries answered by the rows kept with it, held as
 * local state of the same names so every `local.<name>` reads them.
 */
export function partWithSamples(part: TemplateSchema): SchemaNode {
  const sample = part.meta?.sample ?? {};
  const own = part as Node;
  const queries = Object.fromEntries(Object.entries(own.$queries ?? {}).filter(([name]) => !(name in sample)));
  return {
    ...part,
    $queries: queries,
    $localState: {
      ...own.$localState,
      ...Object.fromEntries(
        Object.entries(sample).flatMap(([name, rows]): [string, LocalStateField][] => [
          [name, { type: 'array', initial: rows }],
          // Read as a query's would be: loaded, with these rows.
          [`${name}Loaded`, { type: 'boolean', initial: true }],
          [`${name}Status`, { type: 'object', initial: { state: 'ready' } }],
        ]),
      ),
    },
  };
}

/**
 * A part with every query left in it answered by no rows, so it is drawn without asking the space on
 * screen for anything. What the part's own examples answer (`partWithSamples`) is already not a query.
 */
export function onlySamples(part: SchemaNode): SchemaNode {
  // Rebuilt rather than cloned: a part read from a store is a proxy, which `structuredClone` refuses.
  const rebuild = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rebuild);
    if (!value || typeof value !== 'object') return value;
    const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, rebuild(inner)])) as Node;
    const names = Object.keys(copy.$queries ?? {});
    delete copy.$queries;
    if (!names.length) return copy;
    copy.$localState = {
      ...copy.$localState,
      ...Object.fromEntries(
        names.flatMap((name): [string, LocalStateField][] => [
          [name, { type: 'array', initial: [] }],
          [`${name}Loaded`, { type: 'boolean', initial: true }],
          [`${name}Status`, { type: 'object', initial: { state: 'ready' } }],
        ]),
      ),
    };
    return copy;
  };
  return rebuild(part) as SchemaNode;
}
