/**
 * Whether a space can hold what an app's templates name by IRI — `meta.requires.recordTypes` — before the
 * app is set up in it.
 *
 * A template names a record type the app does not bring by the IRI it means. The space must hold a
 * type of that IRI under that name (a type's IRI ends with its name, so the name says which one), or
 * the app's sections would read a different kind of record under a familiar name, or nothing at all.
 * Each problem is said in a sentence, as every other set-up problem is.
 */
import { classIri, type EntityManifest, shapeNamespace } from '@we/backend-shared';
import type { BundleRecordType, TemplateSchema } from '@we/schema-shared';
import { requiredNames } from '@we/schema-shared';

/** Every `meta.requires.recordTypes` entry across an app's templates, name to IRI; the first wins on a disagreement. */
export function requiredRecordTypesOf(templates: readonly (TemplateSchema | undefined)[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const template of templates) {
    if (!template) continue;
    for (const [name, iri] of Object.entries(requiredNames(template).recordTypes)) out[name] ??= iri;
  }
  return out;
}

/** The IRI a bundle's record type is installed under. */
export function bundleTypeIri(bundleId: string, type: BundleRecordType): string {
  return classIri(type.manifest, type.name, {
    fallback: shapeNamespace(`we://shapes/bundle/${bundleId}/${type.name}`),
  });
}

/** The IRI of a type a space already keeps, from its stored definition. */
export function storedTypeIri(shape: {
  name: string;
  shapeId?: string;
  manifest?: EntityManifest | null;
}): string | undefined {
  if (!shape.manifest || !shape.shapeId) return undefined;
  return classIri(shape.manifest, shape.name, { fallback: shapeNamespace(shape.shapeId) });
}

export interface HeldTypes {
  /** WE's built-in types, by name. */
  core: ReadonlyMap<string, string>;
  /** The types the space holds, by name. */
  space: ReadonlyMap<string, string | undefined>;
  /** The types the app brings, by name. */
  bundle: ReadonlyMap<string, string>;
}

export function requiredRecordTypeProblems(required: Readonly<Record<string, string>>, held: HeldTypes): string[] {
  const problems: string[] = [];
  for (const [name, iri] of Object.entries(required)) {
    const brought = held.bundle.get(name);
    if (brought !== undefined) {
      if (brought !== iri)
        problems.push(`its templates expect “${name}” to be ${iri}, but it brings “${name}” as ${brought}`);
      continue;
    }
    if (held.space.has(name)) {
      const kept = held.space.get(name);
      if (kept !== undefined && kept !== iri)
        problems.push(`this space's “${name}” is a different kind of record (${kept}) from the ${iri} the app needs`);
      continue;
    }
    const core = held.core.get(name);
    if (core !== undefined) {
      if (core !== iri) problems.push(`“${name}” is one of WE's own kinds of record, not the ${iri} the app needs`);
      continue;
    }
    problems.push(`it needs a kind of record called “${name}” (${iri}) that this space does not have`);
  }
  return problems;
}
