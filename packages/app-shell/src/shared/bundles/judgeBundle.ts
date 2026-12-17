/**
 * What installing a bundle would mean, worked out before anything is written.
 *
 * Everything an install screen shows comes from here, and all of it is derived from what the bundle's
 * templates actually reach — never from a list the author wrote. A claim and a fact can disagree, and
 * the screen is where somebody decides whether to trust a stranger's app.
 *
 * Each template is judged at the tier it will be drawn with: the app around every space and its pages
 * at the app tier, the most an install can grant; its sign-in screen and its screens for before a
 * session at the fixed tier each of those gets, since consent cannot be read before anybody has
 * signed in; and space templates and
 * sections at the space tier, the tier every space's template has. So "what it will be able to do" is
 * the union of what each piece can reach where it lands. WE's own parts an app places (`host.*`) are
 * not the app's and count for nothing here: they are drawn with WE's grants.
 *
 * Pure apart from what is passed in, so the decisions are testable without an app.
 */
import { type EntitySchema, validateManifest } from '@we/backend-shared';
import { effectSummary, getOperation, validateOperations } from '@we/entities';
import {
  type Bundle,
  bundleNameSources,
  bundleThemes,
  catalogsNamedBy,
  declaredModules,
  NAME_KINDS,
  type NameSources,
  requiredNames,
  type SchemaNode,
  TEMPLATE_SCHEMA_VERSION,
  type TemplateSchema,
  unlistedNames,
  writesRequires,
} from '@we/schema-shared';

import { operationSurface } from '../registries/operationGroups';
import { APP_TIER, BASE_TIER, type CapabilityGroup, PRE_SIGN_IN_TIER, SPACE_TIER } from '../registries/templateSurface';
import { acceptTemplate, describeCapabilities } from '../templateAcceptance';

/** What the judge needs to know about this build and this agent. */
export interface BundleJudgeDeps {
  /** Modules a template mounts components from — `moduleRegistry.requiredBy`. */
  requiredBy(schema: TemplateSchema): string[];
  /** Whether this build has the module at all. */
  hasModule(id: string): boolean;
  /** Whether this agent has it on. */
  moduleInstalled(id: string): boolean;
  /** What a module is called, for the screen. */
  moduleName(id: string): string;
  /**
   * WE's own vocabulary: the names a bundle's record types may refer to and must not take, and the
   * entities its operations may read and write besides its own. Not a space's — an install writes to
   * a person's library, and whether a record type fits a space is asked of each space as it is set
   * up (`shapeStore.addRecordTypes`).
   */
  vocabulary: Readonly<Record<string, EntitySchema>>;
  /**
   * What the names this host provides mean (`liveHostNames`): WE's record types and operations, the
   * modules', and the operations of apps installed before. An operation a template lists that neither
   * the bundle nor this declares is refused. Absent, only the bundle's own entries are checked.
   */
  names?: NameSources;
}

export interface BundleJudgement {
  bundle: Bundle;
  /** Pieces that cannot be installed, each said in a sentence. Non-empty means refuse the bundle. */
  refusals: string[];
  /** What each piece is called, for "it adds…". */
  adds: {
    app?: string;
    spaceTemplates: string[];
    views: string[];
    /** Its own pages — an About page, a guide. */
    pages: string[];
    themes: string[];
    recordTypes: string[];
    /** Its declared operations, by the name they install under (`<bundle id>.<name>`). */
    operations: string[];
    /** The workflows its records move through, by name. */
    workflows: string[];
    /** The name it goes by, when it brings its own brand. */
    brand?: string;
    /** Whether it draws its own sign-in screen. */
    bootScreen?: boolean;
    /** Whether it brings screens for before a session (`Bundle.base`). */
    base?: boolean;
    /** Whether it draws its own space gate. */
    spaceGate?: boolean;
    /** Whether it draws its own space panel. */
    spacePanel?: boolean;
    /** Whether it draws its own create-space dialog. */
    createSpace?: boolean;
  };
  /** What it will be able to do, in the words a person reads. */
  capabilities: string[];
  /** The same, as the groups those words describe — what a later version is compared against. */
  groups: CapabilityGroup[];
  /** Every module it needs, by id, whether on, off or absent. */
  modules: string[];
  /** References it makes that its tier does not grant, which will resolve to nothing. */
  blocked: string[];
  /** Modules it needs that this agent has turned off, which installing turns on. */
  modulesToTurnOn: { id: string; name: string }[];
  /** Modules this build does not have. Those parts of the app will be empty; nothing can fix that here. */
  modulesNotInBuild: string[];
  /**
   * "Works only in WE: …", where any piece names a member outside every host contract, said in a
   * sentence. A label, never a refusal: such an app installs and works here, and the person is told
   * it would not elsewhere.
   */
  weOnly?: string;
}

