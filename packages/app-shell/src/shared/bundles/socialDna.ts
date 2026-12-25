/**
 * The social DNAs a space can install — a registry, read by the create dialog and by a space's
 * settings alike, so neither names a kind of thing.
 *
 * An entry is one thing to install: a bundle's record types, workflows and sections, and the starter
 * the bundle brings (the records a new space begins with). Its name, description and icon are the
 * bundle's own, its includes line is counted from what it holds, and nothing filters the list by
 * what an entry holds. Today the entries are the bundles the seed builds in; a marketplace's would
 * join the list `socialDnaList` answers, as entries of the same shape, and nothing that reads the
 * list (the dialog, the settings) would change.
 *
 * A deployment's own `spaceStarters` (no bundle behind them) are entries too, when the app in use
 * does not bring a starter of its own: an app's kit takes the deployment's place rather than sitting
 * beside it, since a space made inside Coasys is meant to be a Coasys space.
 *
 * A design this agent installed is an entry too, after those and on the same condition as the
 * deployment's: never ticked by default, since what its starter writes is for everyone in the space,
 * and the install prompt names it and counts it before anybody can tick it. A space made with one ticked
 * gets copies of its template and theme, which the bundle store makes, so its starter's own names for
 * them are left out.
 */
import type { WorkflowDefinition } from '@we/backend-shared';
import type { BundleRecordType, SpaceStarter, TemplateSchema } from '@we/schema-shared';
import type { PaletteHue } from '@we/tokens';

import { nameHue } from '../kindHue';
import { stateLabelOf, workflowLabelOf } from '../workflowDraft';
import type { BundlePieces } from './bundlePieces';
import type { InstalledBundle } from './installedBundles';

export interface SocialDnaFacts {
  /** The app in use — its `source` says which bundle it came in, if any. */
  app: Pick<TemplateSchema, 'source'> | undefined;
  /** The bundles the seed builds in. */
  builtIn: readonly (Pick<
    BundlePieces,
    'bundleId' | 'name' | 'description' | 'starters' | 'recordTypes' | 'workflows'
  > &
    Partial<Pick<BundlePieces, 'icon' | 'views' | 'spaceTemplates' | 'themes' | 'screens'>>)[];
  /** The seed's own starters. */
  seed: readonly SpaceStarter[] | undefined;
  /** The designs this agent installed, from their install records. */
  installed?: readonly InstalledDesign[];
}

/** What an install record says that an entry needs. */
export type InstalledDesign = Pick<
  InstalledBundle,
  'id' | 'name' | 'icon' | 'description' | 'spaceTemplates' | 'starters' | 'recordTypes' | 'workflows'
> &
  Partial<Pick<InstalledBundle, 'views'>>;

/** One social DNA a space can install, as the create dialog and the space settings list it. */
export interface SocialDnaEntry {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** What it brings, counted from its records and shapes — "3 task states · 1 reaction · 2 record types". */
  includes: string;
  /** A picture of it, to show on its card: its first at a desktop's width (`Bundle.screens`). Empty where it has none. */
  picture: string;
  /**
   * Whether it gives a space what it looks like — a template of its own — and so is one of the
   * choices a space starts as, rather than a kit added to whatever it looks like. A space starts as
   * one at most: the dialog offers these as one choice and the rest as checkboxes.
   */
  startsAs: boolean;
  /**
   * What it brings, as numbers a card can show and a summary can add up: the views (sections) it
   * switches on, its record types and its flows. Zero where it brings none of a kind, as a deployment's
   * own starter does, whose words are in `includes`.
   */
  counts: { views: number; recordTypes: number; flows: number };
  /**
   * The palette hue it is drawn in — a card's cover, a tile's tint — taken from its id, so it is the
   * same on every device and needs nobody to choose it. A hue rather than a colour, so each theme
   * draws it in its own palette (see `kindHue`).
   */
  hue: PaletteHue;
  /** Where it comes from: built into this deployment, or a design this agent installed from a library. */
  origin: 'built-in' | 'installed';
  /**
   * Whether it is the bundle the app in use came in: what a space made inside that app starts as, so
   * the create dialog offers it first and picks it. False for every entry under an app of no bundle.
   */
  fromApp: boolean;
  /**
   * What it brings, for a person to read before choosing it: its look (the space template and theme,
   * when it gives a space one), its record types, its flows with their steps, and its views.
   */
  contents: SocialDnaContents;
  /** The kits that come with it, by id (its starter's `kits`): ticked beside it until somebody unticks them. */
  comesWith: string[];
}

