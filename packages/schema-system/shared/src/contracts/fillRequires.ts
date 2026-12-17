/**
 * Fills a template's `meta.requires` from its body: the contracts it names, the function catalogs it
 * calls, the modules it places parts of, the core catalog, and (`withRequiredNames`) the record types,
 * workflows and operations. The validator holds each list to the same walk this reads, so a template
 * filled here is one it accepts, and whoever edits the body never writes the lists.
 *
 * Everything is added as required rather than optional. Which parts a template can do without is the
 * author's to say, and an entry already in either list is kept as it is.
 */
import { FUNCTION_CATALOG_OF } from '../catalogs/functions';
import { caretRange, normalizeRequires, writesRequires } from '../requiresShape';
import { HOST_CONTRACTS } from './contracts';
import { type NameSources, withRequiredNames } from './recordTypes';
import { catalogsNamedBy, elementCatalogsNamedBy } from './requires';
import { WE_APP_CONTRACT_OF } from './weApp';

export interface RequireSources {
  /** What the names a body uses mean here. See `withRequiredNames`. */
  names?: Partial<NameSources>;
  /** The functions modules lend, by name, to the ids of the modules lending each. */
  moduleFunctions?: ReadonlyMap<string, readonly string[]>;
}

const contractRange = (id: string) =>
  caretRange((HOST_CONTRACTS.find((c) => c.id === id) ?? WE_APP_CONTRACT_OF.get(id))?.version ?? '');

/**
 * The template with every list of its `meta.requires` holding what its body names.
 *
 * Only a template that writes `requires` is filled, and its contracts, functions and catalogs only
 * where it writes `contracts` or `functions`: the same conditions the validator judges each under. The
 * same object comes back when there is nothing to add.
 */
export function withRequirements<T>(schema: T, sources: RequireSources = {}): T {
  const named = withRequiredNames(schema, sources.names ?? {});
  if (!writesRequires(named) || typeof (named as { meta: { requires: unknown } }).meta.requires !== 'object')
    return named;
  const { meta } = named as { meta: { requires: Record<string, unknown> | null } };
  if (!meta.requires) return named;

  const lenders = new Map(
    [...(sources.moduleFunctions ?? [])].flatMap(([name, ids]) => (ids[0] ? [[name, ids[0]] as const] : [])),
  );
  const uses = catalogsNamedBy(named, lenders);
  const listed = normalizeRequires(named);
  const adding: Record<string, Map<string, string>> = {};
  const add = (key: string, id: string, range: string) => {
    (adding[key] ??= new Map()).set(id, range);
  };

  for (const id of uses.modules.keys())
    if (!listed.modules.has(id) && !listed.optionalModules.has(id)) add('modules', id, '*');
  const { contracts, functions } = meta.requires;
  if (contracts !== undefined)
    for (const id of uses.contracts.keys())
      if (!listed.contracts.has(id) && !listed.optionalContracts.has(id)) add('contracts', id, contractRange(id));
  if (contracts !== undefined || functions !== undefined) {
    for (const id of uses.functions.keys())
      if (!listed.functions.has(id)) add('functions', id, caretRange(FUNCTION_CATALOG_OF.get(id)?.version ?? ''));
    // An extension's catalog has no version known here, so only WE's own is filled.
    if (elementCatalogsNamedBy(named).has('core') && !listed.catalogs.has('core')) add('catalogs', 'core', '^1');
  }

  if (!Object.keys(adding).length) return named;
  const requires = { ...meta.requires };
  for (const [key, entries] of Object.entries(adding)) {
    const now = requires[key];
    // A format-1 list stays a list of ids.
    requires[key] = Array.isArray(now)
      ? [...(now as unknown[]), ...entries.keys()]
      : { ...(now as Record<string, unknown> | undefined), ...Object.fromEntries(entries) };
  }
  return { ...named, meta: { ...meta, requires } };
}

/**
 * `after`, an edit of `before`, with the keys of `meta.requires` it dropped put back, and the names it
 * lists for the first time at the IRI `names` give them.
 *
 * A patch to `meta.requires` replaces it whole, so a model adding one record type took the contracts
 * and catalogs away. And the IRI a model writes for a kind the space defines is a guess: it cannot
 * know the id the space gave it.
 */
export function keptRequirements<T>(before: unknown, after: T, names: Partial<NameSources> = {}): T {
  const read = (schema: unknown) =>
    (schema as { meta?: { requires?: unknown } } | null)?.meta?.requires as Record<string, unknown> | undefined;
  const was = read(before);
  const now = read(after);
  if (!was || typeof was !== 'object' || now === was) return after;
  const requires: Record<string, unknown> = { ...was, ...(now && typeof now === 'object' ? now : {}) };
  for (const [kind, known] of Object.entries(names) as [keyof NameSources, Record<string, string>][]) {
    const list = requires[kind];
    if (!list || typeof list !== 'object' || Array.isArray(list)) continue;
    const earlier = (was[kind] ?? {}) as Record<string, unknown>;
    requires[kind] = Object.fromEntries(
      Object.entries(list).map(([name, iri]) => [name, earlier[name] === undefined ? (known[name] ?? iri) : iri]),
    );
  }
  const meta = (after as { meta?: object }).meta;
  return { ...after, meta: { ...meta, requires } };
}
