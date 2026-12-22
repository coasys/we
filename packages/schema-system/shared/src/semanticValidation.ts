import { CORE_RECORD_NAMESPACE, moduleNamespace, operationIri } from '@we/backend-shared';
import {
  BASE_CLASS_LAYERS,
  CSS_PROP_TO_VAR_SUFFIX,
  DIVIDER_STYLES,
  DS_PROP_VALUES,
  getKeysForLayers,
  isNamedColourShape,
  layerKeyMap,
  radiusKeys,
  stateKeys,
  tierKeys,
} from '@we/design-utils';
import type { Expr } from '@we/expressions';
import {
  checkExpression,
  ExpressionSyntaxError,
  isCallTime,
  isExpressionToken,
  movedMessage,
  parseExpression,
  referencedPaths,
  walkExpr,
} from '@we/expressions';
import { queryProblems } from '@we/query';
import { type ThemeNames, themeNames } from '@we/themes/themeProblems';
import {
  borderWidths,
  isSizeStep,
  opacity as opacityScale,
  radius,
  role,
  semanticValues,
  space,
  TONES,
} from '@we/tokens';

import { FUNCTION_CATALOG_OF, FUNCTION_CATALOGS } from './catalogs';
import type { ContextData, OperationEntry, PropEntry, StateMemberMeta } from './contextTypes';
import {
  catalogsNamedBy,
  CONTRACT_NAMESPACES,
  elementCatalogsNamedBy,
  HOST_CONTRACTS,
  mergeNameSources,
  NAME_KINDS,
  type NameSources,
  requiredNames,
  unlistedNames,
  WE_APP_CONTRACT_OF,
  WE_APP_CONTRACTS,
  WE_APP_ROOT,
} from './contracts';
import { READ_STATUS_PROPERTIES, statusName } from './contracts/readStatus';
import { expandDefinitions, REF_TYPE, type RefProps, unresolvedRef } from './definitions';
import { HOST_PART_IDS, HOST_PARTS, type HostPartId, isHostPartId } from './hostPartIds';
import { messageKeysCalled } from './messages';
import { isRelativePath } from './navigationPaths';
import { parseRecordViewKey } from './recordViews';
import { defineRendererFunctions } from './rendererFunctions';
import {
  caretRange,
  isVersionRange,
  normalizeRequires,
  satisfies,
  VERSIONED_REQUIRE_KEYS,
  writesRequires,
} from './requiresShape';
import { isTemplateElement } from './templateElements';
import { TEMPLATE_SCHEMA_VERSION, templateVersionProblem } from './templateFormat';
import { type ChildPosition, type ChildPositionKind, childrenOf, forEachChild, nodePropsOf } from './treeUtils';
import type { SchemaNode } from './types';
import type { ValidationError, ValidationResult } from './validators';
import { validateStructure } from './validators';
import { VIEW_SLOT } from './viewSlots';

// Calls to the form-state readers are checked against their signatures, so they must be registered.
defineRendererFunctions();

/**
 * What to say when a colour turns up where a style belongs.
 *
 * `variant` held both once — `primary`, `danger` and `success` beside `ghost` and `outline` — and
 * the colour moved to `tone`, a prop every element takes. Somebody writing from memory, or a model
 * trained on the old spelling, writes `variant: 'danger'`; the bare "allowed values" list would
 * tell them `danger` is wrong without saying where it went.
 */
function retiredVariantHint(propName: string, value: string): string {
  if (propName !== 'variant') return '';
  if (value === 'primary') return ` — the main action is variant 'solid'; its colour is the accent`;
  if (value === 'secondary') return ` — the quiet filled style is variant 'soft'`;
  if (value === 'default') return ` — leave variant out, and give tone: 'danger' for a destructive item`;
  if ((TONES as readonly string[]).includes(value)) return ` — a colour is tone: '${value}', not a variant`;
  if (value === 'accent') return ` — the edge style is variant 'edge'`;
  return '';
}

/** The handler token's spelling before `$invoke`, which the validator names when it meets one. */
const RETIRED_INVOKE = '$action'; // invoke-codemod: keep

/** The contract namespaces, which a template may read whole to ask whether the host provides one. */
const CONTRACT_NAMESPACE_NAMES: ReadonlySet<string> = new Set(CONTRACT_NAMESPACES.keys());

// ── Types ──────────────────────────────────────────────────────────

export type ValidationContext = {
  componentNames: Set<string>;
  componentProps: Map<string, Set<string>>;
  componentPropTypes: Map<string, Map<string, string>>;
  componentPropAllowedValues: Map<string, Map<string, string[]>>;
  /**
   * The keyword props each component takes from the design system rather than declaring itself
   * (`position`, `verticalAlign`, …), whose words `DS_PROP_VALUES` lists. A prop of the same name a
   * component declares for itself is its own, and judged by its own type.
   */
  componentKeywordProps?: Map<string, Set<string>>;
  universalProps: Set<string>;
  storeNames: Set<string>;
  storeMembers: Map<string, Set<string>>;
  storeMemberMeta: Map<string, Map<string, StateMemberMeta>>;
  /**
   * Contract members by the store path that holds them in this host — `routeStore.params` →
   * `navigation.params`. Not reachable that way: a contract member is written under its contract's
   * namespace only, and a template naming the store path is told what to write.
   */
  movedMembers: Map<string, string>;
  entityNames: Set<string>;
  /**
   * WE's built-in record types, by name, to their class IRI. A template lists each it names in
   * `meta.requires.recordTypes` as any other, and may not list one under another IRI.
   */
  coreEntityIris?: Map<string, string>;
  /**
   * What names mean here, by kind (`hostNames`): WE's built-in types and operations, the modules', and
   * whatever was added since (`withNames`): a space's own types, the bundle carrying the template. What
   * a validator tells an author to list a name as, and what tooling fills a template's lists from.
   */
  names?: NameSources;
  /**
   * The names the bundle carrying the template declares (`withBundle`). A template lists them as it
   * lists anything else, and may not list one under an IRI other than the bundle's.
   */
  ownNames?: NameSources;
  dsPropToLayer: Map<string, string>;
  /**
   * Elements and props their declarations mark `@deprecated`, with what to use instead: a warning
   * where a template names one, since it goes at the next major of the core catalog.
   */
  deprecatedElements?: Map<string, string>;
  deprecatedProps?: Map<string, Map<string, string>>;
  /** The element prefixes of the custom elements this deployment allows beyond `we-`: extension catalogs. */
  foreignPrefixes?: string[];
  /**
   * Functions the host lends to expressions beyond the core library and the renderer's own: every
   * catalog's (`FUNCTION_CATALOGS`), and every function a module in the context lends.
   */
  hostFunctions: Set<string>;
  /**
   * The module catalogue, when the context carries one. Every check keyed on it is skipped when it
   * is absent, so a context built without a seed judges `modules.*`, `$part` and `meta.panels` as
   * leniently as it always did.
   */
  modules?: {
    /**
     * Public store members by module id — or `null` for the module whose own chrome is being judged,
     * and for a module the schema lists in `optionalModules` that this deployment does not ship,
     * whose members nobody here can know.
     */
    members: Map<string, Set<string> | null>;
    /**
     * Modules the schema lists in `optionalModules` that this deployment does not ship. Naming one is
     * not a fault: what reads it draws nothing here, as the declaration says it may.
     */
    absentOptional?: Set<string>;
    /** Part ids, `<moduleId>.<name>`. */
    parts: Set<string>;
    /** Panel names by module id. */
    panels: Map<string, Set<string>>;
    /**
     * The ids of the modules lending each function, by its name — more than one where two modules
     * register the same name, which a template calling it is told about.
     */
    functions: Map<string, string[]>;
  };
  /**
   * Action paths known to need somebody to have asked — every classified action not marked `ambient`.
   * Only what the context knows: an action it has no classification for is never warned about.
   */
  gatedActions?: Set<string>;
  /**
   * The declared operations a template may invoke as `ops.<namespace>.<name>`, by qualified name.
   * Absent when the context carries none, in which case `ops.*` is admitted unchecked.
   */
  operations?: Map<string, OperationEntry>;
  /**
   * Action paths whose first parameter is required, from their documented signatures. Called with no
   * `args` they are called with nothing, which is wrong whatever event the handler sits on. Only what
   * the context knows: an action with no signature written is never warned about.
   */
  argsNeeded?: Set<string>;
  /**
   * Action paths the host confirms itself before a space template's call runs — see
   * {@link checkSelfConfirmed}. Absent when judging host chrome, which renders against a bag with no
   * such confirmation and so asks its own questions: {@link asHostChrome}.
   */
  hostConfirmed?: Set<string>;
  /**
   * Where a component's catalogued plugin names are written, by component and prop — see
   * `PluginPlacement`. `names` maps every name the catalogue knows to its categories (a graph has a
   * seed and an expander both called `schema`), so a name in the wrong slot can be told from a name
   * that does not exist.
   */
  pluginPlacements?: Map<
    string,
    Map<string, { key: string; categories: string[]; names: Map<string, string[]>; bare?: boolean }>
  >;
  /**
   * Judge the schema as one of the deployment's own space or view templates, which must say what it
   * needs of a host — see {@link asBuiltIn}.
   */
  builtIn?: boolean;
  /**
   * The names the theme the template is worn in gives its own things — its colours, type roles and
   * variants (`themeNames` in @we/themes) — when the caller knows that theme. A template is usually
   * judged without one, since any theme may dress it: then a name that could be a theme's is a warning,
   * and with one a name the theme does not give is an error, since it draws nothing. Names a `theme`
   * on the node or an ancestor gives count either way.
   */
  themeNames?: ThemeNames;
};

// ── Constants ──────────────────────────────────────────────────────

// ── Helpers ────────────────────────────────────────────────────────

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0) as number[]);
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function suggest(name: string, knownNames: Iterable<string>): string | undefined {
  let best: string | undefined;
  let bestDist = 4; // only suggest if distance ≤ 3
  for (const known of knownNames) {
    const d = levenshtein(name.toLowerCase(), known.toLowerCase());
    if (d < bestDist) {
      bestDist = d;
      best = known;
    }
  }
  return best;
}

// DS layer keys whose runtime type isn't a plain token string (see DesignSystemProps
// in @we/design-types). Every other layer key is a token/CSS string.
export const DS_PROP_TYPE_OVERRIDES: Record<string, string> = {
  wrap: 'boolean',
  // The flags of the hover-group and current states.
  hoverGroup: 'boolean',
  current: 'boolean',
  // On or off. Listed as a string before it was listed at all, so a string is still taken.
  containerUnits: 'string|boolean',
  // `dividers: true`, or the line's style.
  dividers: 'string|boolean',
  // A step of the opacity scale (`'500'`), or 0–1 as a number.
  opacity: 'string|number',
  bgImageOpacity: 'number',
  zIndex: 'string|number',
  /*
    Coordinates, and a number is the ordinary way to write one.

    `number | string` classifies as `string` on its own — the general rule is that a union
    containing `string` is a string, which is right for `SpaceValue | string` and wrong here, where
    the number is the *primary* spelling and the string is the escape hatch for a unit that is not
    px. Left to classify itself, every `"x": 620` in a canvas warned.
  */
  x: 'string|number',
  y: 'string|number',
  rotate: 'string|number',
  scale: 'string|number',
  zoom: 'string|number',
  flex: 'string|number',
  flexShrink: 'string|number',
  // A count of columns (`repeat(n, minmax(0, 1fr))`) or a track list.
  gridColumns: 'string|number',
  lineClamp: 'number',
};

export function classifyPropType(typeText: string): string {
  if (!typeText || typeText === 'unknown') return 'unknown';
  const t = typeText.replace(/\s*\|\s*undefined/g, '').trim();
  /*
    A prop that takes a handler, which is not the same as one that takes a value.

    `we-modal`'s `close: () => void` is called like a click handler and is passed one everywhere in
    the app — a `discardGuard` hands it a `{ $if: … }`, correctly. Classified `unknown` it was
    indistinguishable from a prop nobody had described, so the only way to tell a handler position
    from a value position was the `on…` naming convention, and `close` does not follow it.

    Bearing on nothing else: the type-category check below skips anything that is not string,
    boolean or number, so this classification is read by `checkValuePositionIf` alone.
  */
  if (/=>/.test(t) || t === 'Function') return 'function';
  if (t === 'boolean') return 'boolean';
  if (t === 'number') return 'number';
  if (t === 'string') return 'string';
  // Union of string literals (e.g. "'primary' | 'secondary' | 'ghost'")
  if (t.includes('|') && extractAllowedValues(t)) return 'string';
  // Union containing 'string' → string, and a number too where the union names one: a
  // `string | number` prop written `0.7` is written the ordinary way, not wrongly.
  if (t.includes('|') && t.split('|').some((p) => p.trim() === 'string'))
    return t.split('|').some((p) => p.trim() === 'number') ? 'string|number' : 'string';
  // Named types that accept both strings and numbers (e.g. ZIndexValue)
  if (t === 'ZIndexValue') return 'string|number';
  // `dividers: true`, or the line's style (`'dashed'`): on, or how.
  if (t === 'Dividers') return 'string|boolean';
  // Named types (e.g. ButtonVariant, SpaceValue) — all current enums are string-based
  if (/^[A-Z]/.test(t)) return 'string';
  return 'unknown';
}

/**
 * Parse a union of string literals into an array of allowed values.
 * Returns null if the type text is not a pure string literal union.
 * e.g. "'primary' | 'secondary' | 'ghost'" → ['primary', 'secondary', 'ghost']
 */
/** Check if a string looks like a CSS length value (e.g. "20px", "2rem", "50%", "1.5em") */
// Container-query units included in full: `cqi`/`cqb` were already here, but a box measured against
// a surface is usually reasoning about width and height rather than inline and block axes, and the
// call module has been writing `100cqh` through the `styles` escape hatch — the one place this
// check does not reach — since before surfaces existed.
const CSS_LENGTH_RE =
  /^-?\d+(\.\d+)?(px|em|rem|%|vh|vw|vmin|vmax|ch|ex|cap|lh|svh|svw|dvh|dvw|cqi|cqb|cqw|cqh|cqmin|cqmax)$/;

/**
 * A length that is *computed* rather than written out.
 *
 * `calc()` and friends are lengths wherever a length is allowed, and a custom property may hold
 * one, so a prop documented as `{css-length}` has to accept them or it rejects valid CSS. The
 * runtime already does: `isRawCSSValue` in `@we/design-utils` passes these through for every
 * token-resolved prop, and a primitive with a custom size writes whatever string it is given
 * straight onto its own variable.
 *
 * It bit a derived value first — `badgedAvatar` sizes its glyph as a fraction of the avatar's size
 * token, which is exactly the kind of expression a schema cannot write out as a number and should
 * not have to.
 */