/**
 * Every module a template needs by name — a part it places, a store it reads, one it says it needs —
 * less the ones it lists in `optionalModules`.
 */
export function modulesNamedBy(schema: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(/\bmodules\.([a-z][a-z0-9-]*)/g)) found.add(match[1]);
      return;
    }
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if (record.type === '$part') {
      const id = (record.props as { id?: unknown } | undefined)?.id;
      // A host part (`host.sidebar`) is the host's own, never a module.
      if (typeof id === 'string' && id.includes('.') && !id.startsWith('host.')) found.add(id.split('.')[0]);
    }
    for (const entry of Object.values(record)) visit(entry);
  };
  visit(schema);
  const declared = declaredModules(schema);
  for (const id of declared.required) found.add(id);
  // Named, but done without where absent: nothing to turn on for it, and nothing missing without it.
  for (const id of declared.optional) found.delete(id);
  return [...found];
}

/**
 * A bundle's operations by the name its own templates call them: not registered until it is
 * installed, so one is classified from the file, by the same effect summary the registry would read.
 */
function ownOperationLookup(bundle: Pick<Bundle, 'id' | 'operations'>) {
  return (name: string) =>
    name.startsWith(`${bundle.id}.`) ? bundle.operations?.[name.slice(bundle.id.length + 1)] : getOperation(name);
}

/** One of a bundle's templates, accepted at the tier it will be drawn with. */
function acceptPiece(
  bundle: Pick<Bundle, 'id' | 'name' | 'operations'>,
  template: TemplateSchema,
  grants: readonly CapabilityGroup[],
  hasModule?: (id: string) => boolean,
) {
  const lookup = ownOperationLookup(bundle);
  return acceptTemplate(template, {
    origin: `the bundle "${bundle.name}"`,
    grants,
    operation: (name) => {
      if (!name.startsWith(`${bundle.id}.`)) return undefined;
      const definition = lookup(name);
      return definition ? operationSurface(effectSummary(definition, { operations: lookup })) : undefined;
    },
    hasModule,
  });
}

/** Each kind of name, as a person reads it. */
const NAME_WORDS = { recordTypes: 'kind of record', workflows: 'workflow', operations: 'operation' } as const;

/**
 * Why a template's list of what it names cannot be satisfied here, each in a sentence. Once a template
 * writes `meta.requires`, it lists every record type, workflow and operation it names, its bundle's own
 * and WE's included: the bundle satisfies an entry naming its own at the IRI it gives it, and the host
 * one naming its own. An operation listed that neither provides is refused here; a record type or
 * workflow the space must hold is asked of each space as it is set up (`shapeStore.addRecordTypes`).
 */
export function namedThingProblems(
  template: TemplateSchema,
  own: NameSources,
  host: NameSources | undefined,
): string[] {
  if (!writesRequires(template)) return [];
  const problems: string[] = [];
  const unlisted = unlistedNames(template);
  for (const kind of NAME_KINDS)
    for (const { name } of unlisted[kind])
      problems.push(`uses the ${NAME_WORDS[kind]} “${name}” without listing it in what it requires`);
  const listed = requiredNames(template);
  for (const kind of NAME_KINDS)
    for (const [name, iri] of Object.entries(listed[kind])) {
      const ours = own[kind][name];
      if (ours !== undefined) {
        if (ours !== iri) problems.push(`expects “${name}” to be ${iri}, but the app brings it as ${ours}`);
        continue;
      }
      const theirs = host?.[kind][name];
      if (theirs !== undefined && theirs !== iri && kind !== 'workflows')
        problems.push(`expects “${name}” to be ${iri}, but here it is ${theirs}`);
      else if (kind === 'operations' && host && theirs === undefined)
        problems.push(`needs the operation “${name}” (${iri}), which neither the app nor this host provides`);
    }
  return problems;
}

