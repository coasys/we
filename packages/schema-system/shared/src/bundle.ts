/**
 * A bundle: an app as data — what a deployment ships in its seed or a person installs from a file.
 *
 * An app definition, in the plainest words: JSON that composes an experience out of what the host
 * already has. Its app (the chrome around every space), the space templates and sections it renders
 * with, a theme, the kinds of record it is about, and how it wants spaces shown. **It cannot bring
 * code.** A bundle names modules; it cannot ship one, and a module this build does not have is a part
 * of the app that stays empty.
 *
 * ## What is NOT in here, on purpose
 *
 * What a bundle needs and what it will be able to do. Both are worked out from its templates when it
 * is judged (`judgeBundle` in the app shell), never read from the file: a list an author writes is a
 * claim, a walk of what the templates actually reach is a fact, and an install screen must only ever
 * show facts.
 *
 * ## Versions
 *
 * `formatVersion` is this format's, and is what a reader checks before anything else; `version` is
 * the bundle's own, recorded against what it installed so a later version can be recognised as an
 * update to the same app rather than a second copy.
 *
 * Format 2 added `operations`, format 3 the slots an app's workflows count (`needsRoles`,
 * `needsParts`), and format 4 `assets` (files named by their hash rather than written out inline — see
 * `assets.ts`). A reader refuses a format it does not know rather than reading what it recognises, so a
 * host that predates operations refuses a bundle carrying them instead of installing the app without
 * its writes, one that predates slots refuses workflows naming them instead of installing them unwired
 * with nobody to wire them, and one that predates assets refuses a bundle whose pictures it could not
 * find. A writer stamps the lowest format that holds what it carries
 * ({@link bundleFormatVersionFor}), so a bundle with none of these stays readable by those hosts; this
 * build reads all four.
 */
import {
  bundleNamespace,
  classIri,
  type EntityManifest,
  isSlotRef,
  type OperationDefinition,
  operationIri,
  operationsSchema,
  type Policy,
  SLOT_NAME,
  validatePolicy,
  validateWorkflowDefinition,
  type WorkflowDefinition,
  workflowIri,
} from '@we/backend-shared';

import { assetProblems, type BundleAssets } from './assets';

/**
 * The namespace a bundle's own record types, workflows and operations are named under — what a second
 * bundle names explicitly to share the first's types rather than bring its own of the same names.
 */
export { bundleNamespace };
import type { Authorship } from './authorship';
import type { NameSources } from './contracts/recordTypes';
import type { ExampleScreen } from './example';
import { type SpaceStarter, STARTER_KEYS } from './spaceStarter';
import type { SchemaNode, TemplateSchema } from './types';

export const BUNDLE_FORMAT = 'we-bundle';
/** The newest bundle format this build reads and writes. */
export const BUNDLE_FORMAT_VERSION = 4;
/** Every bundle format this build reads. */
export const BUNDLE_FORMAT_VERSIONS: readonly BundleFormatVersion[] = [1, 2, 3, 4];
export type BundleFormatVersion = 1 | 2 | 3 | 4;

/** Whether a bundle declares slots, or its workflows count one. */
const carriesSlots = (bundle: Pick<Bundle, 'needsRoles' | 'needsParts' | 'workflows'>) =>
  Boolean(bundle.needsRoles?.length || bundle.needsParts?.length) ||
  (bundle.workflows ?? []).some((workflow) =>
    workflow.states.some((state) => state.requires?.some((r) => r.kind === 'approvals' && isSlotRef(r.from))),
  );

/**
 * The lowest format that holds what a bundle carries: 4 once it carries files, 3 once it declares slots
 * or its workflows count one, 2 once it declares operations, else 1.
 */
export function bundleFormatVersionFor(
  bundle: Pick<Bundle, 'operations' | 'needsRoles' | 'needsParts' | 'workflows' | 'assets'>,
): BundleFormatVersion {
  if (bundle.assets && Object.keys(bundle.assets).length) return 4;
  if (carriesSlots(bundle)) return 3;
  return bundle.operations && Object.keys(bundle.operations).length ? 2 : 1;
}

/** A bundle's theme: the parameter object a theme is, plus optional CSS. */
export interface BundleTheme {
  id: string;
  name: string;
  icon?: string;
  overrides: Record<string, unknown>;
  css?: string;
}