const CSS_COMPUTED_LENGTH_RE = /^(calc|min|max|clamp|env|var)\(/i;

export function extractAllowedValues(typeText: string): string[] | null {
  const t = typeText.replace(/\s*\|\s*undefined/g, '').trim();
  if (!t.includes('|')) {
    // Single literal e.g. "'primary'"
    const single = /^(['"])([^'"]*)\1$/.exec(t);
    return single ? [single[2]] : null;
  }
  const parts = t.split('|').map((p) => p.trim());
  const values: string[] = [];
  for (const part of parts) {
    // Either quote: the declaration extractor prints a resolved alias with double quotes.
    const m = /^(['"])([^'"]*)\1$/.exec(part);
    if (!m) return null; // Not a pure string literal union
    values.push(m[2]);
  }
  return values.length > 0 ? values : null;
}

function isTokenObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.some((k) => k.startsWith('$'));
}

// ── Build context ──────────────────────────────────────────────────

/**
 * The same context, knowing some more kinds of record — a space's own shapes, a foreign app's models,
 * the shapes a cartridge carries.
 *
 * The generated context knows WE's models and nothing a space defines, so a template judged without
 * this reports every query on a community's own `Sighting` as an unknown entity. The editor adds the
 * space it is editing in; anything judging a template away from its space adds what it will meet.
 */
export function withEntities(context: ValidationContext, names: Iterable<string>): ValidationContext {
  const extra = [...names].filter((name) => !context.entityNames.has(name));
  return extra.length ? { ...context, entityNames: new Set([...context.entityNames, ...extra]) } : context;
}

/**
 * The same context, knowing what more names mean — a space's own types by their stored IRIs, say. Each
 * record type becomes a name a query may ask for, as {@link withEntities} makes it.
 */
export function withNames(context: ValidationContext, names: Partial<NameSources>): ValidationContext {
  const widened = withEntities(context, Object.keys(names.recordTypes ?? {}));
  return { ...widened, names: mergeNameSources(names, context.names) };
}

/**
 * The same context, judging a template a bundle carries: the bundle's own record types, workflows and
 * operations are names it may use, and must list at the IRIs the bundle gives them
 * (`bundleNameSources`).
 */
export function withBundle(context: ValidationContext, own: NameSources): ValidationContext {
  return { ...withNames(context, own), ownNames: own };
}

/**
 * What the names a host's catalogue declares mean: each built-in type `we://<Name>`, each module's type
 * under the module's namespace, each operation under its declarer's (`we://operations/<name>` for
 * WE's own `core.<name>`). WE declares no workflow: a space's workflows are its own or a bundle's.
 */
export function hostNames(data: Pick<ContextData, 'models' | 'modules' | 'operations'>): NameSources {
  const recordTypes: Record<string, string> = {};
  for (const model of data.models) recordTypes[model.name] = `${CORE_RECORD_NAMESPACE}${model.name}`;
  const moduleIds = new Set<string>();
  for (const entry of data.modules ?? []) {
    moduleIds.add(entry.id);
    for (const entity of entry.entities) recordTypes[entity.name] ??= `${moduleNamespace(entry.id)}${entity.name}`;
  }
  const operations: Record<string, string> = {};
  for (const { name } of data.operations ?? []) {
    const dot = name.indexOf('.');
    const [namespace, bare] = [name.slice(0, dot), name.slice(dot + 1)];
    if (namespace === 'core') operations[name] = operationIri(CORE_RECORD_NAMESPACE, bare);
    else if (moduleIds.has(namespace)) operations[name] = operationIri(moduleNamespace(namespace), bare);
  }
  return { recordTypes, workflows: {}, operations };
}

/**
 * One operation into the context's lists. An operation that writes is a write for the gesture rule,
 * as any store action that stores something is; a destructive one is confirmed by the host before a
 * space template's call runs, as `record.delete` is; one with a required param cannot be called with
 * no `args`.
 */
function addOperation(
  entry: OperationEntry,
  operations: Map<string, OperationEntry>,
  gatedActions: Set<string>,
  argsNeeded: Set<string>,
  hostConfirmed: Set<string>,
): void {
  operations.set(entry.name, entry);
  const path = `ops.${entry.name}`;
  // An entry replacing one of the same name is judged as itself, not as whatever it replaced.
  for (const set of [gatedActions, argsNeeded, hostConfirmed]) set.delete(path);
  if (Object.keys(entry.effects.entities).length || Object.keys(entry.effects.categories).length)
    gatedActions.add(path);
  if (entry.effects.destructive) hostConfirmed.add(path);
  if (Object.values(entry.params).some((param) => param.required)) argsNeeded.add(path);
}

/**
 * The same context, knowing some more declared operations — a bundle's own, judged before it is
 * installed, or whatever the running host has registered since the context was generated.
 */
export function withOperations(context: ValidationContext, entries: Iterable<OperationEntry>): ValidationContext {
  const operations = new Map(context.operations ?? []);
  const gatedActions = new Set(context.gatedActions ?? []);
  const argsNeeded = new Set(context.argsNeeded ?? []);
  const hostConfirmed = new Set(context.hostConfirmed ?? []);
  for (const entry of entries) addOperation(entry, operations, gatedActions, argsNeeded, hostConfirmed);
  return {
    ...context,
    operations,
    gatedActions,
    argsNeeded,
    // A context judging chrome asks no host confirmation, and adding operations must not bring it back.
    hostConfirmed: context.hostConfirmed ? hostConfirmed : undefined,
  };
}

/**
 * The props every node takes whatever its type: the element's own attributes a renderer passes
 * through, the raw-style escape hatch, and the breakpoint bags (`mdUpProps`, …).
 */
export const UNIVERSAL_PROPS: readonly string[] = [
  'style',
  'styles',
  'children',
  'ref',
  'key',
  'title',
  'id',
  'class',
  'tabindex',
  ...tierKeys,
];

export function buildValidationContext(data: ContextData): ValidationContext {
  const componentNames = new Set<string>();
  const componentProps = new Map<string, Set<string>>();
  const componentPropTypes = new Map<string, Map<string, string>>();
  const componentPropAllowedValues = new Map<string, Map<string, string[]>>();
  const componentKeywordProps = new Map<string, Set<string>>();
  /** The design system's keyword props on a component, bar those it declares itself. */
  const keywordPropsOf = (dsKeys: Iterable<string>, own: ReadonlySet<string>) =>
    new Set([...dsKeys].filter((key) => key in DS_PROP_VALUES && !own.has(key)));
  const dsPropToLayer = new Map<string, string>();

  // Build dsPropToLayer reverse map
  for (const [layer, keys] of Object.entries<readonly string[]>(layerKeyMap)) {
    for (const key of keys) {
      if (!dsPropToLayer.has(key)) {
        dsPropToLayer.set(key, layer);
      }
    }
  }

  // Primitives
  for (const prim of data.primitives) {
    componentNames.add(prim.tagName);
    const props = new Set<string>();
    const propTypes = new Map<string, string>();
    const propAllowed = new Map<string, string[]>();

    for (const p of prim.ownProps) {
      props.add(p.name);
      propTypes.set(p.name, classifyPropType(p.type));
      const allowed = extractAllowedValues(p.type);
      if (allowed) propAllowed.set(p.name, allowed);
    }

    // Add DS props based on superclass
    if (prim.superclass && BASE_CLASS_LAYERS[prim.superclass]) {
      const layers = BASE_CLASS_LAYERS[prim.superclass];
      const dsKeys = getKeysForLayers(layers);
      componentKeywordProps.set(prim.tagName, keywordPropsOf(dsKeys, props));
      for (const key of dsKeys) {
        props.add(key);
        propTypes.set(key, DS_PROP_TYPE_OVERRIDES[key] ?? 'string');
      }
    }

    componentProps.set(prim.tagName, props);
    componentPropTypes.set(prim.tagName, propTypes);
    if (propAllowed.size > 0) componentPropAllowedValues.set(prim.tagName, propAllowed);
  }

  /*
    Custom elements the seed allows. Their props are whatever their manifest documents, and nothing
    of the design system's: they are not built on its base classes, so a `p` or a `bg` would be set
    as a property the element ignores.
  */
  for (const element of data.foreignElements ?? []) {
    componentNames.add(element.tagName);
    const props = new Set<string>();
    const propTypes = new Map<string, string>();
    for (const p of element.props) {
      props.add(p.name);
      propTypes.set(p.name, classifyPropType(p.type));
    }
    // An element whose manifest documents nothing is judged by name alone, not reported prop by prop.
    if (props.size) {
      componentProps.set(element.tagName, props);
      componentPropTypes.set(element.tagName, propTypes);
    }
  }

  // Components and widgets
  for (const comp of data.components) {
    componentNames.add(comp.name);
    const props = new Set<string>();
    const propTypes = new Map<string, string>();
    const propAllowed = new Map<string, string[]>();
    for (const p of comp.props) {
      props.add(p.name);
      propTypes.set(p.name, classifyPropType(p.type));
      const allowed = extractAllowedValues(p.type);
      if (allowed) propAllowed.set(p.name, allowed);
    }

    // Add DS props based on superclass (mirrors the primitives loop above)
    if (comp.superclass && BASE_CLASS_LAYERS[comp.superclass]) {
      const layers = BASE_CLASS_LAYERS[comp.superclass];
      const dsKeys = getKeysForLayers(layers);
      componentKeywordProps.set(comp.name, keywordPropsOf(dsKeys, props));
      for (const key of dsKeys) {
        props.add(key);
        propTypes.set(key, DS_PROP_TYPE_OVERRIDES[key] ?? 'string');
      }
    }

    componentProps.set(comp.name, props);
    componentPropTypes.set(comp.name, propTypes);
    if (propAllowed.size > 0) componentPropAllowedValues.set(comp.name, propAllowed);
  }

  // Universal props
  // Includes HTML global attributes that pass through to the DOM on all components
  //
  // The breakpoint tiers sit here alongside `styles` rather than in a layer, for the reason they
  // are not in `layerKeyMap` either: a layer answers "which kinds of property does this element
  // accept", and a tier is not a kind of property but a condition under which any of them apply.
  // What a tier bag may contain is bounded by the element's own layers where the CSS is generated.
  // What the declarations deprecate, from their `@deprecated` tags.
  const deprecatedElements = new Map<string, string>();
  const deprecatedProps = new Map<string, Map<string, string>>();
  const noteDeprecated = (name: string, own: string | undefined, props: readonly PropEntry[]) => {
    if (own !== undefined) deprecatedElements.set(name, own);
    for (const prop of props)
      if (prop.deprecated !== undefined) {
        const map = deprecatedProps.get(name) ?? new Map<string, string>();
        map.set(prop.name, prop.deprecated);
        deprecatedProps.set(name, map);
      }
  };
  for (const prim of data.primitives) noteDeprecated(prim.tagName, prim.deprecated, prim.ownProps);
  for (const comp of data.components) noteDeprecated(comp.name, comp.deprecated, comp.props);

  const universalProps = new Set(UNIVERSAL_PROPS);

  // Stores
  const storeNames = new Set<string>();
  const storeMembers = new Map<string, Set<string>>();
  const storeMemberMeta = new Map<string, Map<string, StateMemberMeta>>();
  const movedMembers = new Map<string, string>();
  for (const store of data.storeEntries) {
    storeNames.add(store.name);
    for (const [member, home] of Object.entries(store.homes ?? {}))
      movedMembers.set(`${home}.${member}`, `${store.name}.${member}`);
    const members = new Set<string>();
    const metaMap = new Map<string, StateMemberMeta>();
    for (const [key, meta] of Object.entries(store.state)) {
      members.add(key);
      metaMap.set(key, meta);
      // Every state member has its read status beside it (`recordTypes.declaredStatus`).
      members.add(statusName(key));
      metaMap.set(statusName(key), { type: 'object', properties: [...READ_STATUS_PROPERTIES] });
    }
    for (const a of store.actions) members.add(a);
    storeMembers.set(store.name, members);
    storeMemberMeta.set(store.name, metaMap);
  }

  // Feature-module stores, published by the host at `modules.<id>.<key>`.
  //
  // A namespace rather than a store, and deliberately given no `storeMembers` entry: which modules
  // exist is a property of the running deployment's seed, not of this build, so there is no list to
  // check a reference against and pretending otherwise would reject valid schemas. What it does buy
  // is that a module's own fragments — which can only talk to their store this way — stop being
  // unvalidatable. Before this they failed on the very first token, so no module fragment could be
  // checked at all, and a typo in one surfaces only as a component that silently renders nothing.
  storeNames.add('modules');
  // Declared operations, invoked as `ops.<namespace>.<name>` — a namespace too, checked below.
  storeNames.add('ops');
  // WE's own app contracts, one segment deeper: `weApp.<area>.<member>`, each area its own entry.
  storeNames.add(WE_APP_ROOT);
  storeMembers.set(WE_APP_ROOT, new Set(WE_APP_CONTRACTS.map((contract) => contract.area)));

  // Models
  const entityNames = new Set<string>();
  const coreEntityIris = new Map<string, string>();
  for (const model of data.models) {
    entityNames.add(model.name);
    coreEntityIris.set(model.name, `${CORE_RECORD_NAMESPACE}${model.name}`);
  }

  for (const name of data.shellComponents ?? []) {
    componentNames.add(name);
  }

  const hostFunctions = new Set(FUNCTION_CATALOGS.flatMap((catalog) => catalog.functions.map((fn) => fn.name)));

  /*
    The module catalogue, folded into every list a module can add to — and kept as its own map for
    the checks only a module has. Entities a module declares are queryable like core ones; functions
    it lends are callable like a catalog's; components it contributes are mountable like the shell's.
  */
  let modules: ValidationContext['modules'];
  if (data.modules) {
    modules = {
      members: new Map<string, Set<string> | null>(),
      parts: new Set(),
      panels: new Map(),
      functions: new Map(),
    };
    for (const entry of data.modules) {
      modules.members.set(entry.id, new Set(entry.members.map((member) => member.name)));
      for (const part of entry.parts) modules.parts.add(`${entry.id}.${part.name}`);
      modules.panels.set(entry.id, new Set(entry.panels.map((panel) => panel.name)));
      for (const entity of entry.entities) entityNames.add(entity.name);
      for (const fn of entry.functions) {
        hostFunctions.add(fn.name);
        modules.functions.set(fn.name, [...(modules.functions.get(fn.name) ?? []), entry.id]);
      }
      for (const component of entry.components) componentNames.add(component);
    }
  }

  /*
    What needs somebody to have asked: every action the context classifies, less the ambient ones.
    `record.*` is a pseudo-store with no `ambient` list, so all three are gated — which they are.
  */
  const gatedActions = new Set<string>();
  for (const store of data.storeEntries) {
    const ambient = new Set(store.ambient ?? []);
    for (const action of store.actions) if (!ambient.has(action)) gatedActions.add(`${store.name}.${action}`);
  }
  for (const entry of data.modules ?? []) {
    for (const member of entry.members) {
      if (member.kind === 'action' && !member.ambient) gatedActions.add(`modules.${entry.id}.${member.name}`);
    }
  }

  // What cannot be called with nothing — see `StoreEntry.needsArgs`.
  const argsNeeded = new Set<string>();
  for (const store of data.storeEntries)
    for (const action of store.needsArgs ?? []) argsNeeded.add(`${store.name}.${action}`);

  // What the host asks about itself, in front of a space template's call.
  const hostConfirmed = new Set<string>();
  for (const store of data.storeEntries)
    for (const action of store.destructive ?? []) hostConfirmed.add(`${store.name}.${action}`);

  const operations = data.operations ? new Map<string, OperationEntry>() : undefined;
  if (operations)
    for (const entry of data.operations ?? []) addOperation(entry, operations, gatedActions, argsNeeded, hostConfirmed);

  const pluginPlacements: NonNullable<ValidationContext['pluginPlacements']> = new Map();
  for (const catalog of data.pluginCatalogs ?? []) {
    if (!catalog.placements?.length) continue;
    const names = new Map<string, string[]>();
    for (const plugin of catalog.plugins) names.set(plugin.id, [...(names.get(plugin.id) ?? []), plugin.category]);
    const byProp =
      pluginPlacements.get(catalog.component) ??
      new Map<string, { key: string; categories: string[]; names: Map<string, string[]>; bare?: boolean }>();
    for (const { prop, key, categories, bare } of catalog.placements)
      byProp.set(prop, { key, categories, names, bare });
    pluginPlacements.set(catalog.component, byProp);
  }

  return {
    gatedActions,
    ...(operations ? { operations } : {}),
    argsNeeded,
    hostConfirmed,
    pluginPlacements,
    componentNames,
    componentProps,
    componentPropTypes,
    componentPropAllowedValues,
    componentKeywordProps,
    universalProps,
    storeNames,
    storeMembers,
    storeMemberMeta,
    movedMembers,
    entityNames,
    coreEntityIris,
    names: hostNames(data),
    dsPropToLayer,
    deprecatedElements,
    deprecatedProps,
    foreignPrefixes: [...new Set((data.foreignElements ?? []).map((element) => element.tagName.split('-')[0]))],
    hostFunctions,
    ...(modules ? { modules } : {}),
  };
}

// ── Tree walker ────────────────────────────────────────────────────

interface WalkState {
  localScope: Set<string> | null; // null = no $localState in scope
  /** What the `theme` on this node and its ancestors name for itself: colours, type roles, variants. */
  themeNames?: ThemeNames;
  /**
   * Of those, the names contributed by `$queries` — which are read-only.
   *
   * Kept apart from `localScope` because a *read* does not care which declared it (that is the
   * point of one namespace), while a *write* very much does: `$setLocal` on a hoisted query warns
   * to the console and no-ops, so the control renders, takes the click and does nothing.
   */
  queryScope: Set<string>;
  /**
   * The relations each hoisted query in scope `include`s, by query name.
   *
   * An included relation arrives as the related record, where an un-included one is its id — so the
   * same comparison works against one query and silently matches nothing against the other. See
   * {@link includedRelationComparisons}.
   */
  queryIncludes: Map<string, Set<string>>;
  /**
   * The declared `type` of each `$localState` field in scope, for the checks that care.
   *
   * Only `$toggleLocalIn` does today — it writes a set, and pointed at a boolean it would replace
   * that boolean with an array, which is silent at runtime and confusing everywhere the field is
   * read afterwards.
   */
  localTypes: Map<string, string>;
  /**
   * Names the enclosing nodes bound for an expression to read — `$each`'s `as`, `$single`'s,
   * `$agent`'s, `$surface`'s. What tells `post.title` from a typo, which the context-reference
   * strings never had: `'$psot.title'` resolved to nothing and nobody was told.
   */
  contextScope: Set<string>;
  hasRoutesAncestor: boolean;
  /**
   * Inside a `meta.panels` entry's node — a section's own tree. What refuses a `$panels` outlet
   * there: lanes hold sections, sections do not hold lanes.
   */
  insidePanel?: boolean;
  /** True only for the root template node and for route entry nodes — the positions the router
   *  actually reads routes arrays from. Child nodes that are not route entries must never own
   *  a routes array; if they do, nothing will render (the router never sees it). */
  isRouteEligible: boolean;
  /**
   * How many address segments the route a node is in spans below the template's root, for the
   * checks on relative paths (`checkRelativeTarget`). Undefined in the template's chrome, which
   * resolves a relative path from the root.
   */
  routeDepth?: number;
  /**
   * This schema is a fragment (a bare `SchemaNode` export), not a self-contained template.
   *
   * A fragment is by definition a piece of something else, and `$localState` is scoped to the node
   * that declares it — so a section composed into a page legitimately reads state that page owns.
   * Judging it standalone reports an error about correct code: the shell's language settings section
   * was flagged three times for reading `newLanguageAddress`, which the `/languages` route declares.
   */
  isFragment: boolean;
  /** The template is an app (`meta.role: 'app'`) — the only kind that places WE's own chrome. */
  isApp: boolean;
  /**
   * Locals declared somewhere this body does not see, which an author reads expecting to: in a route
   * body, the ones declared between the node with `routes` and its outlet; in a panel, the ones
   * declared below the root. By name, with where each is declared and what to do about it. A read of
   * one is warned about by name, beside the undeclared-local error, because scope that follows where
   * a body is written rather than where it is drawn is not what a React or Solid author expects.
   */
  unseenLocals?: ReadonlyMap<string, { at: string; fix: string }>;
}

/**
 * Every box under a node shaped as a control that holds nothing to press — the warning `walkNode`
 * gives, as a list of paths, for surfaces the validator is not run over (a host dialog, a kit
 * fragment) to be checked the same way.
 */
export function controlShapedBoxes(root: unknown, path = ''): string[] {
  if (Array.isArray(root)) return root.flatMap((item, i) => controlShapedBoxes(item, `${path}[${i}]`));
  if (!root || typeof root !== 'object') return [];
  const record = root as Record<string, unknown>;
  const here = borrowsControlShape(record) ? [path || '(root)'] : [];
  return [...here, ...Object.entries(record).flatMap(([key, value]) => controlShapedBoxes(value, `${path}.${key}`))];
}

/**
 * A box shaped as a control (`r: 'control'`) that is not one. Not when it holds something to press,
 * nor when it is pressed itself (`role: 'button'`, an `onClick`), which is a control drawn as a box;
 * nor when it is a picture of one hidden from assistive technology (`aria-hidden`), as a theme's
 * swatch draws a miniature button in the theme's own control shape.
 */
function borrowsControlShape(record: Record<string, unknown>): boolean {
  const props = record.props as Record<string, unknown> | undefined;
  if (typeof record.type !== 'string' || !CONTROL_SHAPED_BOXES.has(record.type) || props?.r !== 'control') return false;
  if (props.role === 'button' || props.onClick !== undefined) return false;
  if (props['aria-hidden'] === true || props['aria-hidden'] === 'true') return false;
  return !holdsControl(record);
}

/** Boxes that can be shaped as a control — see the check in `walkNode`. */
const CONTROL_SHAPED_BOXES = new Set(['Row', 'Column', 'Grid', 'Card']);

/** What counts as something to press or type into, for a box shaped as a control to hold. */
const CONTROLS = new Set([
  'we-button',
  'we-link',
  'we-tag',
  'we-move-handle',
  'we-input',
  'we-textarea',
  'we-select',
  'we-switch',
  'we-checkbox',
  'we-radio',
  'we-slider',
  'we-number-input',
  'we-date-picker',
  'we-color-picker',
  'we-icon-picker',
  'DropdownMenu',
  'Select',
  'Combobox',
  'Search',
]);

/**
 * Whether anything under a node — its children, its slots, the branches of an `$if` — is a control.
 * A module's part or a slot others fill is drawn by somebody else and may well be one (the Workshop's
 * call pill holds the call module's "continue" button as a `$part`), so either counts.
 */
function holdsControl(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(holdsControl);
  if (!node || typeof node !== 'object') return false;
  const record = node as Record<string, unknown>;
  if (
    typeof record.type === 'string' &&
    (CONTROLS.has(record.type) || record.type === '$part' || record.type === '$slot')
  )
    return true;
  return Object.values(record).some((value) => typeof value === 'object' && holdsControl(value));
}
function walkNode(
  node: unknown,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (typeof node !== 'object' || node === null) return;
  const n = node as Record<string, unknown>;

  // Shapes are the root's: one anywhere else would be a second table a `$ref` could mean.
  if (path !== '' && '$defs' in n) {
    errors.push({
      path: `${path}.$defs`,
      message: "$defs is the root's alone: move these shapes to the template root, where every $ref finds them.",
      severity: 'error',
    });
  }

  if ('leaveGuard' in n) checkLeaveGuard(n.leaveGuard, path, ctx, updateLocalScope(n, state), errors);
  // A theme answered by an expression reads like a prop of the node, in its scope.
  if (n.theme && typeof n.theme === 'object' && '$' in n.theme) {
    checkTokenValue(n.theme, path ? `${path}.theme` : 'theme', ctx, updateLocalScope(n, state), errors);
  }

  const type = n.type as string | undefined;
  if (!type || typeof type !== 'string') {
    /**
     * A node with no `type` is legitimate, and returning here used to discard its whole subtree.
     *
     * The case that matters is a **grouping route** — `{ path, children, routes }` with nothing to
     * render of its own, which is how a layout route nests its sub-routes. The default template's
     * `/space/:spaceId` is exactly that, so bailing here meant About, Globe, Cards, Flux, Graph and
     * Settings — every space view there is — were never validated at all. Unknown components and
     * misspelled props inside them passed silently, which is the opposite of what running this is
     * for.
     *
     * There is nothing to check *about* the node itself (no component, so no props to resolve
     * against one); what matters is that the walk continues through it.
     */
    checkRoutes(n, path, ctx, updateLocalScope(n, state), errors);
    const childState = Array.isArray(n.routes) ? { ...state, hasRoutesAncestor: true } : state;
    walkChildren(n, path, ctx, childState, errors);
    return;
  }

  /**
   * A box shaped as a control that holds nothing to press.
   *
   * `r: 'control'` is the radius of the things you press — buttons, tags, chips — and a theme with
   * pill-shaped buttons (Coasys Glow) makes everything in that family a pill. A box borrowing it
   * because "control" read like a sensible small radius became a pill under that theme: the
   * create-space dialog's note, a task's waiting line wrapped across two lines as one capsule. Every
   * box that rightly takes the shape — a segmented switch, a toolbar, a removable chip — holds a
   * control, and none of the wrong ones did, which is the whole test. A box inside a sheet is
   * `r: 'surface'`; a row in a list or a nav is `r: 'item'`, the item family's own corners; a note
   * is a `we-alert`.
   */
  if (borrowsControlShape(n)) {
    errors.push({
      path: `${path}.props.r`,
      message:
        `This ${type} takes the control family's corners (r: 'control') but holds nothing to press, so a theme with ` +
        `pill-shaped buttons makes it a pill. A row in a list or a nav is r: 'item'; a box inside a sheet is ` +
        `r: 'surface'; a note is a we-alert.`,
      severity: 'warning',
    });
  }

  /**
   * `$part` — a module's named fragment, placed by an interface.
   *
   * The host expands the marker before the renderer sees it, so an unknown id renders nothing and
   * warns once in a console nobody is reading. With a catalogue the id is checked here, where the
   * author is; without one only its shape is.
   */
  if (type === '$part') {
    const id = (n.props as { id?: unknown } | undefined)?.id;
    if (typeof id !== 'string' || !id.includes('.')) {
      errors.push({
        path: `${path}.props.id`,
        message: '{ type: "$part" } needs an "id" of the form "<moduleId>.<partName>"',
        severity: 'error',
      });
    } else if (id.startsWith('host.')) {
      // WE's own chrome: a known piece, and only an app template places one.
      if (!isHostPartId(id)) {
        errors.push({
          path: `${path}.props.id`,
          message: `WE has no chrome piece "${id}". The pieces an app places are ${HOST_PART_IDS.join(', ')}.`,
          severity: 'error',
        });
      } else if (!state.isApp && !state.isFragment) {
        errors.push({
          path: `${path}.props.id`,
          message: `Only an app template (meta.role: 'app') places WE's own chrome; here "${id}" would draw a second one.`,
          severity: 'error',
        });
      }
    } else if (ctx.modules && !ctx.modules.parts.has(id) && !ctx.modules.absentOptional?.has(id.split('.')[0])) {
      const hint = suggest(id, ctx.modules.parts);
      errors.push({
        path: `${path}.props.id`,
        message: `No module publishes part "${id}"${hint ? ` — did you mean "${hint}"?` : ''}`,
        severity: 'error',
      });
    }
    return;
  }

  /**
   * `$slot` outlet — where a module lets other modules contribute chrome.
   *
   * Checked rather than waved through with the other `$` types because the failure is silent in a
   * way none of theirs are: the host resolves the marker before the renderer ever sees it, so a
   * missing or misspelled `anchor` renders nothing at all and is indistinguishable from an anchor
   * nobody has contributed to. The registry reports the *other* half of this — a contribution aimed
   * at an anchor no module provides — so between them a typo is caught from whichever side it was
   * made on.
   */
  if (type === '$slot') {
    /*
      Anchors exist only in a module's chrome, where the host resolves them before anything is drawn.
      A template's own tree is drawn as it is, so a `$slot` there has nothing to resolve it and draws
      the unknown-component marker. Checked only for a whole template: a fragment may be a module's
      chrome, validated on its own.
    */
    if (!state.isFragment) {
      errors.push({
        path: `${path}.type`,
        message:
          '{ type: "$slot" } is an outlet in a module\'s own chrome, where other modules contribute; a template has ' +
          'no anchors, so here it draws an "Unknown component" marker. Place the module\'s part with $part instead.',
        severity: 'error',
      });
      return;
    }
    const anchor = (n.props as { anchor?: unknown } | undefined)?.anchor;
    if (typeof anchor !== 'string' || !anchor) {
      errors.push({
        path: `${path}.props.anchor`,
        message: '{ type: "$slot" } needs a non-empty "anchor" string naming the anchor it renders',
        severity: 'error',
      });
    }
    return;
  }

  /**
   * `$panels` outlet — a home lane, where a template lets sections live in its own flow.
   *
   * Checked for the reason `$slot` is: the host rewrites the marker before the renderer sees it, so
   * a missing `lane` renders an empty outlet that is indistinguishable from a lane nobody has put a
   * section in. And refused inside a panel's own node: lanes hold sections, sections do not hold
   * lanes. That is what keeps a position a few integers, which is what keeps two arrangements
   * mergeable per panel — make it recursive and the template's declaration stops being a suggestion
   * a drag can overrule.
   */
  if (type === '$panels') {
    const lane = (n.props as { lane?: unknown } | undefined)?.lane;
    if (typeof lane !== 'string' || !lane) {
      errors.push({
        path: `${path}.props.lane`,
        message: '{ type: "$panels" } needs a non-empty "lane" string naming the home lane it renders',
        severity: 'error',
      });
    }
    if (state.insidePanel) {
      errors.push({
        path: `${path}.type`,
        message:
          '{ type: "$panels" } cannot be inside a panel\'s node: lanes hold sections, sections do not hold lanes',
        severity: 'error',
      });
    }
    const resize = (n.props as { resize?: unknown } | undefined)?.resize;
    if (resize !== undefined && resize !== 'start' && resize !== 'end') {
      errors.push({
        path: `${path}.props.resize`,
        message: `"resize" names the edge a reader drags: "end" for a column on the left, "start" for one on the right — got ${JSON.stringify(resize)}`,
        severity: 'error',
      });
    }
    return;
  }

  /**
   * `$page` — a page of the template's routes drawn at `path`, under an address of its own.
   *
   * Checked for the reason `$panels` is: the host rewrites the marker, and a page with no address
   * would open at the template's root and look like a working page. `path` is a string, or an
   * expression answering one (a panel's `panel.inputs.path`). Only inside a panel's node: a page in
   * the template's own flow is a route, which is what the main view already is.
   */
  if (type === '$page') {
    const pagePath = (n.props as { path?: unknown } | undefined)?.path;
    const isExpression = typeof pagePath === 'object' && pagePath !== null && '$' in pagePath;
    if (!isExpression && (typeof pagePath !== 'string' || !pagePath)) {
      errors.push({
        path: `${path}.props.path`,
        message:
          '{ type: "$page" } needs a "path": the address the page opens at, a string or an expression (`{ "$": "panel.inputs.path" }`)',
        severity: 'error',
      });
    }
    if (!state.insidePanel) {
      errors.push({
        path: `${path}.type`,
        message:
          '{ type: "$page" } belongs in a panel\'s node: the template\'s own flow draws its routes with "$routes"',
        severity: 'error',
      });
    }
    return;
  }

  /*
    A shared shape that could not be put in its place. The tree is walked expanded, so a `$ref` still
    here is one `expandDefinitions` left standing: it names no definition, or one already open above
    it. Either way the page draws a marker in its place.
  */
  if (type === REF_TYPE) {
    const def = (n.props as RefProps | undefined)?.def;
    errors.push(
      unresolvedRef(n) === 'cycle'
        ? {
            path: `${path}.props.def`,
            message: `The shape "${String(def)}" contains a { type: "$ref" } to itself, so it would never end: it is drawn once, and a marker stands where it reaches itself again.`,
            severity: 'error',
          }
        : {
            path: `${path}.props.def`,
            message: `{ type: "$ref" } names "${String(def)}", which is not one of the root's $defs, so a marker is drawn in its place.`,
            severity: 'error',
          },
    );
    return;
  }

  /*
    `$if` draws one of two nodes, `then` or `else`, and nothing else: children written on it are never
    drawn. Refused rather than drawn, since "children when true" and "children always" are both
    plausible readings and a template saying neither is better told than guessed at.
  */
  if (type === '$if' && Array.isArray(n.children) && n.children.length > 0) {
    errors.push({
      path: `${path}.children`,
      message:
        `{ type: "$if" } draws its "then" or its "else", never children, so these ${n.children.length} would not ` +
        'appear. Move them into "then" — one node, or a node with no type holding several.',
      severity: 'error',
    });
  }

  // Skip operator nodes
  if (type.startsWith('$') && type !== '$routes') {
    // Still walk into operator internals
    walkOperatorNode(n, path, type, ctx, state, errors);
    return;
  }

  // $routes outlet
  if (type === '$routes') {
    if (!state.hasRoutesAncestor) {
      errors.push({
        path: `${path}.type`,
        message: '{ type: "$routes" } found but no "routes" array on any ancestor',
        severity: 'warning',
      });
    }
    return;
  }

  /*
    A native element outside the allowlist is refused by the renderer — it renders nothing — so say
    so here, where an author can act on it, rather than leave it to look like a typo.
  */
  if (/^[a-z][a-z0-9]*$/.test(type) && !isTemplateElement(type)) {
    errors.push({
      path: `${path}.type`,
      message:
        `<${type}> is not an element a template may mount: it runs code, loads something into the page, ` +
        `or creates a document of its own, so it renders nothing. For an embedded page use we-iframe; for ` +
        `formatted markup use we-html or we-markdown.`,
      severity: 'error',
    });
    return;
  }

  // Skip HTML elements — except a write on an event nobody causes, which native elements are the
  // commonest way to reach: an `img` that loads, a `details` that starts open, an `input` that autofocuses.
  if (isTemplateElement(type)) {
    for (const [propName, propValue] of Object.entries((n.props as Record<string, unknown>) ?? {})) {
      checkUnaskedWrite(propName, propValue, `${path}.props.${propName}`, ctx, errors);
    }
    walkChildren(n, path, ctx, state, errors);
    return;
  }

  // Check component exists
  if (!ctx.componentNames.has(type)) {
    const suggestion = suggest(type, ctx.componentNames);
    const didYouMean = suggestion ? ` Did you mean "${suggestion}"?` : '';
    errors.push({
      path: `${path}.type`,
      message: `Unknown component "${type}".${didYouMean}`,
      severity: 'error',
    });
    // Don't check props on unknown components
    walkChildren(n, path, ctx, state, errors);
    return;
  }
  const elementDeprecation = ctx.deprecatedElements?.get(type);
  if (elementDeprecation !== undefined)
    errors.push({
      path: `${path}.type`,
      message: `"${type}" is deprecated${elementDeprecation ? `: ${elementDeprecation.replace(/\.$/, '')}` : ''}. It goes at the next major of the core catalog.`,
      severity: 'warning',
    });

  /**
   * Bring this node's own `$localState` into scope *before* reading its props.
   *
   * Declaring state and consuming it on the same node is the ordinary shape — a button that owns a
   * `joining` flag sets it in `onClick` and reads it in `loading` — and checking props against the
   * parent scope reported every one of those as undeclared. The runtime has no such ordering: the
   * signals are created on mount, before any prop resolves.
   */
  const newState = updateLocalScope(n, state);

  checkHoistedQueries(n, path, ctx, newState, errors);

  // Check props
  const props = n.props as Record<string, unknown> | undefined;
  if (props && typeof props === 'object') {
    checkProps(props, path, type, ctx, newState, errors);
    if (type === 'we-button') checkWordlessButton(n, props, path, errors);
  }

  // Check routes
  checkRoutes(n, path, ctx, newState, errors);

  // If this node has routes, children need hasRoutesAncestor so $routes outlet is valid
  const childState = Array.isArray(n.routes) ? { ...newState, hasRoutesAncestor: true } : newState;

  // Walk children
  walkChildren(n, path, ctx, childState, errors);
}

/**
 * A node's `leaveGuard`: `when` is read like a prop of the node, in its scope — so it may read the
 * node's own `$localState`, which is the usual case (a form's draft) — and `message` is text. The
 * shape is the schema's; what is checked here is what the expression reads.
 */
function checkLeaveGuard(
  guard: unknown,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  const at = path ? `${path}.leaveGuard` : 'leaveGuard';
  if (typeof guard !== 'object' || guard === null || Array.isArray(guard) || !('when' in guard)) {
    errors.push({
      path: at,
      message: 'leaveGuard is { "when": <expression>, "message"?: <text> }: "when" says when there is work to lose.',
      severity: 'error',
    });
    return;
  }
  const { when, message } = guard as { when: unknown; message?: unknown };
  checkTokenValue(when, `${at}.when`, ctx, state, errors);
  if (message !== undefined && typeof message !== 'string') {
    errors.push({ path: `${at}.message`, message: 'leaveGuard.message is text.', severity: 'error' });
  }
}

function walkOperatorNode(
  n: Record<string, unknown>,
  path: string,
  type: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  const props = n.props as Record<string, unknown> | undefined;
  if (!props) return;

  /*
    Every prop on an operator node, checked as a token.

    Only `$if`'s condition used to be, which left the most data-dense prop in the language unexamined:
    `$each`'s `items` is where a `$query` lives, and nothing looked at it. That is the last link in the
    chain that let `spaceStore.signalTypesBySlug` outlive the store refactor that deleted it — the
    route wasn't walked, the docs still listed the member, and even once both were fixed the `$query`
    holding it sat in a prop nobody read.

    A generic pass rather than a per-operator list, so an operator added later is covered by default
    instead of silently exempt. There is no known-prop check to make here — an operator's props are
    its own grammar, not a component's registered surface.
  */
  for (const [key, value] of Object.entries(props)) {
    // `then`/`else` hold schema *nodes*, not tokens — walked below, where a token in that slot is
    // itself reported as the mistake it is.
    if (type === '$if' && (key === 'then' || key === 'else')) continue;
    // A slot's default is a node too, and `accepts` is the slot's type, not a token.
    if (type === VIEW_SLOT && (key === 'default' || key === 'accepts')) continue;
    checkTokenValue(value, `${path}.props.${key}`, ctx, state, errors);
    // No registry entry for an operator's own props; the name test is the whole check there.
    checkValuePositionIf(key, value, `${path}.props.${key}`, undefined, errors);
  }

  if (type === '$if') {
    checkBranchSlot(props.then, `${path}.props.then`, ctx, state, errors);
    checkBranchSlot(props.else, `${path}.props.else`, ctx, state, errors);
  }

  if (type === VIEW_SLOT) checkViewSlot(props, path, ctx, state, errors);

  // A name a handler binds for itself hides the item inside every handler below: `event.id` in an
  // onClick reads the click, not the row, and the write lands nowhere with no error to say why.
  // Only flagged when some handler below reads the name; a row named `event` that no handler
  // touches is fine.
  if (
    BINDING_DEFAULTS[type] !== undefined &&
    typeof props.as === 'string' &&
    HANDLER_NAMES.has(props.as) &&
    handlerReads(n, props.as)
  ) {
    errors.push({
      path: `${path}.props.as`,
      message: `"${props.as}" is a name every handler binds for what it was given, so inside an onClick or onChange below it reads that and not this ${type === '$each' ? 'row' : 'value'}. Name it something else ("ev", "row", "it").`,
      severity: 'warning',
    });
  }

  // Walk children of operator nodes, with whatever name this one binds for them.
  walkChildren(n, path, ctx, withBoundName(type, props, state), errors);
}

/**
 * `$viewSlot` — a place a view is drawn, which the host expands (see `viewSlots.ts`).
 *
 * Its shape is checked here because a slot that is wrong in shape expands to nothing: no id means no
 * address or setting to key a choice by, and no `accepts` means no view can be said to fit. Its default
 * is the template's own node, drawn with `subject` bound, so it is walked with that name in scope.
 */
function checkViewSlot(
  props: Record<string, unknown>,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (typeof props.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(props.id)) {
    errors.push({
      path: `${path}.props.id`,
      message: '{ type: "$viewSlot" } needs an "id": lower-case letters, digits and dashes, starting with a letter.',
      severity: 'error',
    });
  }
  const accepts = props.accepts as { subject?: unknown } | undefined;
  if (!accepts || typeof accepts !== 'object' || !['space', 'record', 'agent'].includes(accepts.subject as string)) {
    errors.push({
      path: `${path}.props.accepts`,
      message:
        '{ type: "$viewSlot" } needs "accepts": what it hands its view — { subject: "space" }, { subject: "agent" }, ' +
        'or { subject: "record", entity?, kind? }.',
      severity: 'error',
    });
  }
  if (props.subject === undefined) {
    errors.push({
      path: `${path}.props.subject`,
      message:
        '{ type: "$viewSlot" } needs "subject": an expression answering { type, id, … } for the view to start from.',
      severity: 'error',
    });
  }
  const withSubject = { ...state, contextScope: new Set([...state.contextScope, 'subject']) };
  if (props.default && typeof props.default === 'object')
    checkBranchSlot(props.default, `${path}.props.default`, ctx, withSubject, errors);
}

/** Names a handler binds for what it was given (see `propResolvers`), and so hides inside it. */
const HANDLER_NAMES = new Set(['event', 'result', 'arg']);

/** Whether a handler anywhere under `node` reads `name` in one of its expressions. */
function handlerReads(node: unknown, name: string): boolean {
  const reads = new RegExp(`(^|[^\\w.$])${name}\\b`);
  const inHandler = (value: unknown): boolean => {
    if (typeof value === 'string') return false;
    if (Array.isArray(value)) return value.some(inHandler);
    if (!value || typeof value !== 'object') return false;
    const record = value as Record<string, unknown>;
    if (typeof record.$ === 'string' && reads.test(record.$)) return true;
    return Object.values(record).some(inHandler);
  };
  const visit = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(visit);
    if (!value || typeof value !== 'object') return false;
    return Object.entries(value as Record<string, unknown>).some(([key, child]) =>
      /^on[A-Z]/.test(key) || key.startsWith('on:') ? inHandler(child) : visit(child),
    );
  };
  return visit(node);
}

/** The context name a binding operator gives its subtree, if this is one. */
const BINDING_DEFAULTS: Record<string, string> = {
  $each: 'item',
  $single: 'item',
  $agent: 'agent',
  $surface: 'surface',
};

function withBoundName(type: string, props: Record<string, unknown>, state: WalkState): WalkState {
  const fallback = BINDING_DEFAULTS[type];
  if (fallback === undefined) return state;
  const name = typeof props.as === 'string' && props.as ? props.as : fallback;
  const contextScope = new Set(state.contextScope);
  contextScope.add(name);
  return { ...state, contextScope };
}

/**
 * An expression, parsed and checked against what this node can see.
 *
 * Both halves report a column — the offset into the source the author wrote — because "somewhere
 * in this string" is not a location an authoring loop can act on, and the string can be long.
 */
function checkExpressionToken(
  source: string,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  let ast;
  try {
    ast = parseExpression(source);
  } catch (error) {
    if (error instanceof ExpressionSyntaxError) {
      errors.push({
        path: `${path}.$`,
        message: `Expression: ${error.message} (column ${error.span[0]})`,
        severity: 'error',
      });
      return;
    }
    throw error;
  }
  const issues = checkExpression(ast, {
    storeNames: ctx.storeNames,
    wholeNamespaces: CONTRACT_NAMESPACE_NAMES,
    storeMembers: ctx.storeMembers,
    movedMembers: ctx.movedMembers,
    // A whole template with no `$localState` has an empty scope, not an unknowable one.
    locals: state.localScope ?? (state.isFragment ? null : new Set()),
    contextNames: state.contextScope,
    strict: !state.isFragment,
    hostFunctions: ctx.hostFunctions,
    moduleMembers: ctx.modules?.members,
  });
  for (const issue of issues) {
    errors.push({
      path: `${path}.$`,
      message: `Expression: ${issue.message} (column ${issue.span[0]})`,
      severity: issue.severity,
    });
  }
  /*
    A name two modules both lend is a call nobody can say the meaning of: the host keeps whichever
    registered first. Reported at the call, since that is where it changes what a template draws.
  */
  const lenders = ctx.modules?.functions;
  if (lenders) {
    const reported = new Set<string>();
    walkExpr(ast, (node) => {
      if (node.kind !== 'call' || reported.has(node.callee)) return;
      const modules = lenders.get(node.callee);
      if (!modules || modules.length < 2) return;
      reported.add(node.callee);
      errors.push({
        path: `${path}.$`,
        message: `Expression: "${node.callee}" is lent by more than one module (${modules.join(', ')}), so which one answers is not known. A module's functions are named with its id first; one of them is not.`,
        severity: 'error',
      });
    });
  }
  for (const message of includedRelationComparisons(ast, state.queryIncludes)) {
    errors.push({ path: `${path}.$`, message, severity: 'warning' });
  }
  /*
    `currentDataset` is the backend's own handle, so its fields are that backend's: an in-memory one
    has an `id` where another has none, and a read that works in one host is empty in the next. Only
    its presence, and passing it on as a dataset, mean the same everywhere.
  */
  for (const { root, path: read } of referencedPaths(ast)) {
    if (root !== 'currentDataset' || !read.length) continue;
    errors.push({
      path: `${path}.$`,
      message: `currentDataset.${read.join('.')}: currentDataset is the backend's own dataset handle, and what fields it has differs by backend. Use it only as a value (a condition, a dataset). The space on screen is spaceSettings.currentSpace.`,
      severity: 'error',
    });
    break;
  }
  if (state.unseenLocals?.size) {
    const warned = new Set<string>();
    for (const { root, path: read } of referencedPaths(ast)) {
      const [field] = read;
      const unseen = root === 'local' && field ? state.unseenLocals.get(field) : undefined;
      if (!unseen || state.localScope?.has(field) || warned.has(field)) continue;
      warned.add(field);
      errors.push({
        path: `${path}.$`,
        message: `local.${field} is declared at ${unseen.at.replace(/^\./, '')}, ${unseen.fix}`,
        severity: 'warning',
      });
    }
  }
}

/** A child's position as a validator path segment: `children[0]`, `slots.header`, `props.then`. */
function positionSegment(at: ChildPosition): string {
  switch (at.in) {
    case 'children':
    case 'routes':
    case 'panels':
      return `${at.in}[${at.index}]`;
    default:
      return `${at.in}.${at.name}`;
  }
}

/** The `$localState` and `$queries` names a node declares. */
function declaredLocals(node: SchemaNode): string[] {
  const own = (value: unknown) => (value && typeof value === 'object' ? Object.keys(value) : []);
  return [...own(node.$localState), ...own(node.$queries)];
}

/**
 * The locals declared on the way from a node with `routes` to its `$routes` outlet: on every node
 * between the two (not the node itself, which its routes see), by name, with the first node's path.
 */
function localsOnTheWayToOutlet(node: SchemaNode, path: string): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (parent: SchemaNode, at: string) =>
    forEachChild(
      parent,
      (child, position) => {
        if (child.type === '$routes' || !hasRoutesOutlet(child)) return;
        const childPath = `${at}.${positionSegment(position)}`;
        for (const name of declaredLocals(child)) if (!found.has(name)) found.set(name, childPath);
        visit(child, childPath);
      },
      OUTLET_POSITIONS,
    );
  visit(node, path);
  return found;
}

/** The locals declared anywhere in a template's tree below its root, by name, with the first node's path. */
function localsBelowRoot(root: SchemaNode): Map<string, string> {
  const found = new Map<string, string>();
  const visit = (parent: SchemaNode, at: string) =>
    forEachChild(
      parent,
      (child, position) => {
        const childPath = `${at}.${positionSegment(position)}`;
        for (const name of declaredLocals(child)) if (!found.has(name)) found.set(name, childPath);
        visit(child, childPath);
      },
      ['children', 'slots', 'props', 'routes'],
    );
  visit(root, '');
  return found;
}

/** `local.<name>`, as the expression tree spells it — or undefined. */
function localQueryName(expr: Expr | undefined): string | undefined {
  if (expr?.kind !== 'member' || expr.object.kind !== 'ident' || expr.object.name !== 'local') return undefined;
  return expr.property;
}

/** Every sub-expression of a node, whatever its kind. */
function subExpressions(expr: Expr): Expr[] {
  const out: Expr[] = [];
  const take = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if ('kind' in value && 'span' in value) out.push(value as Expr);
    else if ('key' in value && 'value' in value) take((value as { value: unknown }).value);
  };
  for (const value of Object.values(expr)) {
    if (Array.isArray(value)) value.forEach(take);
    else take(value);
  }
  return out;
}

/**
 * Comparisons that treat an included relation as an id — which it is not, so they never match.
 *
 * With `include: { item: true }`, `loan.item` is the item record; without it, the item's id. So
 * `local.loans.find(l, l.item == it.id)` and `find(local.loans, { item: it.id })` work against one
 * query and match nothing against the other, with no error anywhere: a tool library read every tool
 * as available because of it. Two shapes are reported:
 *
 * - a comprehension over an including query comparing `row.<relation>` itself (not `.id`), and
 * - a `find`/`filter` over one with a where-object keyed by the included relation.
 *
 * A warning rather than an error: comparing two records is legal, just almost never meant.
 */
function includedRelationComparisons(ast: Expr, includes: Map<string, Set<string>>): string[] {
  if (!includes.size) return [];
  const found: string[] = [];
  const visit = (expr: Expr, rows: Map<string, { query: string; relations: Set<string> }>) => {
    if (expr.kind === 'macro') {
      const query = localQueryName(expr.receiver);
      const relations = query ? includes.get(query) : undefined;
      visit(expr.receiver, rows);
      const inner = new Map(rows);
      if (query && relations) inner.set(expr.variable, { query, relations });
      else inner.delete(expr.variable);
      visit(expr.body, inner);
      return;
    }
    if (expr.kind === 'binary' && (expr.op === '==' || expr.op === '!=' || expr.op === 'in')) {
      for (const side of [expr.left, expr.right]) {
        if (side.kind !== 'member' || side.object.kind !== 'ident') continue;
        const row = rows.get(side.object.name);
        if (!row?.relations.has(side.property)) continue;
        found.push(
          `"${side.object.name}.${side.property}" is the included ${side.property} record, not its id, because ` +
            `the query "${row.query}" includes ${side.property} — so this comparison never matches. ` +
            `Compare "${side.object.name}.${side.property}.id".`,
        );
      }
    }
    if (expr.kind === 'call' && (expr.callee === 'find' || expr.callee === 'filter')) {
      const operands = expr.receiver ? [expr.receiver, ...expr.args] : expr.args;
      const query = localQueryName(operands[0]);
      const relations = query ? includes.get(query) : undefined;
      const where = operands[1];
      if (query && relations && where?.kind === 'object') {
        for (const entry of where.entries) {
          if (!relations.has(entry.key)) continue;
          found.push(
            `The where-object key "${entry.key}" compares the included ${entry.key} record, because the query ` +
              `"${query}" includes ${entry.key} — so it never equals an id. Use a comprehension: ` +
              `local.${query}.${expr.callee}(row, row.${entry.key}.id == …).`,
          );
        }
      }
    }
    for (const child of subExpressions(expr)) visit(child, rows);
  };
  visit(ast, new Map());
  return found;
}

/**
 * A `then`/`else` slot on a **block-level** `$if` node must hold a schema node.
 *
 * The renderer passes these straight to `renderNode`, so an operator token — `{ $if: … }`,
 * `{ $store: … }` — has no `type` and renders nothing at all. Silently, and only at runtime.
 *
 * The mistake is easy because both spellings are real and look interchangeable: `{ $if: … }` is
 * the prop-level operator, legal in any prop value, while `{ type: '$if', props: { … } }` is the
 * node. Nesting one conditional inside another's `else` is exactly where an author reaches for the
 * wrong one — and this validator used to accept it, which is how a token in that slot blanked WE's
 * entire sign-in screen with every check passing.
 */
function checkBranchSlot(
  value: unknown,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (value === undefined || value === null) return;

  // Strings are legal — a text child.
  if (typeof value !== 'object') return;

  // A node stays a node whatever `$`-prefixed siblings it carries: `$localState` and `$queries`
  // live alongside `type`, so "has a $ key" alone does not make something a token.
  const record = value as Record<string, unknown>;
  const isNode = 'type' in record || 'children' in record;

  if (!isNode && isTokenObject(value)) {
    const keys = Object.keys(value).filter((k) => k.startsWith('$'));
    const asNode = keys.includes('$if')
      ? ` Write it as a node: { type: "$if", props: { … } }.`
      : ` This slot renders a node, so a "${keys[0]}" token here renders nothing.`;
    errors.push({
      path,
      message: `Operator token "${keys[0]}" used where a schema node is required.${asNode}`,
      severity: 'error',
    });
    // Still walk the token's internals so store/action typos inside it are reported too.
    checkTokenValue(value, path, ctx, state, errors);
    return;
  }

  walkNode(value, path, ctx, state, errors);
}

/** Two sets of theme names as one: what either theme names. */
function mergeThemeNames(a: ThemeNames | undefined, b: ThemeNames): ThemeNames {
  if (!a) return b;
  const variants = new Map(a.variants);
  for (const [component, names] of b.variants)
    variants.set(component, new Set([...(variants.get(component) ?? []), ...names]));
  return {
    colors: new Set([...a.colors, ...b.colors]),
    typeRoles: new Set([...a.typeRoles, ...b.typeRoles]),
    variants,
  };
}

/** The names a `theme` written on the node gives, added to those of the themes around it. */
function withNodeTheme(n: Record<string, unknown>, state: WalkState): WalkState {
  const theme = n.theme;
  if (!theme || typeof theme !== 'object' || Array.isArray(theme) || '$' in theme) return state;
  return { ...state, themeNames: mergeThemeNames(state.themeNames, themeNames(theme)) };
}

function updateLocalScope(n: Record<string, unknown>, given: WalkState): WalkState {
  const state = withNodeTheme(n, given);
  // Both live on the node itself (siblings of type/props/children), not inside props.
  const localState = n.$localState as Record<string, unknown> | undefined;
  /**
   * Hoisted queries declare `$local` names too — they share one namespace with `$localState`, and a
   * node reads `{ $local: 'signalTypes' }` without caring which declared it.
   *
   * Missed until `$count`'s internals started being walked, at which point every read of a hoisted
   * query was reported as undeclared. Registering them here is what makes those reads legal — and,
   * in the other direction, makes a typo in a `$queries` key catchable at last.
   */
  const queries = n.$queries as Record<string, unknown> | undefined;

  const hasState = localState && typeof localState === 'object';
  const hasQueries = queries && typeof queries === 'object';
  if (!hasState && !hasQueries) return state;

  const newFields = new Set(state.localScope ?? []);
  const newTypes = new Map(state.localTypes);
  if (hasState)
    for (const [key, field] of Object.entries(localState)) {
      newFields.add(key);
      const declared = (field as { type?: unknown } | null)?.type;
      if (typeof declared === 'string') newTypes.set(key, declared);
    }
  const newQueries = new Set(state.queryScope);
  if (hasQueries)
    for (const key of Object.keys(queries)) {
      newQueries.add(key);
      // Each hoisted query has its read status beside it (`<name>Status`), so a template can hold a
      // skeleton instead of flashing its empty state. Read-only, like the query itself.
      newQueries.add(statusName(key));
    }
  // A `$localState` field on the same node shadows the hoisted query of that name, so the write
  // check below must not treat it as read-only any more.
  if (hasState) for (const key of Object.keys(localState)) newQueries.delete(key);
  for (const key of newQueries) newFields.add(key);
  const newIncludes = new Map(state.queryIncludes);
  if (hasQueries)
    for (const [key, query] of Object.entries(queries)) {
      const include = (query as { include?: unknown } | null)?.include;
      const relations =
        include && typeof include === 'object' ? Object.keys(include).filter((name) => !name.startsWith('$')) : [];
      if (relations.length) newIncludes.set(key, new Set(relations));
      else newIncludes.delete(key);
    }
  if (hasState) for (const key of Object.keys(localState)) newIncludes.delete(key);
  return {
    ...state,
    localScope: newFields,
    queryScope: newQueries,
    queryIncludes: newIncludes,
    localTypes: newTypes,
  };
}

/**
 * `BlockComposer` given an `onSave` but no `onReady`.
 *
 * The composer is pull-based: `onSave` fires when somebody calls the `save()` it hands out through
 * `onReady`, not when the user types. So this combination means the template has a save handler
 * nothing will ever trigger — and because `onReady` is optional, the composer falls back to
 * rendering a floppy-disk button of its own, leaving two buttons on screen of which only the
 * unexpected one works. The template's own button, wired to a draft that was never filled in,
 * submits `null` and fails inside `persistNode`, several frames from the cause.
 *
 * A hard-coded component rule rather than something derived, because the constraint is not
 * expressible in the manifest: it is a relationship *between* two optional props. Kept next to the
 * generic prop checks so the one component this applies to is visible rather than buried.
 *
 * The fix at a call site is almost always "use `composerModal` from `@we/template-kit`", which owns
 * the handshake.
 */
function checkComposerHandshake(
  props: Record<string, unknown>,
  path: string,
  componentType: string,
  errors: ValidationError[],
): void {
  if (componentType !== 'BlockComposer') return;
  if (props.onSave === undefined || props.onReady !== undefined) return;
  errors.push({
    path: `${path}.props.onSave`,
    message:
      'BlockComposer has "onSave" but no "onReady" — onSave only fires when the composer\'s own save() ' +
      'is called, and save() is handed out through onReady. Without it this handler never runs, and the ' +
      'composer renders its own save button instead. Use composerModal from @we/template-kit, or wire ' +
      'onReady to a function-typed $localState field and call it with $callLocal.',
    severity: 'error',
  });
}

/**
 * A button given only a `label` draws with nothing in it: `label` is what a screen reader says, for a
 * button whose face is an icon. It is the natural first guess for a button's words, and nothing about
 * the result says why it is blank.
 */
function checkWordlessButton(
  node: Record<string, unknown>,
  props: Record<string, unknown>,
  path: string,
  errors: ValidationError[],
): void {
  if (props.label === undefined || props.text !== undefined) return;
  const children = node.children;
  if (Array.isArray(children) ? children.length : children !== undefined) return;
  if (node.slots !== undefined) return;
  // A bare button given a height of its own is a place to press laid over a drawing, not a blank one.
  if (props.variant === 'bare' && props.height !== undefined) return;
  errors.push({
    path: `${path}.props.label`,
    message:
      'This we-button draws blank: `label` is only read aloud, for a button showing just an icon. Put the words it ' +
      'shows in `text`, or in its children.',
    severity: 'error',
  });
}

/**
 * The strings an expression can answer with, as far as its text says: each arm of a choice, either
 * side of `??`, what a list or a lookup written out in it holds. A string it only works with is not
 * one: `':'` in `split(item.start, ':')` is never the value of the prop, nor is one compared with or
 * joined into a longer text.
 */
function literalAnswers(source: string): string[] {
  const answersOf = (e: Expr): string[] => {
    switch (e.kind) {
      case 'literal':
        return typeof e.value === 'string' ? [e.value] : [];
      case 'conditional':
        return [...answersOf(e.consequent), ...answersOf(e.alternate)];
      case 'logical':
        return e.op === '??' ? [...answersOf(e.left), ...answersOf(e.right)] : [];
      case 'list':
        return e.elements.flatMap(answersOf);
      case 'object':
        return e.entries.flatMap((entry) => answersOf(entry.value));
      case 'member':
      case 'index':
        return answersOf(e.object);
      default:
        return [];
    }
  };
  try {
    return answersOf(parseExpression(source));
  } catch {
    // Reported by the expression's own check.
    return [];
  }
}

/**
 * Semantic roles as a *template* spells them — kebab-case — mapped from the camelCase a `ThemeRole`
 * uses. The two spellings are unavoidable (one is a TypeScript key, the other a CSS custom property)
 * and confusing them fails in the worst possible way: `tokenVar` does not recognise `surfaceSunken`,
 * so it emits `var(--we-color-surfaceSunken)`, a variable that does not exist, and the declaration
 * is dropped. No error, no fallback — the element simply paints nothing, which reads as a layout
 * bug somewhere else entirely. Migrating the repo's templates to roles hit this on ~690 call sites
 * at once, all of them silent.
 */
const ROLE_SPELLINGS = new Map(
  Object.keys(role).map((name) => [name, name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)]),
);
const COLOUR_PROPS = new Set(['bg', 'color', 'borderColor', 'fadeColor', 'bgImageTint', 'ring']);
const BORDER_PROPS = new Set(['border', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft']);

/**
 * Flag a role named in camelCase, wherever a colour can appear — including behind `$if` — and a name
 * that is no role and that no theme in reach gives as one of its own colours.
 */
function checkColourValue(
  propName: string,
  value: unknown,
  path: string,
  errors: ValidationError[],
  ctx?: ValidationContext,
  state?: WalkState,
): void {
  // A colour computed by an expression is one of its string literals — `open ? 'accentSoft' : 'surface'`.
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$)))
      checkColourValue(propName, literal, path, errors, ctx, state);
    return;
  }
  if (typeof value === 'string') {
    const candidate = BORDER_PROPS.has(propName) ? value.split(' ').slice(2).join(' ') : value;
    // Only when the two spellings actually differ — `page` and `surface` are the same either way.
    const kebab = ROLE_SPELLINGS.get(candidate);
    if (kebab && kebab !== candidate) {
      errors.push({
        path,
        message:
          `"${candidate}" is a role name in its TypeScript spelling; a schema writes roles kebab-cased. ` +
          `Use "${kebab}". As written it resolves to a CSS variable that does not exist, so nothing is painted.`,
        severity: 'error',
      });
      return;
    }
    checkNamedColour(candidate.trim(), path, errors, ctx, state);
  }
}