/**
 * The screens a bundle carries for before anybody has signed in, each as a template with the fixed
 * tier it is drawn at, whoever wrote it. A sign-in screen gets `PRE_SIGN_IN_TIER`; the app before a
 * session gets `BASE_TIER`. The base reaches `baseStore` alone — there is no session for anything
 * else to be about — and is drawn only where the seed builds the bundle in, so an installed one
 * changes nothing until a deployment ships it; it is judged all the same, so what the person agrees
 * to is the whole of what the file holds.
 */
function preSessionScreens(bundle: Pick<Bundle, 'bootScreen' | 'base' | 'name'>) {
  const screens: Array<{
    part: 'bootScreen' | 'base';
    label: string;
    template: TemplateSchema;
    grants: readonly CapabilityGroup[];
  }> = [];
  if (bundle.bootScreen)
    screens.push({
      part: 'bootScreen',
      label: 'Its sign-in screen',
      template: bootScreenTemplate(bundle),
      grants: PRE_SIGN_IN_TIER,
    });
  if (bundle.base)
    screens.push({ part: 'base', label: 'Its screens before sign-in', template: bundle.base, grants: BASE_TIER });
  return screens;
}

/**
 * What {@link judgeBundle} finds wrong with the screens from before a session, screen by screen, for
 * `pnpm validate:schemas`: a deployment that edits its own JSON meets no install screen to say that
 * a reference will resolve to nothing. Each problem is one sentence, naming what it is about.
 */
export function preSessionIssues(bundle: Bundle): Array<{ part: 'bootScreen' | 'base'; problem: string }> {
  return preSessionScreens(bundle).flatMap(({ part, template, grants }) => {
    const accepted = acceptPiece(bundle, template, grants);
    return [
      ...accepted.refusals,
      ...accepted.blocked.map(
        (reference) => `${reference.path} is past the tier this screen is drawn with (${grants.join(', ')})`,
      ),
      ...accepted.refusedElements.map((tag) => `<${tag}> is an element a template may not mount`),
    ].map((problem) => ({ part, problem }));
  });
}