/** What an entry brings, as a list of it can draw it. */
export interface SocialDnaContents {
  /** The kit's own name, where the entry is named for what a space starts as ("Discussions" in "Coasys"). */
  kit?: string;
  /** The space template it opens a space in, and its theme; absent for one that brings no look. */
  look?: { template: string; theme: string };
  /** Each in the hue a kind with no colour of its own is drawn in (`nameHue`). */
  recordTypes: { name: string; label: string; icon: string; description: string; hue: PaletteHue }[];
  /** Each step `start`, `mid` or `done`: where it sits on the way through. */
  flows: { name: string; label: string; steps: { label: string; tone: 'start' | 'mid' | 'done' }[] }[];
  views: { id: string; name: string }[];
}

/** An entry with what installing it does. A template never handles these: it reads `SocialDnaEntry`. */
export interface SocialDna extends SocialDnaEntry {
  /** The built-in bundle whose record types, workflows and sections a space is set up with. */
  bundleId?: string;
  /** The records, settings and policy a new space begins with. */
  starter?: SpaceStarter;
}

/** The part of an entry a template reads. */
export function socialDnaEntry({ bundleId: _bundleId, starter: _starter, ...entry }: SocialDna): SocialDnaEntry {
  return entry;
}

/**
 * Every social DNA a new space can install: the built-in bundles, in the seed's order, then the
 * deployment's own starters unless the app in use brings a starter of its own.
 */
export function socialDnaList(facts: SocialDnaFacts): SocialDna[] {
  const appBundleId = facts.app?.source?.bundle;
  const appBundle = appBundleId ? facts.builtIn.find((pieces) => pieces.bundleId === appBundleId) : undefined;
  const bundles = facts.builtIn.map((bundle): SocialDna => {
    // A bundle's starters are a list, the first being the one that applies.
    const starter = bundle.starters?.[0];
    const fromApp = bundle.bundleId === appBundleId;
    return {
      id: bundle.bundleId,
      // The app's own start is named for what a space starts as ("Coasys"), not for the kit that
      // brings it, which keeps its name wherever kits are listed.
      name: fromApp && starter?.name ? starter.name : bundle.name,
      description: bundle.description,
      icon: bundle.icon ?? 'package',
      picture: (bundle.screens ?? []).find((screen) => screen.device === 'desktop')?.src ?? '',
      includes: [
        starter ? starterIncludes(starter) : '',
        appIncludes(bundle.recordTypes.length, bundle.workflows.length),
      ]
        .filter(Boolean)
        .join(' · '),
      startsAs: !!starter && givesLook(starter),
      counts: counts(bundle.views?.length ?? 0, bundle.recordTypes.length, bundle.workflows.length),
      hue: nameHue(bundle.bundleId),
      origin: 'built-in',
      fromApp,
      contents: contentsOf({
        kit: bundle.name,
        recordTypes: bundle.recordTypes,
        workflows: bundle.workflows,
        // The views a space shows as such; a page for one record (a goal's, a work item's) is not one to list.
        views: (bundle.views ?? [])
          .filter((view) => (view.meta?.draws ?? []).some((draws) => draws.subject === 'space'))
          .map((view) => ({ id: view.id, name: view.meta?.name ?? view.id })),
        look:
          starter && givesLook(starter) && bundle.spaceTemplates?.[0]
            ? {
                template: bundle.spaceTemplates[0].meta?.name ?? bundle.name,
                theme: bundle.themes?.[0]?.name ?? '',
              }
            : undefined,
      }),
      comesWith: starter?.kits ?? [],
      bundleId: bundle.bundleId,
      ...(starter ? { starter } : {}),
    };
  });
  const appBrings = !!appBundle?.starters?.length;
  const own: SocialDna[] = appBrings
    ? []
    : (facts.seed ?? []).map((starter) => ({
        id: starter.id,
        name: starter.name ?? starter.id,
        description: starter.description ?? '',
        icon: starter.icon ?? 'package',
        picture: '',
        includes: starterIncludes(starter),
        startsAs: givesLook(starter),
        counts: counts(0, 0, 0),
        hue: nameHue(starter.id),
        origin: 'built-in',
        fromApp: false,
        contents: contentsOf({}),
        comesWith: starter.kits ?? [],
        starter,
      }));
  const designs: SocialDna[] = appBrings
    ? []
    : (facts.installed ?? []).flatMap((design) => {
        const starter = designStarter(design, facts.seed);
        if (!starter) return [];
        return [
          {
            id: design.id,
            name: design.name,
            description: design.description ?? '',
            icon: design.icon ?? 'package',
            picture: '',
            includes: [
              starterIncludes(starter),
              appIncludes(design.recordTypes?.length ?? 0, design.workflows?.length ?? 0),
            ]
              .filter(Boolean)
              .join(' · '),
            // Its template and theme are copied for the space, whatever its starter says.
            startsAs: true,
            counts: counts(design.views?.length ?? 0, design.recordTypes?.length ?? 0, design.workflows?.length ?? 0),
            hue: nameHue(design.id),
            origin: 'installed',
            fromApp: false,
            contents: contentsOf({
              recordTypes: design.recordTypes,
              workflows: design.workflows,
              views: (design.views ?? []).map((id) => ({ id, name: viewNameOf(id) })),
              look: { template: design.name, theme: '' },
            }),
            comesWith: starter.kits ?? [],
            bundleId: design.id,
            starter,
          },
        ];
      });
  return [...bundles, ...own, ...designs];
}