/** The built-in roles, kebab-cased, for a nearest-name hint. */
const ROLE_NAME_LIST = [...ROLE_SPELLINGS.values()];

/**
 * A colour named that is no built-in role: one a theme gives (`roles: { gutter: '#4d576a' }`), or a
 * typo. A theme on the node or an ancestor, or the one the caller judges against, says which.
 * Without one it may be either, and draws nothing under a theme that does not name it, so it is a
 * warning; against a known theme that does not name it, it draws nothing, so it is an error.
 */
function checkNamedColour(
  word: string,
  path: string,
  errors: ValidationError[],
  ctx?: ValidationContext,
  state?: WalkState,
): void {
  if (!isNamedColourShape(word)) return;
  if (state?.themeNames?.colors.has(word) || ctx?.themeNames?.colors.has(word)) return;
  const near = suggest(word, ROLE_NAME_LIST);
  const hint = near ? ` Did you mean the role "${near}"?` : '';
  if (ctx?.themeNames)
    errors.push({
      path,
      message:
        `"${word}" is no role, and the theme this is judged against names no colour "${word}", so it draws ` +
        `nothing. Name it in the theme's roles, or write a role.${hint}`,
      severity: 'error',
    });
  else
    errors.push({
      path,
      message:
        `"${word}" is no built-in role, so it draws only under a theme that names it in its roles ` +
        `(roles: { "${word}": "#…" }); under any other theme it draws nothing.${hint}`,
      severity: 'warning',
    });
}

