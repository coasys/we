/**
 * The IRI of every record type and field a manifest declares, by the Records spec's rule
 * (`docs/spec/records/rdf.md#iris`), never by a backend's own choice.
 *
 * - A record type is its namespace followed by its name: the type's own `namespace`, else its
 *   document's, else the namespace of whoever declared the document (the `fallback` a host passes:
 *   `we://` for WE's built-ins, a module's subtree, a shape's subtree, a bundle's id).
 * - A property or relation is its `predicate` where it declares one, otherwise the namespace of the
 *   type that declares it followed by the field's name. A field keeps the IRI of the declaring type
 *   in every type extending that one.
 * - A reverse relation stores nothing of its own: it reads the link its forward writes, so its IRI is
 *   the forward's.
 * - A containment relation with no predicate of its own is {@link CONTAINMENT_PREDICATE}.
 *
 * One function, used by every binding that stores IRIs and by every check that compares them, so two
 * backends holding the same manifest name its classes and fields the same way, and a template's
 * `requires.recordTypes` can name a type by an IRI that means one thing everywhere.
 */
import { CONTAINMENT_PREDICATE, type EntityManifest, type EntitySchema } from './manifest';

/** The namespace of WE's built-in record types. */
export const CORE_RECORD_NAMESPACE = 'we://';

export interface IriOptions {
  /** The namespace of whoever declared the manifest, used when neither the type nor the document names one. */
  fallback: string;
  /** Parents declared elsewhere, with the namespace their own document falls back to. */
  external?: (typeName: string) => { manifest: EntityManifest; fallback: string } | undefined;
}

/** The namespace a type's own IRI and its own fields' IRIs are formed under. */
export function namespaceOf(manifest: EntityManifest, typeName: string, fallback: string): string {
  return manifest.entities[typeName]?.namespace ?? manifest.namespace ?? fallback;
}

/** The IRI of record type `typeName` declared in `manifest`. */
export function classIri(manifest: EntityManifest, typeName: string, opts: IriOptions): string {
  return `${namespaceOf(manifest, typeName, opts.fallback)}${typeName}`;
}

/** The type that declares `field`, walking `extends`, with the manifest and fallback it is declared under. */
function declaringType(
  manifest: EntityManifest,
  typeName: string,
  field: string,
  opts: IriOptions,
  seen = new Set<string>(),
): { manifest: EntityManifest; typeName: string; entity: EntitySchema; fallback: string } | undefined {
  if (seen.has(typeName)) return undefined;
  seen.add(typeName);
  const own = manifest.entities[typeName];
  const found = own
    ? { manifest, entity: own, fallback: opts.fallback }
    : (() => {
        const ext = opts.external?.(typeName);
        const entity = ext?.manifest.entities[typeName];
        return ext && entity ? { manifest: ext.manifest, entity, fallback: ext.fallback } : undefined;
      })();
  if (!found) return undefined;
  if (field in found.entity.properties || field in found.entity.relations) return { ...found, typeName };
  if (!found.entity.extends) return undefined;
  return declaringType(found.manifest, found.entity.extends, field, { ...opts, fallback: found.fallback }, seen);
}

/**
 * The IRI of `field` on record type `typeName`: a property or relation, declared on the type or on a
 * type it extends. Undefined when no such field is declared.
 */
export function fieldIri(
  manifest: EntityManifest,
  typeName: string,
  field: string,
  opts: IriOptions,
  followReverse = true,
): string | undefined {
  const at = declaringType(manifest, typeName, field, opts);
  if (!at) return undefined;
  const property = at.entity.properties[field];
  if (property) return property.predicate ?? `${namespaceOf(at.manifest, at.typeName, at.fallback)}${field}`;
  const relation = at.entity.relations[field];
  if (relation.predicate) return relation.predicate;
  if (relation.containment) return CONTAINMENT_PREDICATE;
  // Two ends each naming the other as `reverseOf` have no forward; `validateManifest` refuses the
  // pair, and following it here would never end.
  if (relation.reverseOf && relation.target && followReverse) {
    const forward = fieldIri(
      at.manifest,
      relation.target,
      relation.reverseOf,
      { ...opts, fallback: at.fallback },
      false,
    );
    if (forward) return forward;
  }
  return `${namespaceOf(at.manifest, at.typeName, at.fallback)}${field}`;
}

/** Every type's IRI and every field's, keyed by name: what a manifest means, as linked data reads it. */
export interface ManifestIris {
  types: Record<string, { iri: string; fields: Record<string, string> }>;
}

/** {@link classIri} and {@link fieldIri} for every type a manifest declares, inherited fields included. */
export function manifestIris(manifest: EntityManifest, opts: IriOptions): ManifestIris {
  const types: ManifestIris['types'] = {};
  for (const typeName of Object.keys(manifest.entities)) {
    const fields: Record<string, string> = {};
    for (const field of allFields(manifest, typeName, opts)) {
      const iri = fieldIri(manifest, typeName, field, opts);
      if (iri !== undefined) fields[field] = iri;
    }
    types[typeName] = { iri: classIri(manifest, typeName, opts), fields };
  }
  return { types };
}

/** A type's field names, its own and every one it inherits. */
export function allFields(manifest: EntityManifest, typeName: string, opts: IriOptions): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  let current: { manifest: EntityManifest; name: string; fallback: string } | undefined = {
    manifest,
    name: typeName,
    fallback: opts.fallback,
  };
  while (current && !seen.has(current.name)) {
    seen.add(current.name);
    const entity: EntitySchema | undefined =
      current.manifest.entities[current.name] ?? opts.external?.(current.name)?.manifest.entities[current.name];
    if (!entity) break;
    for (const name of [...Object.keys(entity.properties), ...Object.keys(entity.relations)])
      if (!names.includes(name)) names.push(name);
    if (!entity.extends) break;
    const parentManifest: EntityManifest | undefined = current.manifest.entities[entity.extends]
      ? current.manifest
      : opts.external?.(entity.extends)?.manifest;
    current = parentManifest
      ? { manifest: parentManifest, name: entity.extends, fallback: current.fallback }
      : undefined;
  }
  return names;
}

/**
 * The namespace of whoever declares something WE installs: WE itself ({@link CORE_RECORD_NAMESPACE}),
 * a module (`we://module/<id>/`, the enforced module subtree) or a bundle (`we://bundle/<id>/`). A
 * record type is its declarer's namespace followed by its name (unless its manifest names another);
 * an operation and a workflow are the same namespace followed by `operations/` or `workflows/` and the
 * bare name, so neither can collide with a type, whose name is its IRI's last segment.
 */
export function moduleNamespace(moduleId: string): string {
  return `we://module/${moduleId}/`;
}

/** The namespace of a bundle's types, operations and workflows. See {@link moduleNamespace}. */
export function bundleNamespace(bundleId: string): string {
  return `we://bundle/${bundleId}/`;
}

/** The IRI of an operation its declarer calls `name`: `we://operations/createRecord` for WE's `core.createRecord`. */
export function operationIri(declarerNamespace: string, name: string): string {
  return `${declarerNamespace}operations/${name}`;
}

/** The IRI of a workflow its declarer calls `name`: `we://bundle/library/workflows/loan`. */
export function workflowIri(declarerNamespace: string, name: string): string {
  return `${declarerNamespace}workflows/${name}`;
}