export function judgeBundle(bundle: Bundle, deps: BundleJudgeDeps): BundleJudgement {
  const refusals: string[] = [];
  const groups = new Set<CapabilityGroup>();
  const blocked = new Set<string>();
  const modules = new Set<string>();
  /** Every member outside every host contract a piece names. */
  // WE's own app contracts the bundle names (`weApp.*`): what makes it need WE.
  const weApp = new Set<string>();

  const ownOperations = bundle.operations ?? {};
  const ownLookup = ownOperationLookup(bundle);

  const ownNames = bundleNameSources(bundle);
  const judge = (template: TemplateSchema, grants: readonly CapabilityGroup[], label: string) => {
    const accepted = acceptPiece(bundle, template, grants, (id) => deps.hasModule(id));
    if (!accepted.schema) {
      refusals.push(
        `${label} is not a template this app can draw — ${accepted.refusals.slice(1, 2).join('') || 'its structure is invalid'}`,
      );
      return;
    }
    for (const problem of namedThingProblems(accepted.schema, ownNames, deps.names))
      refusals.push(`${label} ${problem}`);
    accepted.groups.forEach((group) => groups.add(group));
    accepted.blocked.forEach((reference) => blocked.add(reference.path));
    accepted.refusedElements.forEach((tag) => blocked.add(`<${tag}>`));
    for (const id of [...deps.requiredBy(accepted.schema), ...modulesNamedBy(accepted.schema)]) modules.add(id);
    for (const id of catalogsNamedBy(accepted.schema).contracts.keys()) if (id.startsWith('we://app/')) weApp.add(id);
  };

  const spaceTemplatesIn = (bundle.templates ?? []).filter((t) => t.meta?.role !== 'view');
  const viewsIn = (bundle.templates ?? []).filter((t) => t.meta?.role === 'view');
  if (bundle.app) judge(bundle.app, APP_TIER, `Its app "${bundle.app.meta?.name ?? bundle.app.id}"`);
  /*
    The screens from before anybody has signed in, each at its fixed tier. A sign-in screen must also
    place the host's `CredentialField`: a screen with no password field of the host's could only
    collect a password in a field of its own, which signs nobody in (see `protected-pieces.md`).
  */
  for (const screen of preSessionScreens(bundle)) judge(screen.template, screen.grants, screen.label);
  if (bundle.bootScreen && !placesCredentialField(bundle.bootScreen))
    refusals.push(
      "Its sign-in screen has no password field — neither the host's (CredentialField) nor WE's sign-in form (host.signIn.form)",
    );
  /*
    What stands at a space's address while the space cannot be drawn: the app's own, drawn as the app
    is and judged at its tier. Its steps are WE's parts, drawn with WE's own grants whatever it places
    around them.
  */
  if (bundle.spaceGate) judge(spaceGateTemplate(bundle), APP_TIER, 'Its space gate');
  // The panel a space's settings open in: the app's own, judged the same way.
  if (bundle.spacePanel) judge(spacePanelTemplate(bundle), APP_TIER, 'Its space panel');
  if (bundle.createSpace) judge(createSpaceTemplate(bundle), APP_TIER, 'Its create-space dialog');
  for (const template of [...spaceTemplatesIn, ...viewsIn])
    judge(template, SPACE_TIER, `"${template.meta?.name ?? template.id}"`);
  // A page is the app's own, drawn above everything as the app is: the same tier.
  for (const page of bundle.pages ?? []) judge(page, APP_TIER, `Its page "${page.meta?.name ?? page.id}"`);

  // A record type is validated against the core vocabulary and the bundle's other record types — so
  // a sighting may point at a species the same bundle brings.
  const known = Object.keys(deps.vocabulary);
  const recordNames = (bundle.recordTypes ?? []).map((type) => type.name);
  for (const type of bundle.recordTypes ?? []) {
    const clash = known.includes(type.name);
    if (clash) {
      refusals.push(`Its record type "${type.name}" has the name of one WE already has`);
      continue;
    }
    const gate = validateManifest(type.manifest, {
      externalEntities: [...known, ...recordNames.filter((name) => name !== type.name)],
    });
    if (!gate.valid)
      refusals.push(
        `Its record type "${type.name}" is not a valid definition — ${gate.errors[0]?.path}: ${gate.errors[0]?.message}`,
      );
  }

  /*
    Its operations, as one manifest over WE's vocabulary and its own record types, under the
    namespace an install gives them — its id — so a call to a sibling resolves and one to another
    app's is not there to be reached. What they write counts towards what the person agrees to: the
    group their writes need, as a store action's would.
  */
  const operations = ownOperations;
  if (Object.keys(operations).length) {
    const own = Object.fromEntries(
      (bundle.recordTypes ?? []).flatMap((type) => Object.entries(type.manifest.entities)),
    );
    const lookup = ownLookup;
    const problems = validateOperations(
      { version: bundle.version, entities: own, operations },
      { namespace: bundle.id, external: deps.vocabulary, operations: lookup },
    );
    for (const problem of problems.slice(0, 3))
      refusals.push(`Its operations are not valid — ${problem.path}: ${problem.message}`);
    if (!problems.length)
      for (const definition of Object.values(operations))
        groups.add(operationSurface(effectSummary(definition, { operations: lookup })).group);
  }

  const needed = [...modules].sort();
  return {
    bundle,
    refusals,
    adds: {
      ...(bundle.app ? { app: bundle.app.meta?.name ?? bundle.name } : {}),
      spaceTemplates: spaceTemplatesIn.map((t) => t.meta?.name ?? t.id),
      views: viewsIn.map((t) => t.meta?.name ?? t.id),
      pages: (bundle.pages ?? []).map((t) => t.meta?.name ?? t.id),
      themes: bundleThemes(bundle).map((theme) => theme.name),
      recordTypes: recordNames,
      operations: Object.keys(operations).map((name) => `${bundle.id}.${name}`),
      workflows: (bundle.workflows ?? []).map((workflow) => workflow.name),
      ...(bundle.brand ? { brand: bundle.brand.name } : {}),
      ...(bundle.bootScreen ? { bootScreen: true } : {}),
      ...(bundle.base ? { base: true } : {}),
      ...(bundle.spaceGate ? { spaceGate: true } : {}),
      ...(bundle.spacePanel ? { spacePanel: true } : {}),
      ...(bundle.createSpace ? { createSpace: true } : {}),
    },
    capabilities: describeCapabilities([...groups]),
    groups: [...groups].sort(),
    modules: needed,
    blocked: [...blocked],
    modulesToTurnOn: needed
      .filter((id) => deps.hasModule(id) && !deps.moduleInstalled(id))
      .map((id) => ({ id, name: deps.moduleName(id) })),
    modulesNotInBuild: needed.filter((id) => !deps.hasModule(id)),
    ...(weApp.size
      ? {
          weOnly: `Needs WE: uses ${weApp.size} of WE's own app contract${weApp.size === 1 ? '' : 's'} (${[...weApp]
            .map((id) => id.slice('we://app/'.length))
            .sort()
            .join(', ')})`,
        }
      : {}),
  };
}