/**
 * What makes one app look like another: its name, its mark, and what its About page says.
 *
 * Read wherever the app names itself — the sidebar's header, the sign-in screen, the window title,
 * a toast saying a new version is available — in place of WE's own, while this bundle's app is the
 * one in use. A deployment that builds a bundle in is white-labelled by it; nothing in WE's own code
 * changes.
 *
 * The mark and wordmark are SVG source, drawn as images (`data:` URLs), so whatever is in them cannot
 * run — but `readBundle` still refuses one carrying script, event handlers or a reference to anywhere
 * outside the file, so a brand never looks like it does more than draw.
 */
export interface BundleBrand {
  /** The product's name, as a person reads it: "Coasys". */
  name: string;
  /** A square mark — an app icon, a favicon, the sidebar's header. SVG source. */
  mark?: string;
  /** The name drawn as type, where there is room. SVG source. */
  wordmark?: string;
  /** What the About page says, as Markdown. The host draws it on a page of its own. */
  about?: string;
  /**
   * The bundle's own page to open wherever the host offers "About" — by its id in `pages`. Wins
   * over `about` when both are given; `about` is then what a build that cannot open pages shows.
   */
  aboutPage?: string;
  /** What the app calls some of the host's own things, where its people know them by another name. */
  words?: BrandWords;
}

/**
 * The host's own things an app may name for itself. Each is drawn in place of the host's word for it;
 * one left out keeps the host's.
 */
export interface BrandWords {
  /** How it works: the area of a space's panel that shows its record types, flows and templates. */
  how?: string;
  /** A record, as a sentence starts with one: "Record name". Coasys says "Shape". */
  record?: string;
  /** Records, as a list's heading names them: "Records". Coasys says "Shapes". */
  records?: string;
  /** A record type, as a sentence names one: "New record type". Coasys says "shape type". */
  recordType?: string;
  /** Record types, as a list's heading names them: "Record types". Coasys says "Shape types". */
  recordTypes?: string;
}

/** The names {@link BrandWords} holds, for a reader that checks a brand. */
export const BRAND_WORDS = ['how', 'record', 'records', 'recordType', 'recordTypes'] as const satisfies ReadonlyArray<
  keyof BrandWords
>;

/** A kind of record the app is about, as the model wizard would save it: one entity, by name. */
export interface BundleRecordType {
  name: string;
  icon?: string;
  description?: string;
  manifest: EntityManifest;
}

/**
 * A workflow the app's records move through, in the shape `WorkflowPort.install` takes. Who counts
 * toward a move may be one of the app's slots (`{ "slot": "reviewer" }`), which each space wires to
 * its own role or kind of involvement when it is set up for the app.
 */
export type BundleWorkflow = WorkflowDefinition;

/** The IRI a bundle's record type is installed under: its manifest's namespace, else the bundle's. */
export function bundleTypeIri(bundleId: string, type: Pick<BundleRecordType, 'name' | 'manifest'>): string {
  return classIri(type.manifest, type.name, { fallback: bundleNamespace(bundleId) });
}

/**
 * What the names a bundle declares mean: each record type at {@link bundleTypeIri}, each workflow and
 * operation under the bundle's namespace. An operation is keyed as its templates call it, by the
 * bundle's id (`<id>.<name>`). These are what the bundle satisfies in its templates' `meta.requires`.
 */
export function bundleNameSources(
  bundle: Pick<Bundle, 'id' | 'recordTypes' | 'workflows' | 'operations'>,
): NameSources {
  const namespace = bundleNamespace(bundle.id);
  return {
    recordTypes: Object.fromEntries(
      (bundle.recordTypes ?? []).map((type) => [type.name, bundleTypeIri(bundle.id, type)]),
    ),
    workflows: Object.fromEntries((bundle.workflows ?? []).map((w) => [w.name, workflowIri(namespace, w.name)])),
    operations: Object.fromEntries(
      Object.keys(bundle.operations ?? {}).map((name) => [`${bundle.id}.${name}`, operationIri(namespace, name)]),
    ),
  };
}