/**
 * Whether a variant a component does not list is one a theme around it names, and if not, how a
 * theme would. A theme adds a variant to any component as `components.<name>.variants.<variant>`,
 * and `we-text` also draws a type role the theme names (`typeStyles.kicker`) as its variant. Under a
 * theme that names neither, the component draws its default look, so an unknown name stays a
 * warning unless a theme the node sits in names it.
 */
function themeVariantOf(
  componentType: string,
  variant: string,
  ctx: ValidationContext,
  state: WalkState,
): { known: boolean; hint: string; where: string } | undefined {
  if (!componentType.startsWith('we-')) return undefined;
  const component = componentType.slice('we-'.length);
  const dashed = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const names = [state.themeNames, ctx.themeNames];
  const known = names.some(
    (n) =>
      n?.variants.get(component)?.has(variant) ||
      (component === 'text' && [...(n?.typeRoles ?? [])].some((role) => dashed(role) === dashed(variant))),
  );
  const where =
    component === 'text'
      ? `typeStyles.${variant} (a type role of its own) or components.text.variants.${variant}`
      : `components.${component}.variants.${variant}`;
  const hint = ctx.themeNames
    ? ` — and the theme this is judged against does not name it either; a theme adds it as ${where}.`
    : ` — or a variant a theme names for itself, as ${where}; under a theme that does not, "${componentType}" draws its default look.`;
  return { known, hint, where };
}

/**
 * A spacing value that is neither a step of the scale, a theme family nor CSS.
 *
 * `gap: '050'` reads as "half of 100" and is not a token — the scale starts `0`, `100`, `200`. It
 * resolved to `var(--we-space-050)`, a variable nothing declares, so the gap was silently zero, and
 * nothing said so: the prop is typed `SpaceValue`, which classifies as a plain string, and the
 * runtime's unknown-token warning only fired on names made of letters. Six call sites shipped it,
 * one of them inside a segmented control whose padding was therefore never there.
 *
 * Families are per axis: `p: 'surface'` and `gap: 'control'` resolve, `m: 'surface'` does not.
 */
const SPACE_SCALE = new Set(Object.keys(space));
const PADDING_PROPS = new Set(['p', 'px', 'py', 'pt', 'pr', 'pb', 'pl']);
const MARGIN_AND_OFFSET_PROPS = new Set(['m', 'mx', 'my', 'mt', 'mr', 'mb', 'ml', 'top', 'right', 'bottom', 'left']);
const SPACE_FAMILIES = {
  // Across or down: `px: 'gutter'` resolves, `py: 'gutter'` does not. `p` needs both.
  paddingX: new Set(Object.keys(semanticValues('paddingX'))),
  paddingY: new Set(Object.keys(semanticValues('paddingY'))),
  gap: new Set(Object.keys(semanticValues('gap'))),
};
const ACROSS_PROPS = new Set(['px', 'pl', 'pr']);
const DOWN_PROPS = new Set(['py', 'pt', 'pb']);
/** The padding families a padding prop takes: those with a length on each axis it sets. */
const paddingFamiliesFor = (prop: string): Set<string> =>
  ACROSS_PROPS.has(prop)
    ? SPACE_FAMILIES.paddingX
    : DOWN_PROPS.has(prop)
      ? SPACE_FAMILIES.paddingY
      : new Set([...SPACE_FAMILIES.paddingX].filter((name) => SPACE_FAMILIES.paddingY.has(name)));
/** The bags whose keys are DS props in their own right, so a `mdUpProps: { gap: '050' }` is caught too. */
const PROP_BAGS = new Set<string>([...stateKeys, ...tierKeys]);

/**
 * Props a state or tier bag accepts and then drops on the floor.
 *
 * Both bags go through one pipeline over `INTERACTIVE_SPECS`, and positioning is excluded from it
 * on purpose — see the comment on `POSITIONING_VAR_SUFFIXES` in `@we/design-utils` for why, which
 * is a cascade hazard rather than anything about layout: an unset `--we-ds-position` resolves to
 * `static`, and that can beat the `position: relative` a background-image overlay depends on. That
 * comment also concedes the weak half of its own argument, which is worth knowing before anybody
 * reopens this — "rare enough to exclude" is true of hovering and plainly false of breakpoints.
 *
 * So `mdUpProps: { left: '300px' }` typechecks (the bag is a `Partial<DesignSystemProps>`),
 * validates, and does nothing — and an unwritten variable renders as the base value, which looks
 * exactly like a breakpoint that has not been crossed yet.
 *
 * DERIVED rather than listed, from the same table the pipeline reads. These five are the
 * candidates, and each one is refused only while that table really has no declaration for it — so
 * if positioning ever joins the interactive surface, this rule retires itself instead of becoming
 * a lie. Their prop names and CSS property names are identical, which is what makes the lookup
 * honest; a prop like `mx` or `rotate` maps to a different property and would need its own answer.
 */
const DROPPED_IN_BAGS = new Set(
  ['position', 'top', 'right', 'bottom', 'left'].filter((prop) => !CSS_PROP_TO_VAR_SUFFIX.has(prop)),
);
/** A grid's tracks: its own props, which its breakpoints carry too. */
const GRID_TRACK_PROPS = new Set(['template', 'columns', 'minChildWidth', 'rows']);

/**
 * Why a key written in a state or breakpoint bag does nothing, or undefined where it is read.
 *
 * Each of these drew the base value and said nothing, which looks like a breakpoint nobody has
 * crossed yet. A component's own props are the easy mistake: `mdUpProps: { columns: 2 }` reads as
 * naturally as `mdUpProps: { gap: '500' }`, and only a grid carries it.
 */
function unreadInBag(key: string, bag: string, componentType: string, ctx: ValidationContext): string | undefined {
  const tier = (tierKeys as readonly string[]).includes(bag);
  if (DROPPED_IN_BAGS.has(key)) {
    return (
      `"${key}" does not vary by state or breakpoint — "${bag}" accepts it and nothing reads it. ` +
      `Move something at a breakpoint with "x", "y" or "rotate", which compose into a transform and do vary.`
    );
  }
  if (key === 'direction' && !tier) return `"direction" varies by breakpoint and not by state, so "${bag}" drops it.`;
  if (ctx.dsPropToLayer.has(key) || ctx.universalProps.has(key)) return undefined;
  if (GRID_TRACK_PROPS.has(key)) {
    if (componentType !== 'Grid')
      return `"${key}" belongs to Grid, so "${bag}" on "${componentType}" does nothing with it.`;
    return tier ? undefined : `A grid's "${key}" varies by breakpoint and not by state, so "${bag}" drops it.`;
  }
  const suggestion = suggest(key, [...ctx.dsPropToLayer.keys()]);
  return (
    `"${key}" is not a design-system prop, so "${bag}" does nothing with it` +
    (suggestion ? ` — did you mean "${suggestion}"?` : `. Choose a component's own prop with { $: … } instead.`)
  );
}

const CSS_KEYWORD_RE = /^(auto|inherit|initial|unset|revert)$/i;

function checkSpaceValue(propName: string, value: unknown, path: string, errors: ValidationError[]): void {
  const isPadding = PADDING_PROPS.has(propName);
  if (!isPadding && propName !== 'gap' && !MARGIN_AND_OFFSET_PROPS.has(propName)) return;
  // A spacing computed by an expression is one of its string literals — `open ? '400' : '050'`.
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$))) checkSpaceValue(propName, literal, path, errors);
    return;
  }
  if (typeof value !== 'string') return;
  const families = isPadding ? paddingFamiliesFor(propName) : propName === 'gap' ? SPACE_FAMILIES.gap : undefined;
  // A negative step is a margin's or an offset's: a pull. A padding or a gap has no negative.
  if (value.startsWith('-') && SPACE_SCALE.has(value.slice(1))) {
    if (MARGIN_AND_OFFSET_PROPS.has(propName)) return;
    errors.push({
      path,
      message: `"${value}" is a negative space step, which only a margin or an offset takes: a ${propName} cannot be negative.`,
      severity: 'error',
    });
    return;
  }
  if (
    SPACE_SCALE.has(value) ||
    families?.has(value) ||
    CSS_LENGTH_RE.test(value) ||
    CSS_COMPUTED_LENGTH_RE.test(value) ||
    CSS_KEYWORD_RE.test(value) ||
    // A shorthand of several lengths is raw CSS, and passes through the resolver untouched.
    /\s/.test(value.trim())
  ) {
    return;
  }
  const familyHint = families ? `, a theme family (${[...families].join(', ')})` : '';
  errors.push({
    path,
    message:
      `"${value}" is not a space token. Use a step of the scale (${[...SPACE_SCALE].join(', ')})${familyHint} ` +
      `or a CSS length. As written it resolves to var(--we-space-${value}), which nothing declares, so no space is applied.`,
    severity: 'error',
  });
}

