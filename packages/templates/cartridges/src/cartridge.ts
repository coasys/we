/**
 * What a cartridge is, for this spike: a whole app as data.
 *
 * Not a product format. This is the hand-built shape the spike uses to find out what a cartridge
 * needs, before any install flow, consent screen or file format is designed around it. Everything in
 * one is something the host already understands as data:
 *
 * - a **space template** (chrome, routes, the `$views` outlet),
 * - **views** (`meta.role: 'view'`), installed as the space's own `Template` records, which is how
 *   a runtime-installed view already arrives,
 * - a **theme**: the parameter object a theme is,
 * - **shapes**: the kinds of record the app is about, in the format the model wizard writes,
 * - the **modules** it needs the host to have (it cannot bring any),
 * - and **sample content**, so it can be judged with something in it.
 *
 * The ceiling it lives under: a cartridge cannot bring new code. It composes what the host has.
 */
import {
  type Bundle,
  BUNDLE_FORMAT,
  type BundleBrand,
  bundleFormatVersionFor,
  bundleNameSources,
  type BundleRecordType,
  type BundleTheme,
  type BundleWorkflow,
  contextData,
  hostNames,
  mergeNameSources,
  type SchemaNode,
  type SpaceStarter,
  type TemplateMeta,
  type TemplateSchema,
  withRequiredNames,
  withRequirement,
  withSampleDates,
} from '@we/schema-shared';
import type {
  Fixture,
  FixtureAgent,
  FixtureRecord,
  FixtureRun,
  FixtureShape,
  FixtureSignalType,
  FixtureTheme,
} from '@we/template-fixtures';

export interface Cartridge {
  id: string;
  name: string;
  description: string;
  /** The chrome around every space, when the app brings its own rather than WE's. */
  app?: TemplateSchema & { id: string };
  spaceTemplate: TemplateSchema & { id: string };
  views: Array<TemplateSchema & { id: string }>;
  theme: FixtureTheme;
  /** More themes the app offers beside `theme`, which stays its default. */
  themes?: BundleTheme[];
  /** Pages of the app's own (`meta.role: 'page'`) — its About page, a guide. */
  pages?: Array<TemplateSchema & { id: string }>;
  /** What the app calls itself — its name, mark and About page — when it is not WE. */
  brand?: BundleBrand;
  /** Its own sign-in screen, around the host's password field. */
  bootScreen?: SchemaNode;
  /** The panel a space's settings open in, in place of WE's. */
  spacePanel?: SchemaNode;
  /** The dialog a new space is made in, in place of WE's. */
  createSpace?: SchemaNode;
  /**
   * The app before a session (`meta.role: 'base'`): the first run, the connection choice and the
   * offline state, drawn by the base host against `baseStore` before any backend is connected.
   */
  base?: TemplateSchema & { id: string };
  shapes: FixtureShape[];
  /** The workflows the app's records move through, installed with its shapes when a space is set up. */
  workflows?: BundleWorkflow[];
  /** Modules the host must have. A cartridge names them; it cannot ship one. */
  modules: string[];
  /**
   * How the app shows spaces: its own shell for every space (`ours`), for each space naming none of its
   * own (`default`), or each space's own (`theirs`).
   */
  display: 'ours' | 'theirs' | 'default';
  /**
   * What a space made in the app starts with, its first being the one that applies. Names the
   * cartridge's template and theme by their ids in the bundle (`space`, `glow`).
   */
  starters?: SpaceStarter[];
  sample: {
    space: Fixture['space'];
    agents: FixtureAgent[];
    /** The reactions the sample's signals are instances of — the space's own vocabulary. */
    signalTypes?: FixtureSignalType[];
    records: FixtureRecord[];
    /** Where the sample's records stand in the cartridge's {@link Cartridge.workflows}. */
    runs?: FixtureRun[];
    /** Where a preview should land. */
    route: string;
  };
}

/**
 * The cartridge as a fixture: installed into a preview space the way the real app would hold it after
 * an install — the shell and sections as the space's `Template` records, the theme as its `Theme`,
 * the shapes as its `Shape` records — plus the sample content.
 */
export function toFixture(cartridge: Cartridge): Fixture {
  return {
    id: cartridge.id,
    templateId: cartridge.spaceTemplate.id,
    // Set up for the cartridge's own bundle, as a space started in it is.
    space: {
      bundles: [cartridge.id],
      ...cartridge.sample.space,
      enabledViews: cartridge.views.map((section) => section.id),
    },
    agents: cartridge.sample.agents,
    signalTypes: cartridge.sample.signalTypes,
    content: [],
    shapes: cartridge.shapes,
    // Written from the day it is opened on: see `withSampleDates`.
    records: withSampleDates(cartridge.sample.records),
    templates: [cartridge.spaceTemplate, ...cartridge.views] as Fixture['templates'],
    theme: cartridge.theme,
    modules: cartridge.modules,
    route: cartridge.sample.route,
    ...(cartridge.workflows?.length ? { workflows: cartridge.workflows } : {}),
    ...(cartridge.sample.runs?.length ? { runs: cartridge.sample.runs } : {}),
  };
}

