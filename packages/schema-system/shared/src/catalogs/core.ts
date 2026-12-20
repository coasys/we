/**
 * The core catalog as one versioned document: every element a template may name and the props each
 * takes, the design-system props by layer, the token names, the theme parameters and the transitions.
 * See `docs/spec/template/catalogs.md`, "The core catalog".
 *
 * ## Generated, and versioned by its own diff
 *
 * The document is built from the design system's own declarations (the context the validator
 * reads), so it cannot drift from what a template is checked against. Its version is never written
 * by hand: {@link nextCoreCatalog} compares the new build with the committed document and steps the
 * version by what changed — an addition or a widened type is minor, a removal or any other changed type major — and refuses a
 * removal that was not deprecated in the committed document first. The generator writes the result
 * and the build-drift gate fails a design-system change committed without it.
 *
 * ## What is in it, and what is not
 *
 * Names, types and allowed values: what a template can say. Not values: what a token resolves to is
 * a theme's (the token vectors pin WE's), and what a component looks like is the host's.
 */
import { BASE_CLASS_LAYERS, layerKeyMap } from '@we/design-utils';
import { role } from '@we/tokens';

import type { ContextData, PropEntry } from '../contextTypes';
import { COMPONENT_NODE_PROPS } from '../generated/componentNodeProps';
import { classifyPropType, DS_PROP_TYPE_OVERRIDES, extractAllowedValues, UNIVERSAL_PROPS } from '../semanticValidation';
import { TRANSITION_AXES, TRANSITION_DIRECTIONS, TRANSITION_TYPES } from '../types';
import { THEME_PARAMETER_NAMES } from '../zodSchemas';

/** A prop as the catalog lists it. */
export interface CatalogProp {
  /** `string`, `number`, `boolean`, `string|number`, `function` or `unknown`, as the validator reads it. */
  type: string;
  /** For a closed set of strings, the values it takes. */
  values?: string[];
  /** Set while it is deprecated: what to use instead. It may be removed at the next major. */
  deprecated?: string;
}

/** An element as the catalog lists it. */
export interface CatalogElement {
  /** A `we-` primitive (a custom element) or a layout component. */
  kind: 'primitive' | 'component';
  /** The design-system layers whose props it takes (`designProps`). */
  layers: string[];
  /** Its own props, by name. */
  props: Record<string, CatalogProp>;
  /** The props that hold a node ([Node props](nodes.md#node-props)). */
  nodeProps?: string[];
  deprecated?: string;
}

export interface CoreCatalog {
  catalog: 'core';
  /** Semver, stepped by {@link nextCoreCatalog}. */
  version: string;
  note: string;
  elements: Record<string, CatalogElement>;
  /** The props every node takes. */
  universalProps: string[];
  /** The design-system props by layer, each with its type. */
  designProps: Record<string, Record<string, string>>;
  /** Token names by category: what a token-valued prop may name. */
  tokens: Record<string, string[]>;
  /** The colour roles a theme maps colours to, which a colour prop names (`bg: 'surface'`). */
  colourRoles: string[];
  /** What a node's `theme` and a theme may set. */
  themeParameters: string[];
  transitions: { types: string[]; directions: string[]; axes: string[] };
}

const NOTE =
  'The core catalog: every element a template may name and its props, the design-system props, token names, theme parameters and transitions. Generated from the design system’s declarations; the version is stepped by what changed. Do not edit.';

const sorted = <T>(record: Record<string, T>): Record<string, T> =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

function propsOf(entries: readonly PropEntry[]): Record<string, CatalogProp> {
  const props: Record<string, CatalogProp> = {};
  for (const entry of entries) {
    const values = extractAllowedValues(entry.type);
    props[entry.name] = {
      type: classifyPropType(entry.type),
      ...(values ? { values } : {}),
      ...(entry.deprecated !== undefined ? { deprecated: entry.deprecated || 'Deprecated.' } : {}),
    };
  }
  return sorted(props);
}

/**
 * The core catalog as the declarations in `data` give it, at `version`. `nodeProps` is passed by the
 * generator, which works them out in the same step; it defaults to the generated table.
 */