/**
 * A radius that is neither a step of the scale, a theme family nor CSS.
 *
 * `r: 'card'` read like a name for a card's corners and is not one: cards are the `surface` family,
 * which every theme sets as `surfaceRadius`. It resolved to `var(--we-radius-card)`, a variable no
 * theme declares, so the corners were square under every theme and nothing said so. The names are
 * the scale and the families, both from the tokens package, so a family added there is accepted
 * here in the same commit.
 */
const RADIUS_PROPS: ReadonlySet<string> = new Set(radiusKeys);
const RADIUS_NAMES = new Set([...Object.keys(radius), ...Object.keys(semanticValues('radius'))]);

function checkRadiusValue(propName: string, value: unknown, path: string, errors: ValidationError[]): void {
  if (!RADIUS_PROPS.has(propName)) return;
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$))) checkRadiusValue(propName, literal, path, errors);
    return;
  }
  if (typeof value !== 'string') return;
  if (
    RADIUS_NAMES.has(value) ||
    CSS_LENGTH_RE.test(value) ||
    CSS_COMPUTED_LENGTH_RE.test(value) ||
    CSS_KEYWORD_RE.test(value) ||
    /\s/.test(value.trim())
  ) {
    return;
  }
  errors.push({
    path,
    message:
      `"${value}" is not a radius token. Use a step of the scale (${Object.keys(radius).join(', ')}), ` +
      `a theme family (${Object.keys(semanticValues('radius')).join(', ')}) or a CSS length — a card or any ` +
      `other sheet is "surface". As written it resolves to var(--we-radius-${value}), which no theme declares, ` +
      `so the corners are square.`,
    severity: 'error',
  });
}

/**
 * A border's width written as a bare number — `borderWidth: '2'`, `border: '2 solid accent'` — is a
 * step of the border-width scale or a mistake. A step is hundredths of a pixel (`'200'` is 2px), so
 * `'2'` was meant as 2px and would draw nothing: CSS takes no unitless width.
 */
function checkBorderWidthValue(propName: string, value: unknown, path: string, errors: ValidationError[]): void {
  if (propName !== 'borderWidth' && !BORDER_PROPS.has(propName)) return;
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$))) checkBorderWidthValue(propName, literal, path, errors);
    return;
  }
  if (typeof value !== 'string') return;
  const width = propName === 'borderWidth' ? value.trim() : value.trim().split(/\s+/)[0];
  if (!/^\d+(\.\d+)?$/.test(width) || width === '0' || width in borderWidths) return;
  errors.push({
    path,
    message:
      `"${width}" is not a border-width step. Use a step (${Object.keys(borderWidths).join(', ')}): ` +
      `hundredths of a pixel, so '200' is 2px and '100' the hairline; or a length with its unit.`,
    severity: 'error',
  });
}

/**
 * A word a keyword prop of the design system does not know: `verticalAlign: 'center'`,
 * `position: 'nope'`. The browser drops the declaration, so the element draws as if the prop were
 * not there, with no sign why. Words an expression can answer are checked the same way.
 */
function checkKeywordValue(
  propName: string,
  value: unknown,
  path: string,
  keywordProps: ReadonlySet<string> | undefined,
  errors: ValidationError[],
): void {
  if (!keywordProps?.has(propName)) return;
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$)))
      checkKeywordValue(propName, literal, path, keywordProps, errors);
    return;
  }
  // An empty string is no value: `cond ? 'semibold' : ''` sets the weight or leaves it alone.
  if (typeof value !== 'string' || value === '' || /^\s*var\(/.test(value) || CSS_KEYWORD_RE.test(value)) return;
  // A variable font takes any weight from 1 to 1000, not only the hundreds.
  if (propName === 'fontWeight' && /^\d{1,4}$/.test(value) && +value >= 1 && +value <= 1000) return;
  const words: readonly string[] = DS_PROP_VALUES[propName as keyof typeof DS_PROP_VALUES];
  if (words.includes(value)) return;
  const near = suggest(value, words);
  errors.push({
    path,
    message:
      `"${value}" is not a value of ${propName}. ${near ? `Did you mean '${near}'? ` : ''}` +
      `It takes ${words.map((w) => `'${w}'`).join(' | ')}.`,
    severity: 'error',
  });
}

// The ends, hidden and whole, are no step of the scale: a string of either is as good as the number.
const OPACITY_ENDS = new Set(['0', '1']);

/**
 * An opacity that is neither a step of the scale, a number from 0 to 1 nor a variable.
 *
 * `opacity: '0.5'` as a string, or `'50'` for half, reads as a fade and draws none: neither is a
 * step, so the element shows in full.
 */
function checkOpacityValue(propName: string, value: unknown, path: string, errors: ValidationError[]): void {
  if (propName !== 'opacity') return;
  if (isExpressionToken(value)) {
    for (const literal of new Set(literalAnswers(value.$))) checkOpacityValue(propName, literal, path, errors);
    return;
  }
  if (typeof value === 'number') {
    if (value < 0 || value > 1) errors.push({ path, message: `opacity ${value} is outside 0–1.`, severity: 'error' });
    return;
  }
  if (typeof value !== 'string' || value in opacityScale || OPACITY_ENDS.has(value.trim())) return;
  if (/^\s*var\(/.test(value) || CSS_KEYWORD_RE.test(value)) return;
  errors.push({
    path,
    message:
      `"${value}" is not an opacity step. Use a step of the scale (${Object.keys(opacityScale).join(', ')}): ` +
      `thousandths, so '500' is half.`,
    severity: 'error',
  });
}

/**
 * A string that was a reference in the old spelling — `'$post.title'`, `'$event.detail'`, `'$me.did'`.
 *
 * A plain string is text now, so this would render as the characters themselves — a title reading
 * `$post.title` — and nothing at runtime says so. The roots are the ones a reference could start
 * from; a literal that happens to begin with a dollar sign and a word is left alone.
 */
const LEGACY_REFERENCE =
  /^\$(event|arg|result|me|item|index|prev|surface|local|currentDataset|[a-zA-Z]+Store|modules)(\.[A-Za-z0-9_$]+)*$/;

function checkLegacyReference(value: unknown, path: string, errors: ValidationError[], dottedOnly = false): void {
  if (typeof value !== 'string' || !LEGACY_REFERENCE.test(value)) return;
  // In text, a bare `$arg` is as likely to be prose about the token as a reference to it.
  if (dottedOnly && !value.includes('.')) return;
  errors.push({
    path,
    message: `"${value}" is a reference in the old string spelling and would render as text. Write { "$": "${value.slice(1)}" }.`,
    severity: 'error',
  });
}

/**
 * Events that happen to an element rather than being done to it by a person.
 *
 * A template's write runs only when somebody asked, so an action wired to one of these is refused
 * when it fires on its own — an image loading, a section starting open, a component reporting its
 * size. Listed rather than inferred, and short on purpose: a prop missing from it is not warned about,
 * because a warning on a prop that IS a press would teach authors to ignore this one. `onBlur` is
 * absent because leaving a field somebody typed into counts as asking.
 */
const UNASKED_EVENTS = new Set([
  'onLoad',
  'onError',
  'onToggle',
  'onFocus',
  'onFocusIn',
  'onScroll',
  'onScrollEnd',
  'onResize',
  'onAnimationStart',
  'onAnimationEnd',
  'onAnimationIteration',
  'onTransitionRun',
  'onTransitionStart',
  'onTransitionEnd',
  'onMouseEnter',
  'onMouseLeave',
  'onMouseOver',
  'onMouseOut',
  'onMouseMove',
  'onPointerEnter',
  'onPointerLeave',
  'onPointerOver',
  'onPointerOut',
  'onPointerMove',
  'onLoadedData',
  'onLoadedMetadata',
  'onCanPlay',
  'onEnded',
  'onTimeUpdate',
  'onMeasure',
  'onArrange',
  'onReady',
  'onViewport',
  'onSeedSummary',
  'onPointerAt',
]);

/** Every `$invoke` path anywhere inside a handler value, lifecycle callbacks included. */
function actionPathsIn(value: unknown, into: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) actionPathsIn(item, into);
  } else if (value && typeof value === 'object') {
    const token = value as Record<string, unknown>;
    if (typeof token.$invoke === 'string') into.push(token.$invoke);
    for (const nested of Object.values(token)) actionPathsIn(nested, into);
  }
  return into;
}

/** Anything a person fills in. A sheet holding one is a form, not a question. */
const FORM_CONTROLS = new Set([
  'we-input',
  'we-textarea',
  'we-select',
  'we-checkbox',
  'we-switch',
  'we-radio',
  'we-slider',
  'we-number-input',
  'we-date-picker',
  'we-color-picker',
  'we-icon-picker',
  'we-location-picker',
  'we-file-upload',
  'input',
  'textarea',
  'select',
  'Select',
  'Combobox',
  'Search',
  'EditableImage',
  'BlockComposer',
  'CredentialField',
]);

/** Every node under `value`, wherever a node can sit — children, slots, `then`/`else`, any prop. */
function* nodesIn(value: unknown): Generator<{ type: string; props?: Record<string, unknown> }> {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodesIn(item);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const node = value as { type?: unknown; props?: Record<string, unknown> };
  if (typeof node.type === 'string') yield node as { type: string; props?: Record<string, unknown> };
  for (const nested of Object.values(value)) yield* nodesIn(nested);
}

/**
 * A template asking "are you sure?" in front of an action the host asks about anyway.
 *
 * The host raises its own confirmation in front of every destructive action a space template runs
 * — in its words, where the template cannot reword or omit it (see `DestructivePrompt.schema.ts`).
 * A template's own dialog in front of the same action is a second question about one click, which
 * is the kind of prompt people learn to click through. Call the action from the control itself.
 *
 * Recognised as a `we-modal` that holds such an action and nothing to fill in: a sheet with fields
 * in it is a form whose Delete button sits beside other work, and is left alone. A warning, since
 * the result is a worse experience rather than a broken one.
 */
function checkSelfConfirmed(schema: unknown, ctx: ValidationContext, errors: ValidationError[]): void {
  if (!ctx.hostConfirmed?.size) return;
  const seen = new Set<unknown>();
  for (const node of nodesIn(schema)) {
    if (node.type !== 'we-modal' || seen.has(node)) continue;
    seen.add(node);
    const inside = [...nodesIn((node as { children?: unknown }).children ?? [])];
    if (inside.some((child) => FORM_CONTROLS.has(child.type))) continue;
    const asked = new Set(
      actionPathsIn((node as { children?: unknown }).children).filter((a) => ctx.hostConfirmed!.has(a)),
    );
    for (const action of asked) {
      errors.push({
        path: 'we-modal',
        message:
          `"${action}" is confirmed in this dialog, and the host asks about it again before it runs — ` +
          `two questions about one click. Call it from the control itself and leave the question to the host.`,
        severity: 'warning',
      });
    }
  }
}

/**
 * A write wired to an event nobody causes — which the host refuses at runtime.
 *
 * A warning rather than an error: the runtime gate is the enforcement and holds whatever this says.
 * This is the same answer given earlier, to the person writing the template and to whoever is asked
 * to install it, instead of as a write that silently never happens.
 */
function checkUnaskedWrite(
  propName: string,
  value: unknown,
  path: string,
  ctx: ValidationContext,
  errors: ValidationError[],
): void {
  if (!ctx.gatedActions || !UNASKED_EVENTS.has(propName)) return;
  for (const action of actionPathsIn(value)) {
    if (!ctx.gatedActions.has(action)) continue;
    errors.push({
      path,
      message:
        `"${action}" is wired to ${propName}, which fires without anybody doing anything — and an action ` +
        `like this one runs only when somebody asked, so it will not run. Put it on a press or a key ` +
        `(onClick, onKeyDown), or on what the person does to finish (onChange, onSave).`,
      severity: 'warning',
    });
  }
}

/**
 * A plugin name a component resolves at runtime, checked against its catalogue.
 *
 * Without this a misspelt name renders nothing: the component looks the name up, finds no plugin and
 * logs to the console of whoever opens the page. The globe was the case that made it worth checking,
 * since a layer list is exactly what an LLM writes from the documentation, and a layer in the wrong
 * list (a skybox among the planet layers) is as quiet as one that does not exist.
 */
function checkPluginNames(
  props: Record<string, unknown>,
  path: string,
  componentType: string,
  ctx: ValidationContext,
  errors: ValidationError[],
): void {
  const placements = ctx.pluginPlacements?.get(componentType);
  if (!placements) return;
  for (const [prop, { key, categories, names, bare }] of placements) {
    const value = props[prop];
    if (value === undefined || value === null || isTokenObject(value)) continue;
    const listed = Array.isArray(value);
    const entries: unknown[] = listed ? value : [value];

    const check = (name: string, where: string) => {
      const found = names.get(name);
      if (found === undefined) {
        const accepted = [...names].filter(([, cs]) => cs.some((c) => categories.includes(c))).map(([id]) => id);
        const suggestion = suggest(name, accepted);
        errors.push({
          path: where,
          message:
            `Unknown ${categories.join(' or ')} plugin "${name}" in "${prop}" of "${componentType}".` +
            (suggestion ? ` Did you mean "${suggestion}"?` : ` Known: ${accepted.join(', ')}.`),
          severity: 'error',
        });
      } else if (!found.some((c) => categories.includes(c))) {
        errors.push({
          path: where,
          message: `"${name}" is a ${found.join(' or ')} plugin and does nothing in "${prop}" of "${componentType}", which takes ${categories.join(' or ')} plugins.`,
          severity: 'error',
        });
      }
    };

    entries.forEach((entry, index) => {
      const at = `${path}.props.${prop}${listed ? `.${index}` : ''}`;
      if (bare && typeof entry === 'string') return check(entry, at);
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || isTokenObject(entry)) return;
      const named = (entry as Record<string, unknown>)[key];
      // An expression is checked when it runs, not here: the validator cannot know what it will be.
      if (typeof named === 'string') return check(named, `${at}.${key}`);
      if (Array.isArray(named)) {
        named.forEach((name, i) => typeof name === 'string' && check(name, `${at}.${key}.${i}`));
      }
    });
  }
}

function checkProps(
  props: Record<string, unknown>,
  path: string,
  componentType: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  const knownProps = ctx.componentProps.get(componentType);
  const propTypes = ctx.componentPropTypes.get(componentType);

  checkComposerHandshake(props, path, componentType, errors);
  checkPluginNames(props, path, componentType, ctx, errors);

  for (const [propName, propValue] of Object.entries(props)) {
    // Skip internal schema props
    if (propName === '$localState') continue;

    const propPath = `${path}.props.${propName}`;
    // A prop the component declares as holding a node is a child, judged as a node in this node's
    // scope — the renderer draws it there — and never as a value.
    if (nodePropsOf(componentType).includes(propName)) {
      checkBranchSlot(propValue, propPath, ctx, state, errors);
      continue;
    }
    if (propName === 'href') {
      checkIdInPath(propValue, propPath, errors);
      checkRelativeTarget(propValue, propPath, state, errors);
    }

    /*
      Every token in the prop, however deep it sits in plain data.

      This was `checkTokenValue`, which walks into a list but stops at a plain object — so a token
      one level into an entry was never looked at: a globe layer's `enabled` (`{ factory, enabled:
      { $: … } }`), a menu item's `checked` or `hidden`. A misspelt local or module member there
      passed and showed up only as a control that did nothing. Subtrees are left to the walk that
      owns them; see `checkNestedTokens`.
    */
    checkNestedTokens(propValue, propPath, ctx, state, errors);
    checkValuePositionIf(propName, propValue, propPath, propTypes, errors);

    if (COLOUR_PROPS.has(propName) || BORDER_PROPS.has(propName)) {
      checkColourValue(propName, propValue, propPath, errors, ctx, state);
    }
    checkSpaceValue(propName, propValue, propPath, errors);
    checkRadiusValue(propName, propValue, propPath, errors);
    checkOpacityValue(propName, propValue, propPath, errors);
    checkBorderWidthValue(propName, propValue, propPath, errors);
    const keywordProps = ctx.componentKeywordProps?.get(componentType);
    checkKeywordValue(propName, propValue, propPath, keywordProps, errors);
    if (PROP_BAGS.has(propName) && propValue && typeof propValue === 'object' && !isTokenObject(propValue)) {
      for (const [bagProp, bagValue] of Object.entries(propValue)) {
        checkSpaceValue(bagProp, bagValue, `${propPath}.${bagProp}`, errors);
        checkRadiusValue(bagProp, bagValue, `${propPath}.${bagProp}`, errors);
        checkOpacityValue(bagProp, bagValue, `${propPath}.${bagProp}`, errors);
        checkBorderWidthValue(bagProp, bagValue, `${propPath}.${bagProp}`, errors);
        checkKeywordValue(bagProp, bagValue, `${propPath}.${bagProp}`, keywordProps, errors);
        const unread = unreadInBag(bagProp, propName, componentType, ctx);
        if (unread) errors.push({ path: `${propPath}.${bagProp}`, message: unread, severity: 'error' });
      }
    }

    // A handler is valid on anything — but one that writes on an event nobody causes is worth a word.
    // Asked before the universal props, which list the common events and would skip it.
    checkUnaskedWrite(propName, propValue, propPath, ctx, errors);

    // Universal props are always valid
    if (ctx.universalProps.has(propName)) continue;
    // Event handlers are always valid
    if (propName.startsWith('on') && propName.length > 2 && propName[2] === propName[2].toUpperCase()) continue;
    /*
      A data attribute is always valid, on anything.

      They are how a consumer marks something for a primitive to find — `data-we-handle` says which
      part of a sortable row is the grab area, `data-we-more` says a scroller has unloaded content
      beyond an end — and the design system documents several. Nothing declares them as props,
      because they are not props: they are attributes the renderer spreads through, and the element
      that reads one is looking at the DOM rather than at a prop bag.

      Refusing them pushed authors onto a bare `div` to carry a marker, which is why the existing
      conventions are all documented against native elements. That is a workaround for this check
      rather than a design.
    */
    if (propName.startsWith('data-')) continue;
    /*
      So is an ARIA attribute, and `role` with them: the renderer sets `aria-*` as an attribute for the
      reason it sets `data-*` as one (`SchemaRenderer.tsx`), and a row a person can press needs to say
      it is a button and which entry is current. Refused, an author had to reach for a `we-button`
      to say so, whatever the row was meant to look like.
    */
    if (propName.startsWith('aria-') || propName === 'role') continue;
    /*
      `slot` is the node's, on every element: which of its parent's slots it fills, written beside
      `props` (`{ type, slot, props }`), where the renderer reads it and puts it on whatever element
      the node is drawn as. Told so here rather than offered the nearest prop name, which was some
      unrelated prop of the element (`fit` on a shape, `color` on an icon).
    */
    if (propName === 'slot' && !knownProps?.has('slot')) {
      errors.push({
        path: propPath,
        message: `"slot" is the node's, not a prop: write it beside "props", as { "type": "${componentType}", "slot": ${JSON.stringify(typeof propValue === 'string' ? propValue : '…')}, "props": { … } }`,
        severity: 'warning',
      });
      continue;
    }

    // Check if prop is known
    if (knownProps && !knownProps.has(propName)) {
      // Check if it's a DS prop from a layer this component doesn't support
      const layer = ctx.dsPropToLayer.get(propName);
      if (layer) {
        errors.push({
          path: propPath,
          message: `Unknown prop "${propName}" on "${componentType}" — "${propName}" requires the ${layer} layer`,
          severity: 'warning',
        });
      } else {
        /*
          The same nearest-name hint unknown components and models already get.

          Worth having generally, and worth having *now*: `mdProps` is the obvious way to spell the
          new breakpoint bags and the wrong one — `md` is already a size value on some fifteen
          primitives, so `mdUpProps` is what they are called. A warning that only says the prop is
          unknown leaves the author to find that out from the docs.
        */
        const suggestion =
          propName === 'appearance' ? 'variant' : suggest(propName, [...knownProps, ...ctx.universalProps]);
        errors.push({
          path: propPath,
          message: `Unknown prop "${propName}" on "${componentType}"${suggestion ? ` — did you mean "${suggestion}"?` : ''}`,
          severity: 'warning',
        });
      }
      continue;
    }

    const propDeprecation = ctx.deprecatedProps?.get(componentType)?.get(propName);
    if (propDeprecation !== undefined)
      errors.push({
        path: propPath,
        message: `"${propName}" on "${componentType}" is deprecated${propDeprecation ? `: ${propDeprecation.replace(/\.$/, '')}` : ''}. It goes at the next major of the core catalog.`,
        severity: 'warning',
      });
    checkLegacyReference(propValue, propPath, errors);

    // Check prop type category (only for static values, not token objects)
    if (propTypes && !isTokenObject(propValue) && typeof propValue !== 'object') {
      const expectedCategory = propTypes.get(propName);
      if (expectedCategory && expectedCategory !== 'unknown') {
        const actualType = typeof propValue;
        if (actualType === 'string' || actualType === 'boolean' || actualType === 'number') {
          if (!expectedCategory.split('|').includes(actualType)) {
            errors.push({
              path: propPath,
              message: `Prop "${propName}" on "${componentType}" expects ${expectedCategory}, got ${actualType}`,
              severity: 'warning',
            });
            continue;
          }
        }
      }
    }

    // `tone` is a DS prop every element takes, so no component's own enum lists it.
    if (propName === 'tone' && typeof propValue === 'string' && !(TONES as readonly string[]).includes(propValue)) {
      const suggestion =
        propValue === 'primary' ? 'accent' : propValue === 'error' ? 'danger' : suggest(propValue, [...TONES]);
      errors.push({
        path: propPath,
        message: `Unknown tone "${propValue}" on "${componentType}"${suggestion ? ` — did you mean "${suggestion}"?` : ''}. Tones: ${TONES.join(', ')}`,
        severity: 'warning',
      });
      continue;
    }

    /*
      `dividers` takes a line style or a divider variant a theme names (`'strong'`, drawn with
      `components.divider.variants.strong`). A name no theme in reach declares draws the plain rule.
    */
    if (
      propName === 'dividers' &&
      typeof propValue === 'string' &&
      propValue !== '' &&
      !propValue.includes('{') &&
      !(DIVIDER_STYLES as readonly string[]).includes(propValue)
    ) {
      const variant = themeVariantOf('we-divider', propValue, ctx, state);
      if (variant && !variant.known)
        errors.push({
          path: propPath,
          message: `"dividers: '${propValue}'" is neither a line style (${DIVIDER_STYLES.join(', ')}) nor a divider variant a theme in reach names. A theme adds it as ${variant.where}; under one that does not, the rule is the plain divider.`,
          severity: 'warning',
        });
      continue;
    }

    // Check allowed values for string enums
    if (typeof propValue === 'string') {
      const allowedMap = ctx.componentPropAllowedValues.get(componentType);
      const allowed = allowedMap?.get(propName);
      const themeVariant = propName === 'variant' ? themeVariantOf(componentType, propValue, ctx, state) : undefined;
      if (allowed && !allowed.includes(propValue) && themeVariant?.known !== true) {
        // {css-length} is a placeholder meaning "any valid CSS length"
        const acceptsCssLength =
          allowed.includes('{css-length}') && (CSS_LENGTH_RE.test(propValue) || CSS_COMPUTED_LENGTH_RE.test(propValue));
        // {size-step} is any step of the size scale, which the component reads as var(--we-size-<step>)
        const acceptsSizeStep = allowed.includes('{size-step}') && isSizeStep(propValue);
        if (!acceptsCssLength && !acceptsSizeStep) {
          errors.push({
            path: propPath,
            message: `Invalid value "${propValue}" for prop "${propName}" on "${componentType}". Allowed: ${allowed.map((v) => `'${v}'`).join(' | ')}${retiredVariantHint(propName, propValue)}${themeVariant?.hint ?? ''}`,
            severity: 'warning',
          });
        }
      }

      // A component with no variants of its own (`we-link`) takes only those a theme names.
      if (
        !allowed &&
        knownProps?.has(propName) &&
        themeVariant &&
        !themeVariant.known &&
        propValue !== '' &&
        !propValue.includes('{')
      )
        errors.push({
          path: propPath,
          message: `"${componentType}" has no variants of its own, so "${propValue}" draws only under a theme that names it, as ${themeVariant.where}; under any other it draws the plain ${componentType.slice('we-'.length)}.`,
          severity: 'warning',
        });

      // Catch bare numbers on props that explicitly accept CSS lengths (e.g. "16" should be "16px")
      // Only flag props whose allowed values include {css-length} — all others may use bare numbers as content
      const sizeStep = allowed?.includes('{size-step}') && isSizeStep(propValue);
      if (/^\d+(\.\d+)?$/.test(propValue) && allowed?.includes('{css-length}') && !sizeStep) {
        errors.push({
          path: propPath,
          message: `Prop "${propName}" has bare number "${propValue}" — add a CSS unit (e.g. "${propValue}px") or use one of the component's declared token values.`,
          severity: 'warning',
        });
      }
    }
  }
}