/**
 * A shape, written as `draftToManifest` writes one: an entity extending `WeNode`, typed and with
 * every member under its own predicate, so it is indistinguishable from one a community made in the
 * model wizard.
 */
export function shape(
  name: string,
  options: {
    /** What people call the type, when its class name is not the word (`display.label`). */
    label?: string;
    icon: string;
    description: string;
    hint?: string;
    title?: string;
    summary?: string;
    /** A model may mint records of this class from a call. */
    extractable?: boolean;
    /** A member that sets its own `predicate` keeps it; the others are minted under the namespace. */
    properties: Record<string, Record<string, unknown>>;
    relations?: Record<
      string,
      {
        target: string;
        cardinality: 'one' | 'many';
        predicate?: string;
        /** The targets are this record's parts: the one containment WE's trees follow. */
        containment?: boolean;
        ordered?: boolean;
        polymorphic?: boolean;
        interpretationHint?: string;
      }
    >;
    /** Records of this shape are never edited or deleted once written — see `EntitySchema.appendOnly`. */
    appendOnly?: boolean;
  },
): FixtureShape {
  const base = `we://shape/cartridge-${name.toLowerCase()}`;
  const snake = (member: string) => member.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  const withPredicate = <T extends Record<string, unknown>>(members: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(members).map(([member, spec]) => [
        member,
        // Containment has one predicate on every backend, which the manifest adds itself.
        spec.containment ? { ...spec } : { predicate: `${base}/${snake(member)}`, ...spec },
      ]),
    );
  return {
    name,
    icon: options.icon,
    description: options.description,
    manifest: {
      version: '1',
      entities: {
        [name]: {
          extends: 'WeNode',
          ...(options.hint ? { interpretationHint: options.hint } : {}),
          ...(options.extractable ? { extractable: true } : {}),
          ...(options.appendOnly ? { appendOnly: true } : {}),
          properties: withPredicate(options.properties),
          relations: withPredicate(options.relations ?? {}),
          ...(options.title || options.label
            ? {
                display: {
                  ...(options.label ? { label: options.label } : {}),
                  ...(options.title ? { title: options.title } : {}),
                  ...(options.summary ? { summary: options.summary } : {}),
                },
              }
            : {}),
        },
      },
    },
  };
}

/**
 * The cartridge as a bundle: what a deployment ships in its seed, or a person installs from a file.
 *
 * Section ids lose the cartridge's own prefix (`field-guide-species` becomes `species`), since an
 * install puts the bundle's id in front of every piece anyway. The modules a cartridge needs travel
 * as its shell's `meta.requires.modules` — the place a template says what it leans on — so an install
 * screen finds them by walking, as it finds everything else. The sample content stays behind: a
 * bundle installs an app, not somebody else's records.
 */
export function toBundle(cartridge: Cartridge, version = '1.0.0'): Bundle {
  return withNamesListed(bundleOf(cartridge, version));
}

/**
 * The bundle with every template's `meta.requires.recordTypes`, `workflows` and `operations` filled in
 * from its body: the bundle's own names at the IRIs it gives them, and WE's and the modules' at theirs.
 * A template lists everything it names, wherever it comes from, so a section that leaves the app still
 * says what it needs; the cartridge never writes the lists by hand.
 */
export function withNamesListed(bundle: Bundle): Bundle {
  const sources = mergeNameSources(bundleNameSources(bundle), hostNames(contextData));
  const fill = <T>(template: T): T => withRequiredNames(template, sources);
  return {
    ...bundle,
    ...(bundle.app ? { app: fill(bundle.app) } : {}),
    ...(bundle.templates ? { templates: bundle.templates.map(fill) } : {}),
    ...(bundle.pages ? { pages: bundle.pages.map(fill) } : {}),
    ...(bundle.base ? { base: fill(bundle.base) } : {}),
  };
}