export function buildCoreCatalog(
  data: ContextData,
  version = '1.0.0',
  nodeProps: Readonly<Record<string, readonly string[]>> = COMPONENT_NODE_PROPS,
): CoreCatalog {
  const elements: Record<string, CatalogElement> = {};
  const element = (
    name: string,
    kind: CatalogElement['kind'],
    superclass: string | undefined,
    props: readonly PropEntry[],
    deprecated: string | undefined,
  ) => {
    const held = nodeProps[name];
    elements[name] = {
      kind,
      layers: [...(superclass ? (BASE_CLASS_LAYERS[superclass] ?? []) : [])],
      props: propsOf(props),
      ...(held?.length ? { nodeProps: [...held] } : {}),
      ...(deprecated !== undefined ? { deprecated: deprecated || 'Deprecated.' } : {}),
    };
  };
  for (const primitive of data.primitives)
    element(primitive.tagName, 'primitive', primitive.superclass, primitive.ownProps, primitive.deprecated);
  // A module's components are its own catalog's (`requires.modules`), not the core's.
  const moduleComponents = new Set((data.modules ?? []).flatMap((module) => module.components ?? []));
  for (const component of data.components)
    if (!moduleComponents.has(component.name))
      element(component.name, 'component', component.superclass, component.props, component.deprecated);

  const designProps: Record<string, Record<string, string>> = {};
  for (const [layer, keys] of Object.entries<readonly string[]>(layerKeyMap))
    designProps[layer] = sorted(Object.fromEntries(keys.map((key) => [key, DS_PROP_TYPE_OVERRIDES[key] ?? 'string'])));

  const tokens: Record<string, string[]> = {};
  for (const category of data.tokens) tokens[category.name] = Object.keys(category.values).sort();

  return {
    catalog: 'core',
    version,
    note: NOTE,
    elements: sorted(elements),
    universalProps: [...UNIVERSAL_PROPS].sort(),
    designProps: sorted(designProps),
    tokens: sorted(tokens),
    colourRoles: Object.keys(role).sort(),
    themeParameters: [...THEME_PARAMETER_NAMES],
    transitions: { types: [...TRANSITION_TYPES], directions: [...TRANSITION_DIRECTIONS], axes: [...TRANSITION_AXES] },
  };
}

/**
 * Every name the catalog promises, with what it promises about it (`sig`) and the element or prop it
 * belongs to (`subject`), whose deprecation covers it: the unit a change is judged in.
 */
function promises(catalog: CoreCatalog): Map<string, { sig: string; subject: string }> {
  const out = new Map<string, { sig: string; subject: string }>();
  const put = (path: string, sig: string, subject = path) => out.set(path, { sig, subject });
  // Each section read as empty where an older document lacks it: what it adds is then an addition.
  for (const [name, el] of Object.entries(catalog.elements ?? {})) {
    put(`element ${name}`, `${el.kind} ${el.layers.join(',')}`, name);
    for (const [prop, spec] of Object.entries(el.props)) {
      put(`prop ${name}.${prop}`, spec.type, `${name}.${prop}`);
      for (const value of spec.values ?? []) put(`value ${name}.${prop}=${value}`, '', `${name}.${prop}`);
    }
    for (const prop of el.nodeProps ?? []) put(`node prop ${name}.${prop}`, '', `${name}.${prop}`);
  }
  for (const prop of catalog.universalProps ?? []) put(`universal prop ${prop}`, '');
  for (const [layer, props] of Object.entries(catalog.designProps ?? {}))
    for (const [prop, type] of Object.entries(props)) put(`design prop ${layer}.${prop}`, type);
  for (const [category, names] of Object.entries(catalog.tokens ?? {}))
    for (const name of names) put(`token ${category}.${name}`, '');
  for (const name of catalog.colourRoles ?? []) put(`colour role ${name}`, '');
  for (const name of catalog.themeParameters ?? []) put(`theme parameter ${name}`, '');
  for (const [part, names] of Object.entries(catalog.transitions ?? {}))
    for (const name of names) put(`transition ${part}.${name}`, '');
  return out;
}