/**
 * `{ $if: … }` in a **value** position, which resolves to a function and paints nothing.
 *
 * ## Why this is worth a rule of its own
 *
 * `$if` is two things with the same spelling. As a *node* (`{ type: '$if', props: { … } }`) it is
 * the conditional that renders one branch or the other; as a *token* it is the handler conditional,
 * legal inside `onClick` and the `$invoke` lifecycle arrays. What it is not is a value — and the
 * dispatcher does not know that: it routes every `{ $if: … }` to `resolveIfHandler`, which
 * unconditionally returns a handler. So
 *
 * ```json
 * { "bg": { "$if": { "condition": …, "then": "accent-50", "else": "neutral-0" } } }
 * ```
 *
 * hands a *function* to the colour resolver. Nothing is painted, nothing warns, nothing throws —
 * and the validator was green, because `zIfToken` sits in the general prop union and this file
 * modelled `$if` as yielding a colour. The generated reference taught it in three places, which is
 * the only reason it kept being written.
 *
 * The sanctioned form is a ternary in an expression, which is what the language has one for.
 *
 * Handler props are exempt — which is a question about the prop's **declared type**, not its name.
 * `onClick` is the obvious shape and `we-modal`'s `close: () => void` is the one that is not: it
 * takes a handler and is called like one, and every `discardGuard` in the app passes a `$if` to it
 * legitimately. So the test is "does this prop hold a function", answered from the registry, and
 * falling back to the name only where the component is unknown to it.
 *
 * Available exactly here and nowhere deeper: by the time a token is walked recursively, which prop
 * it hangs off has been lost.
 */
function checkValuePositionIf(
  propName: string,
  value: unknown,
  path: string,
  propTypes: Map<string, string> | undefined,
  errors: ValidationError[],
): void {
  /*
    Two spellings of "this prop is an event handler", and the second is easy to forget.

    `onClick` is the delegated DOM event. `on:submit` is Solid's direct-listener syntax, which is
    how a schema reaches a **custom event a Lit primitive declares** — `we-textarea`'s `submit`,
    `we-menu-item`'s `select` — and which the design system's own guidance tells authors to prefer
    there, because delegation is unreliable across a shadow boundary and the browser's top layer.

    Only the first was exempt, so a `$if` guarding a custom-event handler was refused with advice to
    use a ternary, which cannot hold a handler and would not have worked. `$invoke` in the same
    position was always accepted, so the rule was not even self-consistent — it was rejecting the
    conditional form of something it already allowed.
  */
  if (/^on[A-Z]/.test(propName) || propName.startsWith('on:')) return;
  const declared = propTypes?.get(propName);
  if (declared === 'function') return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  if (!('$if' in (value as Record<string, unknown>))) return;
  errors.push({
    path,
    message:
      `"$if" is a handler and a node type, not a value — in a prop it resolves to a function and the ` +
      `prop is never set. Use a ternary instead: { "$": "condition ? a : b" }.`,
    severity: 'error',
  });
}

function checkTokenValue(
  value: unknown,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (typeof value !== 'object' || value === null) return;

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      checkTokenValue(value[i], `${path}[${i}]`, ctx, state, errors);
    }
    return;
  }

  const obj = value as Record<string, unknown>;

  // An expression carries everything it references in its source; nothing else to walk.
  if (isExpressionToken(obj)) {
    checkExpressionToken(obj.$, path, ctx, state, errors);
    return;
  }

  /*
    The token's old spelling. It is no longer a handler, so the prop holds a plain object and the
    button does nothing — refused here rather than left to fail quietly.
  */
  if (RETIRED_INVOKE in obj) {
    errors.push({
      path: `${path}.${RETIRED_INVOKE}`,
      message: `${RETIRED_INVOKE} is now $invoke: rename the key and leave the rest as it is. \`pnpm codemod:invoke\` rewrites a whole branch`,
      severity: 'error',
    });
  }

  // $invoke token
  if ('$invoke' in obj && typeof obj.$invoke === 'string') {
    checkInvokeRef(obj.$invoke, `${path}.$invoke`, ctx, errors);
    if (Array.isArray(obj.args)) checkInvokeArgs(obj.args, `${path}.args`, errors);
    if (obj.$invoke.startsWith('ops.')) checkOperationArgs(obj.$invoke, obj.args, path, ctx, errors);
    if (obj.$invoke === 'navigation.navigate' && Array.isArray(obj.args)) {
      checkIdInPath(obj.args[0], `${path}.args[0]`, errors);
      checkRelativeTarget(obj.args[0], `${path}.args[0]`, state, errors);
    }
    /*
      A call with nothing, to a method that needs something. The method is passed only the `args`
      written — never what the element emitted — so this is wrong on any event: a click no longer
      arrives as the id, and nothing else does either.
    */
    if (!(Array.isArray(obj.args) && obj.args.length) && ctx.argsNeeded?.has(obj.$invoke)) {
      errors.push({
        path: `${path}.$invoke`,
        message:
          `${obj.$invoke} takes arguments, and an $invoke with no "args" calls it with none. Write what it ` +
          'needs — what the element emitted is { "$": "event" }, or a field of it such as { "$": "event.detail" }',
        severity: 'warning',
      });
    }
  }

  // $query token — the entity is checked against the manifest's known models.
  if ('$query' in obj && typeof obj.$query === 'object' && obj.$query !== null) {
    const query = obj.$query as Record<string, unknown>;
    if (entityIsCheckable(query)) checkEntityRefs(query.entity, `${path}.$query.entity`, ctx, errors);
    checkQueryInternals(query, `${path}.$query`, ctx, state, errors);
  }

  // $setLocal token
  if ('$setLocal' in obj && typeof obj.$setLocal === 'string') {
    checkLocalRef(obj.$setLocal, `${path}.$setLocal`, 'setLocal', state, errors);
    checkLocalWrite(obj.$setLocal, `${path}.$setLocal`, 'setLocal', state, errors);
  }

  /*
    $toggleLocal and $callLocal were never checked at all, so a typo in either produced exactly the
    failure this validator exists to catch: the button renders, takes the click, warns to a console
    nobody has open, and does nothing.
  */
  if ('$toggleLocal' in obj && typeof obj.$toggleLocal === 'string') {
    checkLocalRef(obj.$toggleLocal, `${path}.$toggleLocal`, 'toggleLocal', state, errors);
    checkLocalWrite(obj.$toggleLocal, `${path}.$toggleLocal`, 'toggleLocal', state, errors);
  }

  if ('$toggleLocalIn' in obj && typeof obj.$toggleLocalIn === 'string') {
    checkLocalRef(obj.$toggleLocalIn, `${path}.$toggleLocalIn`, 'toggleLocalIn', state, errors);
    checkLocalWrite(obj.$toggleLocalIn, `${path}.$toggleLocalIn`, 'toggleLocalIn', state, errors);
    checkToggleLocalInField(obj, path, state, errors);
  }

  if ('$callLocal' in obj && typeof obj.$callLocal === 'string') {
    checkLocalRef(obj.$callLocal, `${path}.$callLocal`, 'callLocal', state, errors);
  }

  // $touch token
  if ('$touch' in obj && typeof obj.$touch === 'string') {
    if (obj.$touch !== '$all') {
      checkLocalRef(obj.$touch, `${path}.$touch`, 'touch', state, errors);
    }
  }

  // $resetLocal resets the whole scope ("$scope") or the one field it names, held to the fields in scope.
  if ('$resetLocal' in obj && typeof obj.$resetLocal === 'string') {
    checkLocalRef(obj.$resetLocal, `${path}.$resetLocal`, 'resetLocal', state, errors);
  }

  // Recurse into nested token objects ($if, $concat, $map, $eq, $ne, etc.)
  // The handler conditional: an expression, and a handler or a list of them on each side.
  if ('$if' in obj && typeof obj.$if === 'object' && obj.$if !== null) {
    const ifObj = obj.$if as Record<string, unknown>;
    checkTokenValue(ifObj.condition, `${path}.$if.condition`, ctx, state, errors);
    checkTokenValue(ifObj.then, `${path}.$if.then`, ctx, state, errors);
    checkTokenValue(ifObj.else, `${path}.$if.else`, ctx, state, errors);
  }
}

/**
 * `$queries` — hoisted subscriptions declared on a node — get the same treatment as an inline
 * `$query`.
 *
 * They had none at all: not the entity, not a `$store` in a `where`. The shape is identical to the
 * prop-level token minus its wrapper, so the same two checks apply.
 */
function checkHoistedQueries(
  n: Record<string, unknown>,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  const queries = n.$queries as Record<string, unknown> | undefined;
  if (!queries || typeof queries !== 'object') return;

  for (const [name, query] of Object.entries(queries)) {
    if (!query || typeof query !== 'object') continue;
    const q = query as Record<string, unknown>;
    const qPath = `${path}.$queries.${name}`;
    if (entityIsCheckable(q)) checkEntityRefs(q.entity, `${qPath}.entity`, ctx, errors);
    checkQueryInternals(q, qPath, ctx, state, errors);
  }
}

/**
 * Walk anything nested inside a `$query`, checking every token found on the way down.
 *
 * Only `entity` used to be checked, so a `$store` inside a `where` clause was never looked at — which
 * is how `spaceStore.signalTypesBySlug.like.id` survived the store refactor that deleted it, leaving
 * a like-count projection filtering on `undefined` with every check passing.
 *
 * A query's tokens hide behind *plain* objects (`where: { field: { $store } }`,
 * `include: { $alias: { where: { … } } }`), and `checkTokenValue` only recurses through operator
 * shapes it recognises. So this descends the plain structure and hands each token over as it finds
 * one, stopping at tokens rather than recursing into them — they walk their own internals, and
 * walking them twice would report everything twice.
 *
 * Deliberately **not** checked here: relation names in `include`/`scope.via`, and entity names beyond
 * the existing `entity` check. Those resolve against the *dataset's* manifest at runtime, which
 * includes foreign schemas synced in from other apps (Flux's `Channel`, `Conversation`) that this
 * validator has no picture of. Reporting them would be a stream of false positives on templates that
 * work.
 */
function checkQueryInternals(
  query: Record<string, unknown>,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  /*
    A key or an operator the query language does not have, found by the walk a query is refused by when
    it is asked, so the author hears now what the screen would have said. Here and not in the
    structural check, which a stored template is refused whole by: one query that cannot be asked
    costs the list it fills, not the template around it.
  */
  const { when: _when, dataset: _dataset, ...asked } = query;
  for (const problem of queryProblems(asked, { templated: true })) {
    errors.push({ path: [path, ...problem.path].join('.'), message: problem.message, severity: 'error' });
  }
  for (const [key, value] of Object.entries(query)) {
    // `entity` is a bare model name, already checked by the caller.
    if (key === 'entity') continue;
    // `include` keys are aliases (`$likeCount`), not tokens — descend per entry so a `$`-prefixed
    // alias is never mistaken for an operator.
    if (key === 'include' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [alias, spec] of Object.entries(value as Record<string, unknown>)) {
        checkNestedTokens(spec, `${path}.include.${alias}`, ctx, state, errors);
      }
      continue;
    }
    checkNestedTokens(value, `${path}.${key}`, ctx, state, errors);
  }
}

/**
 * Whether a value is a schema node rather than data: a `type` beside the things only a node carries.
 * A menu entry (`{ type: 'toggle', checked }`) has a `type` too, and is data.
 */
function isSchemaNodeShape(value: Record<string, unknown>): boolean {
  if (typeof value.type !== 'string') return false;
  return ['props', 'children', 'slots', 'routes', '$localState', '$queries'].some((key) => key in value);
}

/**
 * Descend plain structure; hand any token to {@link checkTokenValue} and let it own its internals.
 *
 * Stops at a schema node held as data — a branch, a panel's content, a component's empty state. Those
 * are rendered by whatever holds them, which may bind names the scope outside has never heard of (a
 * row, a card); judged from here, every such name would read as unknown.
 */
function checkNestedTokens(
  value: unknown,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      checkNestedTokens(value[i], `${path}[${i}]`, ctx, state, errors);
    }
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  if (isSchemaNodeShape(value as Record<string, unknown>)) return;

  if (isTokenObject(value)) {
    checkTokenValue(value, path, ctx, state, errors);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    checkNestedTokens(child, `${path}.${key}`, ctx, state, errors);
  }
}

/**
 * An expression about the event, nested where it is evaluated before the event exists.
 *
 * `args` resolve at render time. At the top level an expression naming `event`/`arg` is deferred to
 * the callback — that is how `args: [{ $: 'event.detail' }]` works. Inside another token it is
 * evaluated at once, against no event, and becomes a constant: `{ $setLocal: 'x', value: { $: '…' } }`
 * is fine (a handler), but an object argument holding one is not. Nothing errors at runtime — the
 * store is handed a plausible argument — so this is only findable by noticing a control that does
 * not work.
 */
function checkInvokeArgs(args: unknown[], path: string, errors: ValidationError[]): void {
  const walk = (value: unknown, at: string, insideOperator: boolean): void => {
    if (isExpressionToken(value)) {
      if (!insideOperator) return;
      try {
        if (!isCallTime(parseExpression(value.$))) return;
      } catch {
        return;
      }
      errors.push({
        path: at,
        message:
          `An expression reading the event is nested inside another token, where it is evaluated before the ` +
          `event exists and becomes a constant. Put the whole computation in one expression at the top level of args.`,
        severity: 'error',
      });
      return;
    }
    if (typeof value === 'string') {
      checkLegacyReference(value, at, errors);
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, `${at}[${i}]`, insideOperator));
      return;
    }
    if (value && typeof value === 'object') {
      const isOperator = Object.keys(value).some((k) => k.startsWith('$'));
      for (const [k, v] of Object.entries(value)) walk(v, `${at}.${k}`, insideOperator || isOperator);
    }
  };

  args.forEach((arg, i) => walk(arg, `${path}[${i}]`, false));
}

/**
 * A relative path that goes nowhere useful, by the rule in `resolvePath`.
 *
 * - `.` (or `./`, or nothing) inside a route is that route: a button that goes to the page it is
 *   on, which does nothing. Five templates wrote it meaning "home", so their back buttons were dead.
 * - More `..` than the route is deep climbs above the template's root, where it stops, so the link
 *   lands on the root while reading as somewhere else.
 *
 * Both say to write `~/`, which is the template's root from anywhere. Only a path written as text
 * is judged; one computed at runtime cannot be. A fragment is skipped for `..`: alone, it does not
 * know how deep it will be placed.
 */