/**
 * A slot the app's workflows count, which each space fills with something of its own: a role (for
 * `needsRoles`) or a kind of involvement (for `needsParts`). An app cannot know what a community calls
 * its positions, so it names what it needs here, with a line saying what it is for, and a workflow
 * names the slot. Slots are the app's own: two apps' `reviewer` never collide.
 */
export interface BundleSlot {
  /** Lowercase letters, digits and `-`: `reviewer`. Unique among the app's slots, roles and parts alike. */
  slot: string;
  /** What filling it means, as the people wiring it read it: "Approves finished work." */
  hint: string;
}

/**
 * How spaces are shown in the app.
 *
 * `ours` — the bundle's space template renders every space (the right answer for a focused app such as
 * a field guide). `default` — it renders the spaces that name no template of their own, and a space
 * started from another keeps it (an app people make many kinds of space in). `theirs` — each space
 * keeps the template it chose, and the bundle's are offered beside them. `template` names the bundle's
 * space template meant by `ours` and `default`, by its id in the bundle.
 */
export interface BundleDisplay {
  spaces: 'ours' | 'theirs' | 'default';
  template?: string;
}

export interface Bundle {
  format: typeof BUNDLE_FORMAT;
  formatVersion: BundleFormatVersion;
  /** Stable and lowercase — what an install is recognised by, and the prefix its pieces install under. */
  id: string;
  version: string;
  name: string;
  description: string;
  icon: string;
  /** Who says they made it. A claim: a file attests nothing, and an install screen says so. */
  author?: { name?: string; did?: string };
  /**
   * What a host can check about who made it: a hash of the rest of the file and its author's
   * signature over that hash. Optional, and additive to every format: a host that does not read it
   * installs the bundle as unverified. See `authorship.ts`.
   */
  authorship?: Authorship;
  /** The chrome around every space: a template with `meta.role: 'app'`. */
  app?: TemplateSchema & { id: string };
  /** Space templates (no role) and sections (`meta.role: 'view'`). */
  templates?: Array<TemplateSchema & { id: string }>;
  /**
   * Pages of the app's own (`meta.role: 'page'`): its About page, a guide, anything it wants to say
   * that is not about a space. Each opens above everything, as the host's settings do, at
   * `shell.openView('<bundle id>--<page id>')`, and routes inside itself like any template.
   * Judged at the chrome tier, as the app is, and never drawn in safe mode.
   */
  pages?: Array<TemplateSchema & { id: string }>;
  /** One theme. A bundle offering several lists them in `themes` instead. */
  theme?: BundleTheme;
  /**
   * The themes the app offers, its default first. A template names the ones it is designed for in
   * `meta.themeIds`, by their ids here.
   */
  themes?: BundleTheme[];
  recordTypes?: BundleRecordType[];
  /**
   * The app's declared operations, by bare name — the compound writes its templates invoke. Namespaced
   * by the bundle's id when installed (`<bundle id>.<name>`), and judged against WE's vocabulary and
   * the bundle's own record types. Needs format 2.
   */
  operations?: Record<string, OperationDefinition>;
  /**
   * The workflows the app's records move through, in the shape `WorkflowPort.install` takes. Like
   * record types they are the space's, installed when a space is set up for the app, after the
   * record types they are about.
   */
  workflows?: BundleWorkflow[];
  /**
   * The role slots its workflows count: positions a space fills with one of its roles — the people
   * holding it count. Needs format 3.
   */
  needsRoles?: BundleSlot[];
  /**
   * The part slots its workflows count: a part a person holds in one record, which a space fills with
   * one of its kinds of involvement — the people holding it in the record being moved count. Needs
   * format 3.
   */
  needsParts?: BundleSlot[];
  /**
   * A space's own rules, as they were where they were kept: who may do what. Put into a space only
   * after asking, as every change to a space's rules is, and with any role it names that the space
   * lacks made first. A bundle bringing only this — or only `recordTypes`, or only `workflows` — is
   * one thing kept from a space in somebody's library, to put into another.
   */
  policy?: Policy;
  display?: BundleDisplay;
  /** The app's name, mark and About page. Absent, the app goes by WE's. */
  brand?: BundleBrand;
  /**
   * The sign-in screen, in place of WE's: any layout, drawn before anybody is signed in. It must
   * place the host's `CredentialField` — the one piece of it the app does not own — and is judged at
   * the chrome tier, as the app is. See `docs/architecture/protected-pieces.md`.
   */
  bootScreen?: SchemaNode;
  /**
   * The app before a session (`meta.role: 'base'`): what the deployment draws before any backend is
   * connected — the first run, the phone joining an identity, the choice of where to connect, the
   * offline state, and the identity's devices and security read without a session. Drawn by the base
   * host against `baseStore` alone, at the tier of a screen with no session (`BASE_TIER`), and only for a bundle the seed builds in: an
   * installed bundle is installed into a session, which by then exists. Every secret step it starts
   * opens the host's own identity window; it never collects a word or a key itself.
   */
  base?: TemplateSchema & { id: string };
  /**
   * What the app draws at a space's address while the space cannot be drawn — one this person has
   * not joined, or a dataset another app made that is not a WE space yet — in place of WE's. Drawn
   * as the app is, with what the install granted it; it places WE's own parts for the two cases
   * (`host.spaceGate.join`, `host.spaceGate.initialize`) to keep the steps that do the work, and
   * reads `spaceStore.spaceGate` to tell them apart. See `docs/architecture/apps-as-data.md`.
   */
  spaceGate?: SchemaNode;
  /**
   * The panel a space's settings open in, in place of WE's: what the gear beside a space shows. Drawn
   * as the app is, with what the install granted it. It can place WE's own panels as parts — today's
   * tabbed settings (`host.spacePanel.settings`) — and keep their controls, which draw with WE's
   * grants. Absent, the app gets WE's panel. See `docs/architecture/apps-as-data.md`.
   */
  spacePanel?: SchemaNode;
  /**
   * The dialog a new space is made in, in place of WE's: drawn while somebody is making a space, as
   * the app is, with what the install granted it. It can place WE's own as a part — the single form
   * with every setting on one sheet (`host.createSpace.form`). Absent, the app gets WE's dialog. See
   * `docs/architecture/apps-as-data.md`.
   */
  createSpace?: SchemaNode;
  /**
   * What a space made while in this app can start with, its first chosen unless somebody changes it —
   * in the shape a seed's `spaceStarters` take. `defaultTemplateId` and `defaultThemeId` may name the
   * bundle's own pieces by their ids here. An installed bundle's are offered beside the
   * deployment's, never as the default; see `spaceStarter.ts`.
   */
  starters?: SpaceStarter[];
  /**
   * The files the bundle refers to (`asset:sha256-…`), by the hash of each, with its type and size —
   * and its bytes, in a file somebody shares. A reader resolves each reference to where the bytes are;
   * see `assets.ts`. Needs format 4.
   */
  assets?: BundleAssets;
  /**
   * Pictures of what it draws, page by page, as an example's are: what a card offering it shows.
   * Each `src` a file reference listed in `assets`. A built-in bundle's are not in its file: the
   * app's build reads them from `bundles/<id>/` and adds them, as an example's.
   */
  screens?: ExampleScreen[];
}