/** Every template a bundle carries, its app first. */
export function bundleTemplates(bundle: Bundle): Array<TemplateSchema & { id: string }> {
  return [...(bundle.app ? [bundle.app] : []), ...(bundle.templates ?? [])];
}

/** A bundle's sign-in screen as a template, so it is accepted and judged as one. */
export function bootScreenTemplate(bundle: Pick<Bundle, 'bootScreen' | 'name'>): TemplateSchema {
  return {
    ...(bundle.bootScreen as SchemaNode),
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: `${bundle.name} sign-in`, description: 'The sign-in screen', icon: 'sign-in', role: 'app' },
  };
}

/** A bundle's space gate as a template, so it is accepted and judged as one — an app's own chrome. */
export function spaceGateTemplate(bundle: Pick<Bundle, 'spaceGate' | 'name'>): TemplateSchema {
  return {
    ...(bundle.spaceGate as SchemaNode),
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: `${bundle.name} space gate`, description: 'A space not held', icon: 'door', role: 'app' },
  };
}

/** A bundle's space panel as a template, judged as one — an app's own chrome. */
export function spacePanelTemplate(bundle: Pick<Bundle, 'spacePanel' | 'name'>): TemplateSchema {
  return {
    ...(bundle.spacePanel as SchemaNode),
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: `${bundle.name} space panel`, description: "A space's settings", icon: 'gear', role: 'app' },
  };
}

/** A bundle's create-space dialog as a template, judged as one — an app's own chrome. */
export function createSpaceTemplate(bundle: Pick<Bundle, 'createSpace' | 'name'>): TemplateSchema {
  return {
    ...(bundle.createSpace as SchemaNode),
    schemaVersion: TEMPLATE_SCHEMA_VERSION,
    meta: { name: `${bundle.name} new space`, description: 'Making a new space', icon: 'plus', role: 'app' },
  };
}

/**
 * Whether a sign-in screen has a way to type a password: the host's field itself, or WE's sign-in
 * form placed as a part, which holds it. One of the two, or the screen is a sign-in nobody can use —
 * see `docs/architecture/protected-pieces.md`.
 */
export function placesCredentialField(tree: unknown): boolean {
  return placesNode(tree, 'CredentialField') || placesPart(tree, 'host.signIn.form');
}

/** Whether a `$part` placing this part appears anywhere in a tree. */
function placesPart(tree: unknown, id: string): boolean {
  if (Array.isArray(tree)) return tree.some((entry) => placesPart(entry, id));
  if (!tree || typeof tree !== 'object') return false;
  const node = tree as Record<string, unknown>;
  if (node.type === '$part' && (node.props as { id?: unknown } | undefined)?.id === id) return true;
  return Object.entries(node).some(([key, value]) => key !== 'meta' && placesPart(value, id));
}

/**
 * Whether a node of this type appears anywhere in a tree — through children, slots, routes, `$if`
 * branches and `$defs`, by looking in every value.
 *
 * Except `meta`, on purpose: what this answers is whether the screen itself has the field, and a
 * panel is the person's to close or never open, so a field placed only in one does not count.
 */
export function placesNode(tree: unknown, type: string): boolean {
  if (Array.isArray(tree)) return tree.some((entry) => placesNode(entry, type));
  if (!tree || typeof tree !== 'object') return false;
  const node = tree as Record<string, unknown>;
  if (node.type === type) return true;
  return Object.entries(node).some(([key, value]) => key !== 'meta' && placesNode(value, type));
}