function checkRelativeTarget(value: unknown, path: string, state: WalkState, errors: ValidationError[]): void {
  if (typeof value !== 'string' || !isRelativePath(value)) return;
  const [written] = value.trim().split(/[?#]/);
  if (written.startsWith('~')) return;
  if (state.routeDepth !== undefined && ['', '.', './'].includes(written)) {
    errors.push({
      path,
      message:
        `"${value}" inside a route is that route, so this goes to the page it is on and does nothing. ` +
        "Write '~/' for the template's home, or '..' for the page above this one",
      severity: 'warning',
    });
    return;
  }
  const climbs = written.split('/').filter((part) => part === '..').length;
  if (!state.isFragment && climbs > (state.routeDepth ?? 0)) {
    errors.push({
      path,
      message:
        `"${value}" climbs above the template's root, where a relative path stops, so it lands on the root. ` +
        "Write '~/' and the path from the template's root instead",
      severity: 'warning',
    });
  }
}

/**
 * A record id put into the path of an address, where it does not survive.
 *
 * A record id is a URI — `ad4m://obj/x` — so as a path segment it is several: the browser folds its
 * `//` and splits the rest, the route expecting one segment never matches, and the page opens on its
 * fallback with nothing said anywhere. Five templates shipped exactly this, and so did the record
 * page twice before it. An id goes in the query instead, written by `navigate`:
 * `navigate('./board', { query: { id: board.id } })`, read back as `navigation.params.id`.
 *
 * What counts: a path built by a backtick string or `+`, with a read ending in `id` or `Id`
 * (`post.id`, `local.cardId`) before any `?`. A value after the `?` is a query value already, and a
 * path built from anything else (a section's segment, a space's uuid) is left alone.
 */
function checkIdInPath(value: unknown, path: string, errors: ValidationError[]): void {
  if (!isExpressionToken(value)) return;
  let expr: Expr;
  try {
    expr = parseExpression(value.$);
  } catch {
    return;
  }
  const parts = pathParts(expr);
  if (!parts) return;
  for (const part of parts) {
    if (typeof part === 'string') {
      if (part.includes('?')) return;
      continue;
    }
    if (readsId(part)) {
      errors.push({
        path,
        message:
          'A record id is put into the path of this address. An id is a URI, so the browser splits it across ' +
          "segments and the route never matches. Pass it as a query value instead — navigate('./board', " +
          '{ query: { id: board.id } }) — and read it back as navigation.params.id',
        severity: 'warning',
      });
      return;
    }
  }
}

/** An address built by a backtick string or by `+`, as its pieces in order; undefined for anything else. */
function pathParts(expr: Expr): (string | Expr)[] | undefined {
  if (expr.kind === 'template') return expr.parts;
  if (expr.kind === 'binary' && expr.op === '+') {
    const side = (e: Expr): (string | Expr)[] =>
      e.kind === 'literal' && typeof e.value === 'string' ? [e.value] : (pathParts(e) ?? [e]);
    return [...side(expr.left), ...side(expr.right)];
  }
  return undefined;
}

/** Whether a piece of an address reads an id: `post.id`, `result.id`, `local.cardId`. */
function readsId(expr: Expr): boolean {
  const name = expr.kind === 'member' ? expr.property : expr.kind === 'ident' ? expr.name : '';
  return name === 'id' || name.endsWith('Id');
}

function checkInvokeRef(ref: string, path: string, ctx: ValidationContext, errors: ValidationError[]): void {
  const dotIdx = ref.indexOf('.');
  if (dotIdx === -1) return; // malformed, structural validation handles this

  // WE's own app contracts are one segment deeper: `weApp.<area>.<member>`.
  const deeper = ref.indexOf('.', dotIdx + 1);
  const nested = deeper !== -1 && ctx.storeNames.has(ref.slice(0, deeper));
  const storeName = nested ? ref.slice(0, deeper) : ref.slice(0, dotIdx);
  const methodName = nested ? ref.slice(deeper + 1) : ref.slice(dotIdx + 1);

  if (!ctx.storeNames.has(storeName)) {
    const known = [...ctx.storeNames].join(', ');
    errors.push({
      path,
      message: `Unknown store "${storeName}" in $invoke "${ref}". Known stores: ${known}`,
      severity: 'error',
    });
    return;
  }

  // A declared operation: `ops.<namespace>.<name>`, one segment deeper than a store action.
  if (storeName === 'ops') {
    if (!ctx.operations) return;
    if (ctx.operations.has(methodName)) return;
    const hint = suggest(methodName, ctx.operations.keys());
    errors.push({
      path,
      message:
        `Unknown operation "${methodName}" in $invoke "${ref}"${hint ? ` — did you mean "ops.${hint}"?` : ''}. ` +
        `An operation is invoked as ops.<namespace>.<name>; this deployment registers: ${[...ctx.operations.keys()].join(', ') || 'none'}`,
      severity: 'error',
    });
    return;
  }

  // A module's action is one segment deeper: `modules.<id>.<member>`.
  if (storeName === 'modules' && ctx.modules) {
    const at = methodName.indexOf('.');
    const id = at === -1 ? methodName : methodName.slice(0, at);
    const member = at === -1 ? undefined : methodName.slice(at + 1);
    const known = ctx.modules.members.get(id);
    if (known === undefined) {
      errors.push({
        path,
        message: `Unknown module "${id}" in $invoke "${ref}". This deployment ships: ${[...ctx.modules.members.keys()].join(', ')}`,
        severity: 'error',
      });
    } else if (known !== null && (!member || !known.has(member))) {
      const hint = member ? suggest(member, known) : undefined;
      errors.push({
        path,
        message: `Unknown action "${member ?? ''}" on modules.${id}${hint ? ` — did you mean "${hint}"?` : ''}. A module's store is private unless it marks a member public`,
        severity: 'error',
      });
    }
    return;
  }

  const moved = ctx.movedMembers.get(ref);
  if (moved) {
    errors.push({ path, message: `$invoke "${ref}": ${movedMessage(ref, moved)}`, severity: 'error' });
    return;
  }

  const members = ctx.storeMembers.get(storeName);
  if (members && !members.has(methodName)) {
    // Filter to actions only (not state)
    const known = [...members].join(', ');
    errors.push({
      path,
      message: `Unknown method "${methodName}" on store "${storeName}". Known members: ${known}`,
      // A namespace one segment deeper (`weApp.session`) is generated from what the host offers, so
      // a member it does not list is not there; a plain store's list may lag behind it.
      severity: nested ? 'error' : 'warning',
    });
  }
}

/**
 * An operation's params, checked where they are written out: one argument, the params object, with
 * every required param present and nothing the operation does not declare. Where the argument is an
 * expression the values are not known until it runs, and the runner refuses bad ones then.
 */
function checkOperationArgs(
  ref: string,
  args: unknown,
  path: string,
  ctx: ValidationContext,
  errors: ValidationError[],
): void {
  const entry = ctx.operations?.get(ref.slice('ops.'.length));
  if (!entry) return;
  if (!Array.isArray(args) || args.length === 0) return; // `argsNeeded` speaks for a call with none.
  if (args.length > 2) {
    errors.push({
      path: `${path}.args`,
      message: `${ref} takes one argument, its params as an object, and optionally { dataset } after it`,
      severity: 'error',
    });
  }
  const params: unknown = args[0];
  if (!params || typeof params !== 'object' || Array.isArray(params) || isExpressionToken(params)) return;
  const given = params as Record<string, unknown>;
  const declared = Object.keys(entry.params);
  for (const [name, value] of Object.entries(given)) {
    const param = entry.params[name];
    if (param) {
      const kind = literalKind(value);
      if (kind && param.type !== 'json' && kind !== param.type)
        errors.push({
          path: `${path}.args[0].${name}`,
          message: `${ref}'s param "${name}" is a ${param.type}, and this call gives a ${kind}`,
          severity: 'error',
        });
      continue;
    }
    const hint = suggest(name, declared);
    errors.push({
      path: `${path}.args[0].${name}`,
      message: `${ref} has no param "${name}"${hint ? ` — did you mean "${hint}"` : ''}; its params are ${declared.join(', ') || 'none'}`,
      severity: 'error',
    });
  }
  for (const [name, param] of Object.entries(entry.params)) {
    if (param.required && (!(name in given) || given[name] === null))
      errors.push({
        path: `${path}.args[0]`,
        message: `${ref} needs the param "${name}" (${param.type}), and this call does not give it`,
        severity: 'error',
      });
  }
}

/** What a literal arg is, in the operation format's param types; undefined for an expression or a null. */
function literalKind(value: unknown): string | undefined {
  if (value === null || value === undefined || isExpressionToken(value)) return undefined;
  if (Array.isArray(value)) return 'list';
  if (typeof value === 'object') return 'object';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return typeof value;
  return undefined;
}

/**
 * Whether a query's entity name can be judged here at all.
 *
 * `dataset` names where the data lives, and naming one is the author saying the entity belongs to a
 * schema this validator has no manifest for: a foreign app's models synced into the space (Flux's
 * `Channel`, `Conversation`) or a manifest installed at runtime (the query test page's `TestItem`).
 * Both are real entities that resolve fine against the *dataset's* manifest; only `@we/entities`
 * is knowable statically.
 *
 * So the rule is the one the schema docs already state — external data carries `dataset` — and
 * checking the name anyway turned every such query into a false error the moment operator props
 * started being walked. A query with no `dataset` targets the current space's WE models, which is
 * exactly the case worth checking.
 */
function entityIsCheckable(query: Record<string, unknown>): boolean {
  return query.dataset === undefined;
}

/**
 * Check the names a query's `entity` spells out: one name, or each name of a literal list — a query
 * over several entities is only as valid as each one it asks. An expression is not checkable here,
 * which is the cost the docs name for writing one.
 */
function checkEntityRefs(entity: unknown, path: string, ctx: ValidationContext, errors: ValidationError[]): void {
  if (typeof entity === 'string') return checkEntityRef(entity, path, ctx, errors);
  if (!Array.isArray(entity)) return;
  entity.forEach((name, index) => {
    if (typeof name === 'string') checkEntityRef(name, `${path}[${index}]`, ctx, errors);
  });
}

function checkEntityRef(name: string, path: string, ctx: ValidationContext, errors: ValidationError[]): void {
  if (!ctx.entityNames.has(name)) {
    const suggestion = suggest(name, ctx.entityNames);
    const didYouMean = suggestion ? ` Did you mean "${suggestion}"?` : '';
    errors.push({
      path,
      message: `Unknown model "${name}" in $query.${didYouMean}`,
      severity: 'error',
    });
  }
}

/**
 * A write to a name a `$queries` entry owns.
 *
 * `$queries` and `$localState` share one `$local` namespace so a reader need not care which
 * declared a name — but query results are read-only. `$setLocal` against one warns and no-ops, so
 * the control renders, accepts the click, and does nothing at all.
 */
/**
 * `$toggleLocalIn` writes a set, so the field it names has to be one, and it has to be given
 * something to put in it.
 *
 * Both mistakes are otherwise silent: a missing `value` toggles `undefined` in and out of the array
 * forever, and a field declared `boolean` is quietly replaced by an array the first time it is
 * clicked, so every read of it downstream starts answering a different question.
 */
function checkToggleLocalInField(
  obj: Record<string, unknown>,
  path: string,
  state: WalkState,
  errors: ValidationError[],
): void {
  if (!('value' in obj) || obj.value === undefined) {
    errors.push({
      path: `${path}.$toggleLocalIn`,
      message: '$toggleLocalIn needs a "value" — the entry to add or remove, e.g. { value: "$group.id" }',
      severity: 'error',
    });
  }

  const field = String(obj.$toggleLocalIn).split('.')[0];
  const declared = state.localTypes.get(field);
  if (declared !== undefined && declared !== 'array') {
    errors.push({
      path: `${path}.$toggleLocalIn`,
      message:
        `$toggleLocalIn writes a set to "${field}", which is declared as "${declared}". ` +
        `Declare it as { type: 'array', initial: [] }.`,
      severity: 'error',
    });
  }
}

function checkLocalWrite(
  fieldName: string,
  path: string,
  tokenType: string,
  state: WalkState,
  errors: ValidationError[],
): void {
  const rootField = fieldName.split('.')[0];
  if (!state.queryScope.has(rootField)) return;
  errors.push({
    path,
    message:
      `$${tokenType} writes to "${rootField}", which is declared by $queries and is read-only. ` +
      `The write will warn and no-op at runtime. Declare it in $localState instead, or write to a different field.`,
    severity: 'error',
  });
}

function checkLocalRef(
  fieldName: string,
  path: string,
  tokenType: string,
  state: WalkState,
  errors: ValidationError[],
): void {
  // Skip special values
  if (fieldName === '$all' || fieldName === '$scope') return;

  if (state.localScope === null) {
    // A fragment's scope is supplied by whatever page composes it, which is not in view here. The
    // check still runs in full against that page, where the answer is knowable.
    if (state.isFragment) return;
    errors.push({
      path,
      message: `$${tokenType} references "${fieldName}" but no $localState is declared in scope`,
      severity: 'error',
    });
    return;
  }

  // Dot paths read into an object-typed field (`{ $local: 'location.city' }`), so only the root
  // segment is a declaration. Checking the whole string rejected a documented read — it went
  // unnoticed because the subtrees using it were never walked: a branch node carrying $localState
  // was misread as an operator token, and everything beneath it skipped.
  const rootField = fieldName.split('.')[0];

  if (!state.localScope.has(rootField)) {
    const declared = [...state.localScope].join(', ');
    errors.push({
      path,
      message: `$${tokenType} references "${fieldName}" but $localState only declares: ${declared}`,
      severity: 'error',
    });
  }
}

function checkRoutes(
  n: Record<string, unknown>,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  const routes = n.routes as unknown[] | undefined;
  if (!Array.isArray(routes)) return;

  // Guard: routes array on a non-root, non-route child node is dead — the router only reads
  // routes from the root template node and from route entry nodes themselves. Placing routes
  // on a regular child (e.g. a Column inside children[]) means the router never finds them
  // and nothing will render.
  if (!state.isRouteEligible) {
    errors.push({
      path: `${path}.routes`,
      message:
        'routes array on a non-root, non-route child node — the router never reads routes from here and nothing will render. ' +
        'Move the routes array to the root template node or a route entry.',
      severity: 'error',
    });
  }

  // Check for duplicate route paths
  const paths = new Map<string, number[]>();
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i] as Record<string, unknown> | undefined;
    if (!route || typeof route !== 'object') continue;
    const routePath = route.path as string | undefined;
    if (typeof routePath !== 'string') continue;
    const indices = paths.get(routePath) ?? [];
    indices.push(i);
    paths.set(routePath, indices);
  }

  for (const [routePath, indices] of paths) {
    if (indices.length > 1) {
      const positions = indices.map((i) => `routes[${i}]`).join(' and ');
      errors.push({
        path: `${path}.routes`,
        message: `Duplicate route path "${routePath}" at ${positions}`,
        severity: 'warning',
      });
    }
  }

  // Guard: route entry whose component type is "$routes".
  // $routes is a slot marker for the router's injected JSX children. As a leaf route entry
  // it has no children injected, so it returns null — every navigation to that path renders
  // nothing. A route entry's type should be a real layout/content component.
  for (let i = 0; i < routes.length; i++) {
    const route = routes[i] as Record<string, unknown> | undefined;
    if (route && typeof route === 'object' && route.type === '$routes') {
      errors.push({
        path: `${path}.routes[${i}].type`,
        message:
          `Route at "${(route.path as string | undefined) ?? `[${i}]`}" uses type "$routes" — this renders null as a leaf route. ` +
          "A route entry's type is the component displayed when that path is active; " +
          'use a layout component (e.g. "Column") and put the content in children.',
        severity: 'error',
      });
    }
  }

  // Check that children contain a $routes outlet
  if (!hasRoutesOutlet(n)) {
    errors.push({
      path: `${path}.routes`,
      message: 'Node has "routes" array but no { type: "$routes" } in children',
      severity: 'warning',
    });
  }

  /*
    Walk route nodes. `isRouteEligible` so route entries may define sub-routes of their own.

    **A route sees the scope of the node that lists it**, lexically, as the renderer draws it: the
    local state and hoisted queries declared on that node and on the nodes above it, the template's
    root first. Not the names bound between that node and its outlet, and not those an `$each` or a
    `$single` binds — a route is a child of the node carrying `routes`, not of where it is drawn.

    The validator once carried the scope across while the renderer started each route with none,
    and approved reads that resolved to nothing. The renderer now carries it too; what matters is
    that the two say the same thing.
  */
  const routeState = {
    ...state,
    hasRoutesAncestor: true,
    isRouteEligible: true,
    /*
      An empty scope where there was none, not `null`: `null` is "unknown", which is how a fragment
      validated on its own is treated so that reading a local its eventual parent declares is not an
      error. Below a template's route nothing is unknown, so the orphan check runs.
    */
    localScope: new Set<string>(state.localScope ?? []),
    contextScope: new Set<string>(),
    unseenLocals: unseenOnTheWay(n, path, state),
  };
  for (let i = 0; i < routes.length; i++) {
    const routePath = (routes[i] as { path?: unknown } | undefined)?.path;
    const own = (typeof routePath === 'string' ? routePath : '').split('/').filter(Boolean).length;
    walkNode(
      routes[i],
      `${path}.routes[${i}]`,
      ctx,
      { ...routeState, routeDepth: (state.routeDepth ?? 0) + own },
      errors,
    );
  }
}

/**
 * What a route body of `n` does not see and might read: the locals declared on the way to `n`'s
 * outlet, beside any an enclosing route already did not see, less what its own scope holds.
 */
function unseenOnTheWay(
  n: Record<string, unknown>,
  path: string,
  state: WalkState,
): Map<string, { at: string; fix: string }> {
  const where = path === '' ? "the template's root" : path;
  const fix = `between the node with routes (${where}) and its $routes outlet, which a route does not see: a route's scope is where it is written, not where it is drawn. Move it to the node with \`routes\`.`;
  const unseen = new Map(state.unseenLocals);
  for (const [name, at] of localsOnTheWayToOutlet(n, path)) unseen.set(name, { at, fix });
  for (const name of state.localScope ?? []) unseen.delete(name);
  return unseen;
}

/**
 * Whether a node draws its routes somewhere: a `$routes` outlet in its own subtree.
 *
 * Through children, slots and node-valued props — a `$if`'s branches especially, since the outlet
 * behind a gate is the normal shape (the default template renders its space routes only once the
 * dataset is confirmed to be a WE space). Not `routes`, whose outlets are for routes nested in them,
 * and not panels, which never draw a route.
 */
const OUTLET_POSITIONS: readonly ChildPositionKind[] = ['children', 'slots', 'props'];

function hasRoutesOutlet(node: SchemaNode): boolean {
  return node.type === '$routes' || childrenOf(node, OUTLET_POSITIONS).some(hasRoutesOutlet);
}

function walkChildren(
  n: Record<string, unknown>,
  path: string,
  ctx: ValidationContext,
  state: WalkState,
  errors: ValidationError[],
): void {
  // Update local scope before walking children.
  // Children walked here are layout/content nodes, not route entries, so they must not
  // define routes arrays (isRouteEligible = false). Route entries are walked directly by
  // checkRoutes with isRouteEligible = true.
  const childState = { ...updateLocalScope(n, state), isRouteEligible: false };

  // Children
  const children = n.children as unknown[] | undefined;
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const childPath = `${path}.children[${i}]`;
      if (typeof child === 'string') {
        checkLegacyReference(child, childPath, errors, true);
        continue;
      }
      if (typeof child !== 'object' || child === null) continue;

      /*
        An expression sitting directly in `children` — a count-noun label, a store member for a
        name, a local for a label. Legal (the children union accepts tokens, which is how a computed
        label is written at all) but *not a node*, so it must be checked as a token rather than
        walked as one.

        Walking it as a node is what used to happen, and since a token has no `type` it fell into
        the grouping-node branch, which looks for routes and children and finds neither — so every
        store path and local reference inside an expression in a children array went unexamined.
        The gap was invisible because the same expressions are checked everywhere else: move
        `{ $: 'local.signalTypes' }` from a prop into a children array and the validator stopped
        having an opinion about it.

        `type`/`children` still win, so a node carrying `$localState` or `$queries` stays a node.
      */
      const record = child as Record<string, unknown>;
      if (!('type' in record) && !('children' in record) && isTokenObject(child)) {
        checkTokenValue(child, childPath, ctx, childState, errors);
        continue;
      }

      walkNode(child, childPath, ctx, childState, errors);
    }
  }

  // Slots
  const slots = n.slots as Record<string, unknown> | undefined;
  if (slots && typeof slots === 'object') {
    for (const [slotName, slotNode] of Object.entries(slots)) {
      if (typeof slotNode === 'object' && slotNode !== null) {
        walkNode(slotNode, `${path}.slots.${slotName}`, ctx, childState, errors);
      }
    }
  }
}

// ── Public API ─────────────────────────────────────────────────────

/**
 * The context for judging a module's **own** chrome.
 *
 * A module's panels and parts render against the chrome bag and see every member of its store,
 * marked or not — that is what "private" means: private to the module's own chrome. A space
 * template reaches only the public members, and that is what the catalogue holds. So a module's own
 * schema files are judged with its member set left open, and every other module's as public. Without
 * this the pocket's own panel failed on twenty reads of members it deliberately keeps to itself.
 */
export function withOwnModule(context: ValidationContext, moduleId: string): ValidationContext {
  if (!context.modules) return context;
  const members = new Map(context.modules.members);
  members.set(moduleId, null);
  return { ...context, modules: { ...context.modules, members } };
}

/**
 * The same context, judging the schema as one of the deployment's own space or view templates.
 *
 * Such a template must write `meta.requires.contracts`: a template WE ships for every space is the
 * one most copied, and what it declares is what a copy is held to. Which schemas are built-in is
 * decided by where they are kept, by whoever builds the deployment; the validator only holds one to
 * it.
 */
export function asBuiltIn(context: ValidationContext): ValidationContext {
  return { ...context, builtIn: true };
}

/**
 * The context for judging host chrome — the boot screen, settings, a module's own panels.
 *
 * Chrome renders against a bag the host puts no confirmation in front of: it is authored with the
 * app and asks its own questions where it needs to. So a chrome dialog confirming a delete is the
 * only question, and is not warned about. See {@link checkSelfConfirmed}.
 */
export function asHostChrome(context: ValidationContext): ValidationContext {
  return { ...context, hostConfirmed: undefined };
}

export function validateSemantic(schema: unknown, context: ValidationContext): ValidationResult {
  // What the template says of a host, judged against the host as it is, before the schema's own
  // stores and modules are added below.
  const declared = context;
  context = withAbsentOptional(schema, context);
  // The types it lists in `meta.requires.recordTypes` are types it may name, whoever provides them.
  context = withEntities(context, Object.keys(requiredNames(schema).recordTypes));
  // If the schema declares custom stores/components in meta, extend the known sets for this validation
  // meta.stores supports two formats:
  //   string[]  — just declares store names exist (original behavior)
  //   Record<string, { actions?: string[]; state?: string[] }> — declares names + additional members
  const meta = (schema as Record<string, unknown>)?.meta as
    | {
        stores?: string[] | Record<string, true | { actions?: string[]; state?: string[] }>;
        components?: string[];
      }
    | undefined;

  if (meta?.stores || meta?.components?.length) {
    const newStoreNames = new Set(context.storeNames);
    const newStoreMembers = new Map(context.storeMembers);
    // A store the schema declares for itself is its own, whatever the host keeps under that name.
    const newMoved = new Map(context.movedMembers);
    const ownStore = (name: string) => {
      for (const path of newMoved.keys()) if (path.startsWith(`${name}.`)) newMoved.delete(path);
    };

    if (meta.stores) {
      if (Array.isArray(meta.stores)) {
        // string[] — just add names
        for (const name of meta.stores) {
          newStoreNames.add(name);
          ownStore(name);
        }
      } else {
        // Record — add names and merge members
        for (const [name, decl] of Object.entries(meta.stores)) {
          newStoreNames.add(name);
          ownStore(name);
          // `true` means "store exists, accept all members" — remove any global restrictions.
          // Object with actions/state merges those as additional known members.
          if (decl === true) {
            newStoreMembers.delete(name);
          } else {
            const existing = newStoreMembers.get(name) ?? new Set<string>();
            const merged = new Set(existing);
            if (decl.actions) for (const a of decl.actions) merged.add(a);
            if (decl.state) for (const s of decl.state) merged.add(s);
            newStoreMembers.set(name, merged);
          }
        }
      }
    }

    context = {
      ...context,
      storeNames: newStoreNames,
      storeMembers: newStoreMembers,
      movedMembers: newMoved,
      ...(meta.components?.length && {
        componentNames: new Set([...context.componentNames, ...meta.components]),
      }),
    };
  }

  const errors: ValidationError[] = [];
  // `meta` is what makes a schema a template — a self-contained thing that must declare everything
  // it reads. Anything else is a fragment; see `WalkState.isFragment`.
  const state: WalkState = {
    localScope: null,
    localTypes: new Map<string, string>(),
    queryScope: new Set(),
    queryIncludes: new Map(),
    // A view is drawn in a view slot, which hands it what it is about as `subject`.
    contextScope: new Set((schema as { meta?: { role?: string } } | null)?.meta?.role === 'view' ? ['subject'] : []),
    hasRoutesAncestor: false,
    isRouteEligible: true,
    isFragment: !meta,
    isApp: (schema as { meta?: { role?: string } } | null)?.meta?.role === 'app',
    // A view is mounted as one route below the space, so its own nodes are already in a route.
    ...((schema as { meta?: { role?: string } } | null)?.meta?.role === 'view' && { routeDepth: 1 }),
  };

  walkNode(schema, '', context, state, errors);
  checkSelfConfirmed(schema, context, errors);

  /*
    A template's sections are trees of their own, declared beside the tree rather than in it.

    Walked with the same scope as the root — a section reads the template's stores and its own
    `$localState`, nothing of the route it happens to render in — and marked so that a `$panels`
    outlet inside one is refused. That is the one rule that keeps the arrangement model flat.
  */
  errors.push(...requiresIssues(schema, declared));

  const panels = (
    schema as {
      meta?: { panels?: { id?: unknown; node?: unknown; open?: unknown; module?: unknown; dock?: unknown }[] };
    }
  )?.meta?.panels;
  if (Array.isArray(panels)) {
    const rootScope =
      schema && typeof schema === 'object' ? updateLocalScope(schema as Record<string, unknown>, state) : state;
    const fix =
      "inside the template's tree, which a panel does not see: a panel's scope is the root's, wherever it is drawn. Move it to the template's root.";
    const unseenLocals = new Map(
      [...localsBelowRoot(schema as SchemaNode)]
        .filter(([name]) => !rootScope.localScope?.has(name))
        .map(([name, at]) => [name, { at, fix }]),
    );
    panels.forEach((panel, index) => {
      if (!panel || typeof panel !== 'object') return;

      /*
        A placed module panel names a module and, where the module has several, which panel. Both
        used to fail silently — an entry naming a panel the module does not have fell back to the
        module's own bid and nothing said so. With a catalogue, both are checked here.
      */
      if (context.modules && typeof panel.module === 'string') {
        const names = context.modules.panels.get(panel.module);
        if (!names) {
          errors.push({
            path: `meta.panels[${index}].module`,
            message: `Places a panel of module "${panel.module}", which this deployment does not ship`,
            severity: 'warning',
          });
        } else if (typeof panel.dock === 'string' && !names.has(panel.dock)) {
          errors.push({
            path: `meta.panels[${index}].dock`,
            message: `Module "${panel.module}" has no panel named "${panel.dock}". It has: ${[...names].join(', ') || 'none'}`,
            severity: 'error',
          });
        } else if (panel.dock === undefined && names.size > 1) {
          errors.push({
            path: `meta.panels[${index}]`,
            message: `Module "${panel.module}" has ${names.size} panels; name one with "dock": ${[...names].join(', ')}`,
            severity: 'error',
          });
        }
      }

      if (!panel.node || typeof panel.node !== 'object') return;
      // `panel` is bound inside: which panel this is, and the inputs it was opened with — see
      // `viewState.openPanel`, which opens a declared panel as many times as it is asked.
      walkNode(
        panel.node,
        `meta.panels[${index}].node`,
        context,
        // The root's scope: a panel is a child of the template's root, and sees its local state.
        { ...rootScope, insidePanel: true, contextScope: new Set([...state.contextScope, 'panel']), unseenLocals },
        errors,
      );
    });
  }

  /*
    A template's own record views are its nodes, drawn on the record page with the rest of it — so
    they are checked as nodes, and their keys as the types they claim to draw. A key the record page
    cannot read is a view nobody will ever see, which is worth saying rather than leaving silent.
  */
  const recordViews = (schema as { meta?: { recordViews?: Record<string, unknown> } })?.meta?.recordViews;
  if (recordViews && typeof recordViews === 'object') {
    for (const [key, value] of Object.entries(recordViews)) {
      if (!parseRecordViewKey(key)) {
        errors.push({
          path: `meta.recordViews.${key}`,
          message: `"${key}" is not a type the record page can match: write an entity ("TaskBlock") or an entity and a kind ("CollectionBlock:call")`,
          severity: 'error',
        });
      }
      if (value && typeof value === 'object') walkNode(value, `meta.recordViews.${key}`, context, state, errors);
    }
  }

  return {
    valid: errors.filter((e) => e.severity === 'error').length === 0,
    errors,
  };
}