/** Every theme a bundle brings, whichever of `theme` and `themes` it used. */
export function bundleThemes(bundle: Pick<Bundle, 'theme' | 'themes'>): BundleTheme[] {
  return bundle.themes ?? (bundle.theme ? [bundle.theme] : []);
}

/**
 * Why an SVG cannot be a brand's mark, or null when it can.
 *
 * It is drawn as an image, where nothing in it can run or load, so this is not what keeps anybody
 * safe; it keeps a brand honest. An `<svg>` root, and nothing that would mean something somewhere
 * else: no script, no event handler, no `javascript:`, no foreign HTML, and no reference to a file
 * or address outside itself (an `#id` or a `data:` URL is fine).
 */
export function svgProblem(svg: string): string | null {
  if (!/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(svg))
    return 'is not SVG (it must start with <svg>)';
  if (/<script[\s/>]/i.test(svg)) return 'contains a script';
  if (/<foreignObject[\s/>]/i.test(svg)) return 'contains foreign HTML';
  if (/\son[a-z]+\s*=/i.test(svg)) return 'contains an event handler';
  if (/javascript:/i.test(svg)) return 'contains a javascript: URL';
  for (const match of svg.matchAll(/(?:href|src)\s*=\s*["']([^"']*)["']|url\(\s*["']?([^"')]*)/gi)) {
    const ref = (match[1] ?? match[2] ?? '').trim();
    if (ref && !ref.startsWith('#') && !ref.startsWith('data:')) return `refers to something outside itself (${ref})`;
  }
  return null;
}

/** Why a file is not a bundle this build can read, each with where in it. */
export interface BundleProblem {
  path: string;
  message: string;
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ENTITY_NAME = /^[A-Z][A-Za-z0-9]*$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Read a decoded file as a bundle: the shape checked, nothing in it trusted.
 *
 * Structural only — whether each template is a template the renderer accepts, and what each reaches,
 * is judged in the app shell, which knows the component registry and the store surface. This answers
 * whether the file is a bundle at all, and finds the mistakes an author makes by hand: a duplicated
 * id, a display naming a template the bundle does not have, a record type whose manifest defines
 * something else.
 */
export function readBundle(
  input: unknown,
  options: {
    /**
     * The bundle is one this deployment ships, whose files it serves beside it. Otherwise every file
     * the bundle refers to must carry its bytes: a file from anywhere else has nowhere else to find them.
     */
    servedAssets?: boolean;
  } = {},
): { bundle: Bundle; problems: [] } | { bundle: null; problems: BundleProblem[] } {
  const problems: BundleProblem[] = [];
  const problem = (path: string, message: string) => problems.push({ path, message });

  if (!isObject(input)) return { bundle: null, problems: [{ path: '', message: 'Not a bundle: expected an object' }] };
  if (input.format !== BUNDLE_FORMAT)
    return {
      bundle: null,
      problems: [{ path: 'format', message: `Not a bundle: expected format "${BUNDLE_FORMAT}"` }],
    };
  if (!BUNDLE_FORMAT_VERSIONS.includes(input.formatVersion as BundleFormatVersion))
    return {
      bundle: null,
      problems: [
        {
          path: 'formatVersion',
          message: `Made for bundle format ${String(input.formatVersion)}; this build reads formats ${BUNDLE_FORMAT_VERSIONS.slice(0, -1).join(', ')} and ${BUNDLE_FORMAT_VERSIONS.at(-1)}`,
        },
      ],
    };

  if (typeof input.id !== 'string' || !ID.test(input.id))
    problem('id', 'Needs an id of lowercase letters, digits and single dashes');
  for (const key of ['version', 'name'] as const) {
    if (typeof input[key] !== 'string' || !input[key].trim()) problem(key, `Needs a ${key}`);
  }
  for (const key of ['description', 'icon'] as const) {
    if (input[key] !== undefined && typeof input[key] !== 'string') problem(key, `${key} must be text`);
  }
  if (input.author !== undefined && !isObject(input.author)) problem('author', 'author must be an object');
  // Only its shape: whether it checks is the install's question (`checkAuthorship`), and a signature
  // that fails installs the bundle as unverified rather than refusing it.
  if (input.authorship !== undefined && !isObject(input.authorship))
    problem('authorship', 'authorship must be an object');

  const ids = new Set<string>();
  const checkTemplate = (value: unknown, path: string, role: 'app' | 'page' | 'base' | 'any') => {
    if (!isObject(value)) return problem(path, 'Not a template');
    const id = value.id;
    if (typeof id !== 'string' || !ID.test(id))
      problem(`${path}.id`, 'Needs an id of lowercase letters, digits and single dashes');
    else if (ids.has(id)) problem(`${path}.id`, `"${id}" is used twice`);
    else ids.add(id);
    const meta = value.meta;
    if (!isObject(meta)) return problem(`${path}.meta`, 'A template needs meta');
    if (role === 'app' && meta.role !== 'app') problem(`${path}.meta.role`, 'The app must have role "app"');
    if (role === 'page' && meta.role !== 'page') problem(`${path}.meta.role`, 'A page must have role "page"');
    if (role === 'base' && meta.role !== 'base')
      problem(`${path}.meta.role`, 'The app before a session must have role "base"');
    if (role !== 'base' && meta.role === 'base')
      problem(`${path}.meta.role`, 'The app before a session goes in "base", nowhere else');
    if (role === 'any' && meta.role === 'app')
      problem(`${path}.meta.role`, 'An app goes in "app", not among the templates');
    if (role === 'any' && meta.role === 'page')
      problem(`${path}.meta.role`, 'A page goes in "pages", not among the templates');
  };

  if (input.app !== undefined) checkTemplate(input.app, 'app', 'app');
  if (input.base !== undefined) checkTemplate(input.base, 'base', 'base');
  if (input.templates !== undefined) {
    if (!Array.isArray(input.templates)) problem('templates', 'templates must be a list');
    else input.templates.forEach((template, index) => checkTemplate(template, `templates.${index}`, 'any'));
  }
  const pageIds = new Set<string>();
  if (input.pages !== undefined) {
    if (!Array.isArray(input.pages)) problem('pages', 'pages must be a list');
    else
      input.pages.forEach((page, index) => {
        checkTemplate(page, `pages.${index}`, 'page');
        if (isObject(page) && typeof page.id === 'string') pageIds.add(page.id);
      });
  }

  const themeIds = new Set<string>();
  const checkTheme = (theme: unknown, path: string) => {
    if (!isObject(theme)) return problem(path, 'Not a theme');
    if (typeof theme.id !== 'string' || !ID.test(theme.id))
      problem(`${path}.id`, 'Needs an id of lowercase letters, digits and single dashes');
    else if (themeIds.has(theme.id)) problem(`${path}.id`, `"${theme.id}" is used twice`);
    else themeIds.add(theme.id);
    if (typeof theme.name !== 'string' || !theme.name) problem(`${path}.name`, 'Needs a name');
    if (!isObject(theme.overrides)) problem(`${path}.overrides`, 'Needs its overrides');
    if (theme.css !== undefined && typeof theme.css !== 'string') problem(`${path}.css`, 'css must be text');
  };
  if (input.theme !== undefined && input.themes !== undefined)
    problem('themes', 'A bundle lists its themes in "themes" or brings one in "theme", not both');
  if (input.theme !== undefined) checkTheme(input.theme, 'theme');
  if (input.themes !== undefined) {
    if (!Array.isArray(input.themes)) problem('themes', 'themes must be a list');
    else input.themes.forEach((theme, index) => checkTheme(theme, `themes.${index}`));
  }

  if (input.brand !== undefined) {
    const brand = input.brand;
    if (!isObject(brand)) problem('brand', 'Not a brand');
    else {
      if (typeof brand.name !== 'string' || !brand.name.trim()) problem('brand.name', 'Needs the name the app goes by');
      for (const key of ['mark', 'wordmark'] as const) {
        if (brand[key] === undefined) continue;
        if (typeof brand[key] !== 'string') problem(`brand.${key}`, `${key} must be SVG source`);
        else {
          const why = svgProblem(brand[key]);
          if (why) problem(`brand.${key}`, `The ${key} ${why}`);
        }
      }
      if (brand.about !== undefined && typeof brand.about !== 'string') problem('brand.about', 'about must be text');
      if (brand.aboutPage !== undefined && !(typeof brand.aboutPage === 'string' && pageIds.has(brand.aboutPage)))
        problem('brand.aboutPage', `Names ${JSON.stringify(brand.aboutPage)}, which is not one of this bundle's pages`);
      if (brand.words !== undefined) {
        if (!isObject(brand.words)) problem('brand.words', 'words must name the host’s things the app calls otherwise');
        else
          for (const [key, word] of Object.entries(brand.words)) {
            if (!(BRAND_WORDS as readonly string[]).includes(key))
              problem(`brand.words.${key}`, `Not one of the host’s words an app can name: ${BRAND_WORDS.join(', ')}`);
            else if (typeof word !== 'string' || !word.trim()) problem(`brand.words.${key}`, 'A word must be text');
          }
      }
    }
  }

  if (input.bootScreen !== undefined && (!isObject(input.bootScreen) || typeof input.bootScreen.type !== 'string'))
    problem('bootScreen', 'The sign-in screen must be a template node');

  if (input.spaceGate !== undefined && (!isObject(input.spaceGate) || typeof input.spaceGate.type !== 'string'))
    problem('spaceGate', 'The space gate must be a template node');

  if (input.spacePanel !== undefined && (!isObject(input.spacePanel) || typeof input.spacePanel.type !== 'string'))
    problem('spacePanel', 'The space panel must be a template node');

  if (input.createSpace !== undefined && (!isObject(input.createSpace) || typeof input.createSpace.type !== 'string'))
    problem('createSpace', 'The create-space dialog must be a template node');

  if (input.starters !== undefined) {
    if (!Array.isArray(input.starters))
      problem('starters', 'starters must be a list, the first being the one that applies');
    else {
      const starterIds = new Set<string>();
      input.starters.forEach((starter, index) => {
        const path = `starters.${index}`;
        if (!isObject(starter)) return problem(path, 'Not a space starter');
        if (typeof starter.id !== 'string' || !starter.id) problem(`${path}.id`, 'Needs an id');
        else if (starterIds.has(starter.id)) problem(`${path}.id`, `"${starter.id}" is used twice`);
        else starterIds.add(starter.id);
        for (const key of Object.keys(starter)) {
          if (!STARTER_KEYS.has(key))
            problem(`${path}.${key}`, `Not part of a starter (${[...STARTER_KEYS].join(', ')})`);
        }
        for (const key of ['settings', 'landmarks'] as const) {
          if (starter[key] !== undefined && !isObject(starter[key]))
            problem(`${path}.${key}`, `${key} must be an object`);
        }
        if (starter.records !== undefined && !Array.isArray(starter.records))
          problem(`${path}.records`, 'records must be a list');
        if (
          starter.kits !== undefined &&
          !(Array.isArray(starter.kits) && starter.kits.every((k) => typeof k === 'string'))
        )
          problem(`${path}.kits`, 'kits must be a list of bundle ids');
      });
    }
  }

  if (input.recordTypes !== undefined) {
    if (!Array.isArray(input.recordTypes)) problem('recordTypes', 'recordTypes must be a list');
    else {
      const names = new Set<string>();
      input.recordTypes.forEach((type, index) => {
        const path = `recordTypes.${index}`;
        if (!isObject(type)) return problem(path, 'Not a record type');
        const name = type.name;
        if (typeof name !== 'string' || !ENTITY_NAME.test(name))
          return problem(`${path}.name`, 'Needs a name in PascalCase');
        if (names.has(name)) problem(`${path}.name`, `"${name}" is defined twice`);
        names.add(name);
        const manifest = type.manifest;
        if (!isObject(manifest) || !isObject(manifest.entities))
          return problem(`${path}.manifest`, 'Needs a manifest with its entities');
        const defined = Object.keys(manifest.entities);
        if (defined.length !== 1 || defined[0] !== name)
          problem(
            `${path}.manifest`,
            `Must define exactly one entity, "${name}" — it defines ${defined.join(', ') || 'none'}`,
          );
      });
    }
  }

  if (input.operations !== undefined) {
    // A format-1 reader would drop them without a word, so a file claiming format 1 cannot carry them.
    if (input.formatVersion === 1) problem('operations', 'Operations need bundle format 2');
    const parsed = operationsSchema.safeParse(input.operations);
    if (!parsed.success)
      for (const issue of parsed.error.issues) problem(['operations', ...issue.path].join('.'), issue.message);
  }

  // Files: every reference listed, every listing a file a bundle may carry. A format-2 reader would
  // install the references as they are, drawing nothing, so a file claiming an older format cannot.
  for (const issue of assetProblems(input, { bytesInFile: !options.servedAssets })) problems.push(issue);
  if (input.assets !== undefined && input.formatVersion !== 4) problem('assets', 'Files need bundle format 4');

  if (input.workflows !== undefined) {
    if (!Array.isArray(input.workflows)) problem('workflows', 'workflows must be a list');
    else {
      const names = new Set<string>();
      input.workflows.forEach((workflow, index) => {
        const path = `workflows.${index}`;
        if (
          !isObject(workflow) ||
          typeof workflow.name !== 'string' ||
          !Array.isArray(workflow.entities) ||
          !Array.isArray(workflow.states) ||
          !Array.isArray(workflow.transitions)
        )
          return problem(path, 'Not a workflow: needs a name, its entities, its states and its transitions');
        if (names.has(workflow.name)) problem(`${path}.name`, `"${workflow.name}" is defined twice`);
        names.add(workflow.name);
        for (const message of validateWorkflowDefinition(workflow as unknown as WorkflowDefinition))
          problem(path, message);
      });
    }
  }

  // The slots it declares, and every slot its workflows count declared among them.
  const slots = new Set<string>();
  for (const key of ['needsRoles', 'needsParts'] as const) {
    const declared = input[key];
    if (declared === undefined) continue;
    if (input.formatVersion === 1 || input.formatVersion === 2) problem(key, 'Slots need bundle format 3');
    if (!Array.isArray(declared)) {
      problem(key, `${key} must be a list`);
      continue;
    }
    declared.forEach((entry, index) => {
      const path = `${key}.${index}`;
      if (!isObject(entry) || typeof entry.slot !== 'string' || !SLOT_NAME.test(entry.slot))
        return problem(`${path}.slot`, 'A slot is named with lowercase letters, digits and "-"');
      if (typeof entry.hint !== 'string' || !entry.hint.trim())
        problem(`${path}.hint`, `Say what filling "${entry.slot}" means, for whoever wires it`);
      if (slots.has(entry.slot)) problem(`${path}.slot`, `"${entry.slot}" is declared twice`);
      slots.add(entry.slot);
    });
  }
  if (Array.isArray(input.workflows)) {
    input.workflows.forEach((workflow, index) => {
      if (!isObject(workflow) || !Array.isArray(workflow.states)) return;
      (workflow.states as unknown[]).forEach((state, at) => {
        const requires = isObject(state) && Array.isArray(state.requires) ? (state.requires as unknown[]) : [];
        for (const requirement of requires) {
          const from = isObject(requirement) ? requirement.from : undefined;
          if (!isObject(from) || typeof from.slot !== 'string') continue;
          if (input.formatVersion === 1 || input.formatVersion === 2)
            problem(`workflows.${index}.states.${at}`, 'Counting a slot needs bundle format 3');
          if (!slots.has(from.slot))
            problem(
              `workflows.${index}.states.${at}`,
              `Counts the slot "${from.slot}", which the bundle does not declare in needsRoles or needsParts`,
            );
        }
      });
    });
  }

  if (input.display !== undefined) {
    const display = input.display;
    if (!isObject(display) || !['ours', 'theirs', 'default'].includes(display.spaces as string))
      problem('display.spaces', 'Must be "ours", "theirs" or "default"');
    else if (display.template !== undefined) {
      const shells = ((input.templates as unknown[]) ?? []).filter(
        (t) => isObject(t) && isObject(t.meta) && t.meta.role !== 'view',
      ) as Array<{ id?: unknown }>;
      if (!shells.some((t) => t.id === display.template))
        problem(
          'display.template',
          `Names ${JSON.stringify(display.template)}, which is not one of this bundle's space templates`,
        );
    } else if (display.spaces !== 'theirs') {
      problem(
        'display.template',
        `Showing spaces "${String(display.spaces)}" needs the space template to show them with`,
      );
    }
  }

  if (input.policy !== undefined) {
    const rules = input.policy;
    if (!isObject(rules) || !Array.isArray(rules.permissions) || typeof rules.format !== 'number')
      problem('policy', 'policy must be a space’s rules: a format and a list of permissions');
    else for (const issue of validatePolicy(rules as unknown as Policy)) problem('policy', issue);
  }

  // One kind of record, one flow or one space's rules is enough: what somebody kept to use again.
  const list = (value: unknown) => Array.isArray(value) && value.length > 0;
  if (
    input.app === undefined &&
    !list(input.templates) &&
    !list(input.pages) &&
    input.theme === undefined &&
    !list(input.themes) &&
    !list(input.recordTypes) &&
    !list(input.workflows) &&
    input.policy === undefined
  )
    problem(
      '',
      'A bundle with nothing in it — no app, templates, pages, theme, kinds of record, workflows or rules — has nothing to install',
    );

  return problems.length ? { bundle: null, problems } : { bundle: input as unknown as Bundle, problems: [] };
}

/**
 * The id a piece of a bundle is installed under: the bundle's id, two dashes, the piece's own.
 *
 * So a second install of the same bundle lands on the same records — an update, not a copy — and
 * nothing a bundle brings can take the id of a built-in or of somebody's own template. Two dashes
 * because an id never contains them (`readBundle` refuses it), so the split is unambiguous.
 */
export function bundlePieceId(bundleId: string, pieceId: string): string {
  return `${bundleId}--${pieceId}`;
}