function bundleOf(cartridge: Cartridge, version: string): Bundle {
  const piece = (id: string) => (id.startsWith(`${cartridge.id}-`) ? id.slice(cartridge.id.length + 1) : id);
  const shellId = piece(cartridge.spaceTemplate.id) === cartridge.id ? 'shell' : piece(cartridge.spaceTemplate.id);
  // What a cartridge names by a piece's own id has to follow that piece to the id it has in the bundle.
  const templateIds = new Map([
    [cartridge.spaceTemplate.id, shellId],
    ...cartridge.views.map((section): [string, string] => [section.id, piece(section.id)]),
  ]);
  const templateRef = <T>(named: T) => (typeof named === 'string' ? (templateIds.get(named) ?? named) : named);
  const cartridgeThemeIds = new Set([cartridge.theme, ...(cartridge.themes ?? [])].map((t) => t.id));
  const themeRef = <T>(named: T) => (typeof named === 'string' && cartridgeThemeIds.has(named) ? piece(named) : named);
  const { recordViews } = cartridge.spaceTemplate.meta;
  const starters = cartridge.starters?.map((starter) => {
    const { defaultTemplateId, defaultThemeId } = starter.settings ?? {};
    return {
      ...starter,
      ...(starter.settings
        ? {
            settings: {
              ...starter.settings,
              ...(defaultTemplateId ? { defaultTemplateId: templateRef(defaultTemplateId) } : {}),
              ...(defaultThemeId ? { defaultThemeId: themeRef(defaultThemeId) } : {}),
            },
          }
        : {}),
      ...(starter.template ? { template: templateRef(starter.template) } : {}),
    };
  });
  const shell = {
    ...cartridge.spaceTemplate,
    id: shellId,
    meta: {
      ...cartridge.spaceTemplate.meta,
      ...(recordViews
        ? { recordViews: Object.fromEntries(Object.entries(recordViews).map(([type, v]) => [type, templateRef(v)])) }
        : {}),
      requires: cartridge.modules.reduce<NonNullable<TemplateMeta['requires']>>(
        (requires, id) => withRequirement(requires, 'modules', id),
        cartridge.spaceTemplate.meta.requires ?? {},
      ),
    },
  };
  const theme = { ...cartridge.theme, id: piece(cartridge.theme.id) };
  const extra = (cartridge.themes ?? []).map((t) => ({ ...t, id: piece(t.id) }));
  // Every theme the app offers, its default first — what a template names in `meta.themeIds`.
  const themeIds = extra.length ? { themeIds: [theme.id, ...extra.map((t) => t.id)] } : {};
  // The app wears the cartridge's theme too: it is what stands in for the agent's default until they
  // choose one, so the chrome and the space it frames open in the same look.
  const app = cartridge.app
    ? {
        ...cartridge.app,
        id: piece(cartridge.app.id),
        meta: { ...cartridge.app.meta, themeId: theme.id, ...themeIds },
      }
    : undefined;
  return {
    format: BUNDLE_FORMAT,
    // A cartridge declares no operations, so it stays readable by a host that predates them.
    formatVersion: bundleFormatVersionFor({}),
    id: cartridge.id,
    version,
    name: cartridge.name,
    description: cartridge.description,
    icon: cartridge.spaceTemplate.meta.icon ?? 'app-window',
    author: { name: 'WE' },
    ...(app ? { app } : {}),
    templates: [
      { ...shell, meta: { ...shell.meta, themeId: theme.id, ...themeIds } },
      ...cartridge.views.map((section) => ({ ...section, id: piece(section.id) })),
    ],
    ...(cartridge.pages?.length ? { pages: cartridge.pages } : {}),
    ...(extra.length ? { themes: [theme, ...extra] } : { theme }),
    recordTypes: cartridge.shapes.map((shape) => ({
      name: shape.name,
      ...(shape.icon ? { icon: shape.icon } : {}),
      ...(shape.description ? { description: shape.description } : {}),
      manifest: shape.manifest as BundleRecordType['manifest'],
    })),
    ...(cartridge.workflows?.length ? { workflows: cartridge.workflows } : {}),
    display: cartridge.display === 'theirs' ? { spaces: 'theirs' } : { spaces: cartridge.display, template: shellId },
    ...(cartridge.brand ? { brand: cartridge.brand } : {}),
    ...(cartridge.bootScreen ? { bootScreen: cartridge.bootScreen } : {}),
    ...(cartridge.spacePanel ? { spacePanel: cartridge.spacePanel } : {}),
    ...(cartridge.createSpace ? { createSpace: cartridge.createSpace } : {}),
    // In the app's theme, as the app is: the screens before a session are the same app.
    ...(cartridge.base
      ? {
          base: {
            ...cartridge.base,
            id: piece(cartridge.base.id),
            meta: { ...cartridge.base.meta, themeId: theme.id },
          },
        }
      : {}),
    ...(starters?.length ? { starters } : {}),
  };
}