/**
 * The context with every module the schema lists in `optionalModules` and this deployment does not
 * ship marked absent: its members unknowable (`null`) and its parts not reported.
 */
function withAbsentOptional(schema: unknown, context: ValidationContext): ValidationContext {
  if (!context.modules) return context;
  const optional = (schema as { meta?: { requires?: { optionalModules?: unknown } } } | null)?.meta?.requires
    ?.optionalModules;
  if (!Array.isArray(optional)) return context;
  const absent = new Set(
    optional.filter((id): id is string => typeof id === 'string' && !context.modules!.members.has(id)),
  );
  if (!absent.size) return context;
  const members = new Map(context.modules.members);
  for (const id of absent) members.set(id, null);
  return { ...context, modules: { ...context.modules, members, absentOptional: absent } };
}

/**
 * What a schema says of a host in `meta.requires`, judged against what it names and against this
 * host: the part of semantic validation that needs nothing of the tree but the names in it.
 *
 * Exported for what is judged without the rest — the templates a bundle carries, which name their own
 * operations under an id only an install registers, and so are not walked node by node outside one.
 */
export function requiresIssues(schema: unknown, context: ValidationContext): ValidationError[] {
  const errors: ValidationError[] = [];
  const meta = (schema as { meta?: { role?: unknown; requires?: { contracts?: unknown; modules?: unknown } } } | null)
    ?.meta;

  if (context.builtIn && meta && meta.role !== 'app' && meta.requires?.contracts === undefined)
    errors.push({
      path: 'meta.requires',
      message:
        'A space or view template this deployment ships says what it needs of a host: write meta.requires.contracts, listing the host contracts it names (contracts: {} for none), and its function catalogs and modules beside them.',
      severity: 'error',
    });

  /*
    The modules it says it cannot do without, checked against the deployment's catalogue where there
    is one. A declaration naming a module this deployment does not ship is the case the declaration
    exists to make visible: an install would refuse it. A module it does without, in
    `optionalModules`, is never reported missing.
  */
  const required = [...normalizeRequires(schema).modules.keys()];
  if (context.modules && writesRequires(schema))
    required.forEach((id) => {
      if (!context.modules!.members.has(id))
        errors.push({
          path: `meta.requires.modules.${id}`,
          message: `Requires module "${id}", which this deployment does not ship. This deployment ships: ${[...context.modules!.members.keys()].join(', ')}`,
          severity: 'error',
        });
    });

  checkRequires(schema, context, errors);
  checkMessages(schema, errors);
  checkRequiredNames(schema, context, errors);
  return errors;
}

/**
 * Every versioned entry of `meta.requires` (format 2): a range this format understands, depths only
 * from the fixed set and only on contracts, a contract or function catalog at a range this host's
 * version satisfies, and every host part the template places listed in `parts` or `optionalParts`
 * wherever `requires` is written.
 */
function checkVersionedEntries(schema: unknown, errors: ValidationError[]): void {
  const normalized = normalizeRequires(schema);
  for (const key of VERSIONED_REQUIRE_KEYS)
    for (const [id, req] of normalized[key]) {
      const path = `meta.requires.${key}.${id}`;
      if (!isVersionRange(req.range)) {
        errors.push({
          path,
          message: `"${req.range}" is not a version range. Write "*", a version, or one prefixed with ^, ~ or >= ("^0.5").`,
          severity: 'error',
        });
        continue;
      }
      if (req.depth && key !== 'contracts' && key !== 'optionalContracts')
        errors.push({ path, message: 'Only a contract is met at a depth.', severity: 'error' });
      const have =
        key === 'contracts' || key === 'optionalContracts'
          ? (HOST_CONTRACTS.find((c) => c.id === id) ?? WE_APP_CONTRACT_OF.get(id))?.version
          : key === 'functions'
            ? FUNCTION_CATALOG_OF.get(id)?.version
            : key === 'parts' || key === 'optionalParts'
              ? (HOST_PARTS as Record<string, { version: string } | undefined>)[id]?.version
              : undefined;
      if ((key === 'parts' || key === 'optionalParts') && have === undefined)
        errors.push({
          path,
          message: `"${id}" is not a host part. The parts are: ${HOST_PART_IDS.join(', ')}.`,
          severity: 'error',
        });
      if (have !== undefined && !satisfies(have, req.range))
        errors.push({
          path,
          message: `Asks for "${id}" at ${req.range}; this host provides ${have}, so it would refuse the template.`,
          severity: 'error',
        });
    }
  if (!writesRequires(schema)) return;
  const listed = new Set([...normalized.parts.keys(), ...normalized.optionalParts.keys()]);
  for (const id of hostPartsPlacedBy(schema))
    if (!listed.has(id))
      errors.push({
        path: 'meta.requires.parts',
        message: `Places the host part "${id}", which neither meta.requires.parts nor meta.requires.optionalParts lists. Add it as "${id}": "${caretRange(HOST_PARTS[id as HostPartId]?.version ?? '1.0.0')}".`,
        severity: 'error',
      });
}

/** The host parts (`host.*`) a template places with `$part`. */
function hostPartsPlacedBy(schema: unknown): Set<string> {
  const found = new Set<string>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(walk);
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (node.type === '$part') {
      const id = (node.props as { id?: unknown } | undefined)?.id;
      if (typeof id === 'string' && isHostPartId(id)) found.add(id);
    }
    for (const entry of Object.values(node)) walk(entry);
  };
  walk(schema);
  return found;
}

/** The last segment of an IRI: what follows its namespace, after the last "/", "#" or "://". */
function iriTail(iri: string): string {
  const at = Math.max(iri.lastIndexOf('/'), iri.lastIndexOf('#'));
  return at === -1 ? '' : iri.slice(at + 1);
}

/** What one entry of each alias list names, for messages. */
const REQUIRED_KIND = { recordTypes: 'record type', workflows: 'workflow', operations: 'operation' } as const;

/**
 * `meta.requires.recordTypes`, `workflows` and `operations`: every name the body uses, listed, each at
 * an absolute IRI.
 *
 * Once `requires` is written, every record type, workflow and operation the template names is listed,
 * whoever provides it: WE, a module, the bundle carrying the template or the space. A bundle or a host
 * satisfies an entry; nothing exempts one. A template that leaves its bundle, or is drawn by a host
 * other than WE, has only the list to say what it needs, so a name missing from it is found when the
 * template is installed rather than when it is drawn. Each is reported where the body first uses it,
 * with the entry to add where this context knows the name's IRI.
 *
 * A record type's IRI is its namespace followed by its name, so the type a space holds under an
 * entry's IRI is called by the IRI's last segment: an entry whose name differs from it names a type no
 * space can hold under that name. An entry naming one of WE's built-in types, or one the carrying
 * bundle declares, must give that one's own IRI, or the body's name would mean two things.
 */
function checkRequiredNames(schema: unknown, context: ValidationContext, errors: ValidationError[]): void {
  const lists = requiredNames(schema);
  if (writesRequires(schema)) {
    const unlisted = unlistedNames(schema);
    for (const kind of NAME_KINDS)
      for (const { name, at } of unlisted[kind]) {
        const iri = context.names?.[kind][name];
        errors.push({
          path: at || 'meta.requires',
          message: `Uses the ${REQUIRED_KIND[kind]} "${name}", which meta.requires.${kind} does not list. A template lists every ${REQUIRED_KIND[kind]} it uses, even one its bundle or WE provides: ${
            iri ? `add "${name}": "${iri}".` : `add "${name}" with the IRI it means.`
          }`,
          severity: 'error',
        });
      }
  }
  const absolute = /^[a-z][a-z0-9+.-]*:\S+$/i;
  for (const kind of NAME_KINDS)
    for (const [name, iri] of Object.entries(lists[kind])) {
      const path = `meta.requires.${kind}.${name}`;
      if (!absolute.test(iri)) {
        errors.push({
          path,
          message: `"${iri}" is not an IRI. List each ${REQUIRED_KIND[kind]} by the IRI it means.`,
          severity: 'error',
        });
        continue;
      }
      const own = context.ownNames?.[kind][name];
      if (own !== undefined && own !== iri)
        errors.push({
          path,
          message: `"${name}" is this bundle's own ${REQUIRED_KIND[kind]}, ${own}; listing it as ${iri} would make the name mean two things. List it as ${own}.`,
          severity: 'error',
        });
      if (kind !== 'recordTypes') continue;
      if (iriTail(iri) !== name)
        errors.push({
          path,
          message: `Lists "${name}" as ${iri}, but a space holds that type under the name "${iriTail(iri)}": a type's IRI ends with its name. Use "${iriTail(iri)}" in the body and here.`,
          severity: 'error',
        });
      const builtIn = context.coreEntityIris?.get(name);
      if (own === undefined && builtIn !== undefined && builtIn !== iri)
        errors.push({
          path,
          message: `"${name}" is WE's built-in type ${builtIn}; listing it as ${iri} would make the name mean two things. List it as ${builtIn}.`,
          severity: 'error',
        });
    }
}

/**
 * A key t() names that the template's own table does not hold draws as the key itself: a warning,
 * since the template still draws, but the person reads an identifier. See `messages.ts`.
 */
function checkMessages(schema: unknown, errors: ValidationError[]): void {
  const ownMeta = (schema as { meta?: { messages?: Record<string, Record<string, unknown>>; language?: string } }).meta;
  if (ownMeta?.messages && typeof ownMeta.messages === 'object') {
    const tag = ownMeta.language;
    const own = tag
      ? Object.entries(ownMeta.messages).find(([lang]) => lang.toLowerCase() === tag.toLowerCase())?.[1]
      : undefined;
    for (const [key, path] of messageKeysCalled(schema)) {
      const held = own ? key in own : Object.values(ownMeta.messages).some((table) => table && key in table);
      if (!held)
        errors.push({
          path: path || 'meta.messages',
          message: tag
            ? `t() names the message "${key}", which the "${tag}" table (meta.language) does not hold, so it draws as the key.`
            : `t() names the message "${key}", which no table in meta.messages holds, so it draws as the key.`,
          severity: 'warning',
        });
    }
  }
}

/**
 * A template's `meta.requires` against what it names.
 *
 * Absent, nothing is checked: the template is written for WE alone.
 * Present, the declaration is a promise a host relies on before drawing anything, so:
 *
 * - every module the template names (`modules.<id>`, a part of its, a panel placing it, a call of a
 *   function it lends) must be in `modules` or `optionalModules`, or a host that lacks it would find
 *   out only by drawing absences. Either list says the template knows it names the module; only
 *   `modules` says it cannot do without it, which is what an install and turning the module off are
 *   judged by;
 * - with `contracts` or `functions` written, every function catalog it calls must be listed in
 *   `functions`, and a listed id must be a catalog;
 * - with `contracts` written, every contract whose namespace it names must be listed in `contracts`
 *   or `optionalContracts`, and a listed id must be a contract: a neutral one, or one of WE's own
 *   (`we://app/<area>`, named under `weApp.<area>`), which says the template needs WE.
 *   `optionalContracts` is held to being contracts wherever it is written.
 *
 * `modules` alone keeps its earlier meaning — a WE template saying which modules it leans on — so a
 * template that lists modules and no contracts is not held to listing its contracts.
 */
function checkRequires(schema: unknown, context: ValidationContext, errors: ValidationError[]): void {
  const moduleFunctions = context.modules?.functions;
  const requires = (schema as { meta?: { requires?: unknown } } | null)?.meta?.requires;
  if (!requires || typeof requires !== 'object') return;
  const {
    contracts: listedContracts,
    optionalContracts: listedOptionalContracts,
    functions: listedFunctions,
    modules: listedModules,
    optionalModules: listedOptional,
  } = requires as {
    contracts?: unknown;
    optionalContracts?: unknown;
    functions?: unknown;
    modules?: unknown;
    optionalModules?: unknown;
  };
  // A format-1 list of ids or a format-2 map keyed by id (`requiresShape.ts`): the ids either way.
  const strings = (value: unknown) =>
    new Set(
      Array.isArray(value)
        ? value.filter((v): v is string => typeof v === 'string')
        : value && typeof value === 'object'
          ? Object.keys(value)
          : [],
    );
  const modules = new Set([...strings(listedModules), ...strings(listedOptional)]);
  checkVersionedEntries(schema, errors);
  const lenders = moduleFunctions
    ? new Map([...moduleFunctions].flatMap(([name, ids]) => (ids[0] ? [[name, ids[0]] as const] : [])))
    : undefined;
  const named = { ...catalogsNamedBy(schema, lenders), elements: elementCatalogsNamedBy(schema) };

  for (const [id, via] of named.modules)
    if (!modules.has(id))
      errors.push({
        path: 'meta.requires.modules',
        message: `Names the "${id}" module (${via}), which neither meta.requires.modules nor meta.requires.optionalModules lists. A host reads them before drawing; add "${id}" to modules if the template cannot work without it, or to optionalModules if it does without.`,
        severity: 'error',
      });

  /*
    The function catalogs, judged wherever the template says what it needs of a host — `contracts` or
    `functions` written. `functions` alone does not make a template portable: a WE template may say
    which catalogs it calls without promising it runs elsewhere.
  */
  if (listedContracts !== undefined || listedFunctions !== undefined) {
    const catalogs = strings(listedFunctions);
    [...catalogs].forEach((id) => {
      if (!FUNCTION_CATALOG_OF.has(id))
        errors.push({
          path: 'meta.requires.functions',
          message: `"${id}" is not a function catalog. The catalogs are: ${FUNCTION_CATALOGS.map((c) => c.id).join(', ')}.`,
          severity: 'error',
        });
    });
    for (const [id, via] of named.functions)
      if (!catalogs.has(id))
        errors.push({
          path: 'meta.requires.functions',
          message: `Calls ${via}, a function of the "${id}" catalog, which meta.requires.functions does not list. Add "${id}" to it.`,
          severity: 'error',
        });

    /*
      The element catalogs, judged on the same condition: a template that says what it needs of a
      host says which catalogs its elements come from, `core` for the design system's and an
      extension's prefix for any other custom element, so a host whose core catalog is older, or
      that lacks the extension, refuses it before drawing.
    */
    const elementCatalogs = strings((requires as { catalogs?: unknown }).catalogs);
    const extensionPrefixes = new Set((context.foreignPrefixes ?? []).map(String));
    for (const id of elementCatalogs)
      if (id !== 'core' && !extensionPrefixes.has(id) && !named.elements.has(id))
        errors.push({
          path: 'meta.requires.catalogs',
          message: `"${id}" is not an element catalog this template uses or this host knows. Catalogs are "core" and an extension's element prefix.`,
          severity: 'error',
        });
    for (const [id, via] of named.elements)
      if (!elementCatalogs.has(id))
        errors.push({
          path: 'meta.requires.catalogs',
          message:
            id === 'core'
              ? `Draws ${via}, from the core catalog, which meta.requires.catalogs does not list. Add "catalogs": { "core": "^1" }.`
              : `Draws ${via}, from the "${id}" element catalog, which meta.requires.catalogs does not list. Add "${id}" to it.`,
          severity: 'error',
        });
  }

  // The neutral contracts and WE's own app contracts (`we://app/<area>`), which tie a template to WE.
  const known = new Set([
    ...[...CONTRACT_NAMESPACES.values()].map((contract) => contract.id),
    ...WE_APP_CONTRACT_OF.keys(),
  ]);
  const optionalContracts = strings(listedOptionalContracts);
  const unknownContract = (list: 'contracts' | 'optionalContracts', ids: Set<string>) =>
    [...ids].forEach((id) => {
      if (!known.has(id))
        errors.push({
          path: `meta.requires.${list}`,
          message: `"${id}" is not a host contract. The contracts are: ${[...known].join(', ')}.`,
          severity: 'error',
        });
    });
  unknownContract('optionalContracts', optionalContracts);

  if (listedContracts === undefined) return;
  const contracts = strings(listedContracts);
  unknownContract('contracts', contracts);
  for (const [id, via] of named.contracts)
    if (!contracts.has(id) && !optionalContracts.has(id))
      errors.push({
        path: 'meta.requires.contracts',
        message: `Names ${via}, ${via.endsWith(' element') ? 'brought by' : 'a member of'} the "${id}" contract, which neither meta.requires.contracts nor meta.requires.optionalContracts lists. Add "${id}" to contracts if the template cannot work without it, or to optionalContracts if it does without, gating those parts on { $: '${([...CONTRACT_NAMESPACES.values()].find((c) => c.id === id) ?? WE_APP_CONTRACT_OF.get(id))?.namespace ?? id}' }.`,
        severity: 'error',
      });
}

export function validateSchema(schema: unknown, context: ValidationContext): ValidationResult {
  /*
    The format version is judged before anything else, expansion included: a newer format is free to
    change what `$defs` and `$ref` mean, so expanding them by this format's rules would already be
    reading the template as something it may not be.
  */
  const versionProblem =
    schema && typeof schema === 'object' && 'meta' in schema ? templateVersionProblem(schema) : null;
  if (versionProblem)
    return { valid: false, errors: [{ path: 'schemaVersion', message: versionProblem, severity: 'error' }] };

  /*
    A template that says a repeated shape once is checked as the tree it will BE.

    Expanding first rather than teaching every rule about `$ref` — the same decision the renderer
    makes, for the same reason: a reference is a node, and a rule that did not know about one would
    pass by quietly skipping whatever it stands for. A check that silently stops checking is worse
    than one that refuses.

    It also puts each error at a position that exists on screen. A shape used five times is
    reported five times, which is noisier than reporting its definition once and is the right way
    round: the author is told where the problem shows, and five identical messages are themselves
    the clue that the shape is shared.
  */
  const expanded = schema && typeof schema === 'object' && !Array.isArray(schema) ? expandDefinitions(schema) : schema;

  const structural = validateStructure(expanded);
  if (!structural.valid) return structural;

  const semantic = validateSemantic(expanded, context);
  /*
    A template stored without a format version is read as format 1, so this is a warning rather than
    a refusal; but anything written now says which format it is in, so the next format can tell its
    templates from these without guessing.
  */
  const unversioned: ValidationError[] =
    expanded && typeof expanded === 'object' && 'meta' in expanded && !('schemaVersion' in expanded)
      ? [
          {
            path: 'schemaVersion',
            message: `A template says which format it is written in: add "schemaVersion": ${TEMPLATE_SCHEMA_VERSION}. Without it, it is read as format 1.`,
            severity: 'warning',
          },
        ]
      : [];
  return {
    valid: semantic.errors.filter((e) => e.severity === 'error').length === 0,
    errors: [...structural.errors, ...unversioned, ...semantic.errors],
  };
}