/** What a bundle brings, as an entry lists it. */
function contentsOf(from: {
  recordTypes?: readonly BundleRecordType[];
  workflows?: readonly WorkflowDefinition[];
  views?: SocialDnaContents['views'];
  look?: SocialDnaContents['look'];
  kit?: string;
}): SocialDnaContents {
  return {
    ...(from.kit ? { kit: from.kit } : {}),
    ...(from.look ? { look: from.look } : {}),
    recordTypes: (from.recordTypes ?? []).map((type) => {
      const display = (
        type.manifest?.entities?.[type.name] as { display?: { label?: string; icon?: string } } | undefined
      )?.display;
      return {
        name: type.name,
        label: display?.label ?? stateLabelOf(type.name),
        icon: type.icon ?? display?.icon ?? 'cube',
        description: type.description ?? '',
        hue: nameHue(type.name),
      };
    }),
    flows: (from.workflows ?? []).map((flow) => {
      const final = (state: string) => !flow.transitions.some((move) => move.from === state);
      return {
        name: flow.name,
        label: workflowLabelOf(flow.name),
        steps: flow.states.map((state, i) => ({
          label: stateLabelOf(state.name),
          tone: final(state.name) ? ('done' as const) : i === 0 ? ('start' as const) : ('mid' as const),
        })),
      };
    }),
    views: from.views ?? [],
  };
}

/** A view's name from its id when nothing else names it: `bundle--weekly-board` → "Weekly board". */
function viewNameOf(id: string): string {
  return stateLabelOf(id.split('--').pop() ?? id);
}

/** An entry's counts. */
function counts(views: number, recordTypes: number, flows: number): SocialDnaEntry['counts'] {
  return { views, recordTypes, flows };
}

/** Whether a starter gives a space a template of its own: one it carries, or one it names. */
function givesLook(starter: SpaceStarter): boolean {
  return starter.template !== undefined || typeof starter.settings?.defaultTemplateId === 'string';
}

/** Whether the app in use brings starters of its own, which take the place of the deployment's and of every installed design's. */
export function appBringsStarters(facts: Pick<SocialDnaFacts, 'app' | 'builtIn'>): boolean {
  const bundleId = facts.app?.source?.bundle;
  return !!bundleId && !!facts.builtIn.find((pieces) => pieces.bundleId === bundleId)?.starters?.length;
}

/** The entry a space started from an installed design ticks: the design's own. Undefined for one with no interface. */
export function socialDnaOf(design: InstalledDesign): string | undefined {
  return design.spaceTemplates?.length ? design.id : undefined;
}

/**
 * What a design that brings no starter begins a space with: what this deployment begins one with —
 * its reactions, task states and rules — less the template, which is the design's.
 */
function plainStarter(design: InstalledDesign, seed: readonly SpaceStarter[] | undefined): SpaceStarter {
  const { template: _template, ...base } = seed?.[0] ?? { id: design.id };
  return { ...base, id: design.id, name: design.name, description: design.description ?? '', icon: design.icon };
}