/** Whether a subject is deprecated: itself, or the element it belongs to. */
function deprecatedIn(catalog: CoreCatalog): (subject: string) => boolean {
  const marked = new Set<string>();
  for (const [name, el] of Object.entries(catalog.elements)) {
    if (el.deprecated !== undefined) marked.add(name);
    for (const [prop, spec] of Object.entries(el.props))
      if (spec.deprecated !== undefined) marked.add(`${name}.${prop}`);
  }
  return (subject) => marked.has(subject) || marked.has(subject.split('.')[0]);
}

/** What changed between two builds of the catalog, and the step it calls for. */
export interface CatalogChange {
  step: 'none' | 'minor' | 'major';
  added: string[];
  removed: string[];
  changed: string[];
  /** A type that now takes more than it did: an addition, since what was written before still fits. */
  widened: string[];
  deprecated: string[];
  /** Removed without having been deprecated first: the build refuses these. */
  undeprecatedRemovals: string[];
}

/*
  Whether a prop's type takes everything it took before: `string` to `string|boolean` does.

  So does `unknown` to anything. `unknown` is not a type that takes everything; it is the absence of
  a description, written where the extractor could not read the declaration (a literal union it
  printed in double quotes, say). The prop took what its declaration says all along, and a template
  that wrote anything else drew nothing for it. Reading the declaration at last describes the promise
  rather than changing it, so it steps minor, as the values it brings with it do. The other way, a
  described type lost to `unknown`, still steps major.
*/
function widens(was: string, now: string): boolean {
  if (was === 'unknown') return now !== 'unknown';
  const takes = new Set(now.split('|'));
  return was !== now && was.split('|').every((kind) => takes.has(kind));
}

export function catalogChange(before: CoreCatalog, after: CoreCatalog): CatalogChange {
  const was = promises(before);
  const now = promises(after);
  const added = [...now.keys()].filter((path) => !was.has(path));
  const removed = [...was.keys()].filter((path) => !now.has(path));
  const differs = [...now.keys()].filter((path) => was.has(path) && was.get(path)!.sig !== now.get(path)!.sig);
  const widened = differs.filter((path) => widens(was.get(path)!.sig, now.get(path)!.sig));
  const changed = differs.filter((path) => !widened.includes(path));
  const wasDeprecated = deprecatedIn(before);
  const isDeprecated = deprecatedIn(after);
  const subjectOf = (map: typeof now, path: string) => map.get(path)?.subject ?? path;
  const deprecated = [...now.keys()].filter(
    (path) => isDeprecated(subjectOf(now, path)) && !wasDeprecated(subjectOf(now, path)),
  );
  const undeprecatedRemovals = removed.filter((path) => !wasDeprecated(subjectOf(was, path)));
  const step =
    removed.length || changed.length ? 'major' : added.length || widened.length || deprecated.length ? 'minor' : 'none';
  return { step, added, removed, changed, widened, deprecated, undeprecatedRemovals };
}

function stepVersion(version: string, step: CatalogChange['step']): string {
  const [major = 1, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
  if (step === 'major') return `${major + 1}.0.0`;
  if (step === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch}`;
}

/** Thrown when a build removes what the committed catalog did not deprecate first. */
export class UndeprecatedRemovalError extends Error {
  constructor(readonly paths: string[]) {
    super(
      `The core catalog would remove ${paths.length === 1 ? 'this' : 'these'} without deprecating first: ${paths.join(', ')}. ` +
        'Mark it @deprecated (with what to use instead) for one major before it goes; see catalogs.md, "Deprecation".',
    );
  }
}

/**
 * The document to commit: `built` at the version `previous` steps to. The first build, with nothing
 * committed, is 1.0.0. Throws {@link UndeprecatedRemovalError} rather than step a major silently.
 */
export function nextCoreCatalog(previous: CoreCatalog | null, built: CoreCatalog): CoreCatalog {
  if (!previous) return { ...built, version: '1.0.0' };
  const change = catalogChange(previous, built);
  if (change.undeprecatedRemovals.length) throw new UndeprecatedRemovalError(change.undeprecatedRemovals);
  return { ...built, version: stepVersion(previous.version, change.step) };
}