/**
 * A starter without the template and theme it names. They are named by their ids in the bundle, and
 * a space started from an installed design gets copies of its own to point at instead.
 */
function withoutLook({ settings, ...starter }: SpaceStarter): SpaceStarter {
  const { defaultTemplateId: _drawn, defaultThemeId: _look, ...kept } = settings ?? {};
  return { ...starter, ...(Object.keys(kept).length ? { settings: kept } : {}) };
}

/** The starter an installed design's entry applies — its first — or none for a design with no interface. */
function designStarter(design: InstalledDesign, seed: readonly SpaceStarter[] | undefined): SpaceStarter | undefined {
  if (!design.spaceTemplates?.length) return undefined;
  const starter = design.starters?.[0] ?? plainStarter(design, seed);
  return { ...withoutLook(starter), id: `${design.id}:${starter.id}` };
}

/**
 * What is ticked until somebody ticks otherwise: the app in use, when it came in a listed bundle —
 * a space made in Coasys is meant to be a Coasys space — and the deployment's first starter when that
 * bundle brings none, or no bundle is in use. Never an entry the list does not hold.
 */
export function defaultSocialDna(facts: SocialDnaFacts, list: readonly SocialDna[]): string[] {
  const appBundleId = facts.app?.source?.bundle;
  const app = appBundleId ? list.find((entry) => entry.bundleId === appBundleId) : undefined;
  const deployment = list.find((entry) => !entry.bundleId);
  // And the kits the app's start comes with, where this deployment has them.
  const kits = (app?.comesWith ?? []).filter((id) => list.some((entry) => entry.id === id));
  return [app?.id, app?.starter ? undefined : deployment?.id, ...kits].filter((id): id is string => id !== undefined);
}

/**
 * One starter out of the ones ticked, for what a space has only one of: the form's `input`, a
 * template of its own, a starting policy, and the settings (a later entry's wins). The records stay
 * with each starter, which writes its own. Absent when none is ticked, or none brings a starter.
 */
export function leadingStarter(starters: readonly SpaceStarter[]): SpaceStarter | undefined {
  if (!starters.length) return undefined;
  const first = <K extends 'input' | 'template' | 'policy'>(key: K) =>
    starters.find((s) => s[key] !== undefined)?.[key];
  const input = first('input');
  const template = first('template');
  const policy = first('policy');
  const settings = starters.reduce<Record<string, unknown>>((all, s) => ({ ...all, ...s.settings }), {});
  return {
    id: starters.map((s) => s.id).join('+'),
    ...(Object.keys(settings).length ? { settings } : {}),
    ...(input !== undefined ? { input } : {}),
    ...(template !== undefined ? { template } : {}),
    ...(policy !== undefined ? { policy } : {}),
  };
}

/** The app's record types and workflows, as an includes line counts them. */
function appIncludes(recordTypes: number, workflows: number): string {
  const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : '');
  return [count(recordTypes, 'record type', 'record types'), count(workflows, 'workflow', 'workflows')]
    .filter(Boolean)
    .join(' · ');
}

/** What a record of each entity is called in an includes line, one and many. */
const RECORD_WORDS: Record<string, [string, string]> = {
  SignalType: ['reaction', 'reactions'],
  TaskState: ['task state', 'task states'],
  InvolvementType: ['way to be involved', 'ways to be involved'],
  Role: ['role', 'roles'],
  Topic: ['topic', 'topics'],
  RelationshipType: ['kind of connection', 'kinds of connection'],
};

/**
 * What a starter writes, as one line counted from its records — so the line cannot drift from what
 * a create press does. A record inside another of the starter's (a board's columns) is part of that
 * one and is not counted; a collection is named by its kind.
 */
export function starterIncludes(starter: SpaceStarter): string {
  const counts = new Map<string, number>();
  for (const record of starter.records ?? []) {
    if (record.in !== undefined && record.in !== '$root') continue;
    const kind = record.entity === 'CollectionBlock' ? record.fields?.kind : undefined;
    const key = typeof kind === 'string' && kind ? `kind:${kind}` : record.entity;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, n]) => {
      if (key.startsWith('kind:')) {
        const kind = key.slice(5);
        return n === 1 ? `a ${kind}` : `${n} ${kind}s`;
      }
      const [one, many] = RECORD_WORDS[key] ?? [key, `${key}s`];
      return `${n} ${n === 1 ? one : many}`;
    })
    .join(' · ');
}
