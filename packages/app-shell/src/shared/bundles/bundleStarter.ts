/**
 * What a new space can start with: the app's starters, when the app in use came in a bundle the seed
 * builds in and brings some, otherwise the deployment's, then one for each design this agent
 * installed — and an empty space either way. The first is what a space gets unless somebody chooses
 * otherwise in the create dialog. See `spaceStarter.ts` in `@we/schema-shared` for why the app's come
 * first.
 *
 * An installed design is never the default: its starter writes into the space for everyone in it, so
 * it is named and counted in the install prompt, and applied only when somebody chooses it. And it is
 * not offered at all where the app in use brings a kit of its own: a space made in that app is meant
 * to be one of its spaces.
 */
import type { SpaceStarter, TemplateSchema } from '@we/schema-shared';

import type { BundlePieces } from './bundlePieces';
import type { InstalledBundle } from './installedBundles';

export interface StarterFacts {
  /** The app in use — its `source` says which bundle it came in, if any. */
  app: Pick<TemplateSchema, 'source'> | undefined;
  /** The bundles the seed builds in. */
  builtIn: readonly Pick<BundlePieces, 'bundleId' | 'name' | 'brand' | 'starters' | 'recordTypes' | 'workflows'>[];
  /** The seed's own starters. */
  seed: readonly SpaceStarter[] | undefined;
  /** The designs this agent installed, from their install records. */
  installed?: readonly InstalledDesign[];
}

/** What an install record says that a starting choice needs. */
export type InstalledDesign = Pick<
  InstalledBundle,
  'id' | 'name' | 'icon' | 'description' | 'spaceTemplates' | 'starters' | 'recordTypes' | 'workflows'
>;

/**
 * What a design that brings no starter begins a space with: what this deployment begins one with —
 * its reactions, task states and rules — less the template and theme, which are the design's.
 */
function plainStarter(design: InstalledDesign, seed: readonly SpaceStarter[] | undefined): SpaceStarter {
  const { template: _template, ...base } = seed?.[0] ?? { id: design.id };
  return {
    ...base,
    id: design.id,
    name: design.name,
    description: design.description ?? '',
    icon: design.icon,
  };
}

/**
 * A starter without the template and theme it names. They are named by their ids in the bundle, and
 * a space started from an installed design gets copies of its own to point at instead.
 */
function withoutLook({ settings, ...starter }: SpaceStarter): SpaceStarter {
  const { defaultTemplateId: _drawn, defaultThemeId: _look, ...kept } = settings ?? {};
  return { ...starter, ...(Object.keys(kept).length ? { settings: kept } : {}) };
}

/** The starters an installed design is offered by, under ids no other choice can have. */
function designStarters(design: InstalledDesign, seed: readonly SpaceStarter[] | undefined): SpaceStarter[] {
  if (!design.spaceTemplates?.length) return [];
  const starters = design.starters?.length ? design.starters : [plainStarter(design, seed)];
  return starters.map((starter) => ({ ...withoutLook(starter), id: `${design.id}:${starter.id}` }));
}

/** Whether the app in use brings starters of its own, which take the place of every other. */
export function appBringsStarters(facts: Pick<StarterFacts, 'app' | 'builtIn'>): boolean {
  const bundleId = facts.app?.source?.bundle;
  return !!bundleId && !!facts.builtIn.find((pieces) => pieces.bundleId === bundleId)?.starters.length;
}

/** The choice a space started from an installed design makes: its first. Undefined for one with no interface. */
export function startingChoiceOf(design: InstalledDesign): string | undefined {
  return designStarters(design, undefined)[0]?.id;
}

/** The id of the choice that applies no starter. */
export const NO_STARTER = '$none';

/** One thing a new space can start with, as the create dialog offers it. */
export interface StarterChoice {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** What it writes, counted from its records — "3 task states · 1 reaction · a canvas". */
  includes: string;
  /** Absent for the choice that applies none. */
  starter: SpaceStarter | undefined;
  /** The app it came with, by name — absent for the deployment's own and for none. */
  app?: string;
  /** The bundle it came with, built in or installed, whose record types and workflows a space made from it gets. */
  bundleId?: string;
}

/**
 * Everything a new space can start with, the one it gets by default first: the app's starters when
 * the app in use came in a built-in bundle that brings some, otherwise the deployment's and then the
 * installed designs', then an empty space — unless one of them already starts the space on a blank template of its own.
 */
export function spaceStarterChoices(facts: StarterFacts): StarterChoice[] {
  const bundleId = facts.app?.source?.bundle;
  const bundle = bundleId ? facts.builtIn.find((pieces) => pieces.bundleId === bundleId) : undefined;
  type Source = Pick<BundlePieces, 'bundleId' | 'name' | 'brand' | 'recordTypes' | 'workflows'>;
  const choice = (starter: SpaceStarter, from?: Source): StarterChoice => ({
    id: starter.id,
    name: starter.name ?? starter.id,
    description: starter.description ?? '',
    icon: starter.icon ?? 'package',
    // What the app brings with it is part of what the space starts with, so the line says it too.
    includes: [starterIncludes(starter), from ? appIncludes(from.recordTypes.length, from.workflows.length) : '']
      .filter(Boolean)
      .join(' · '),
    starter,
    ...(from ? { app: from.brand?.name ?? from.name, bundleId: from.bundleId } : {}),
  });
  // An app's kit takes the deployment's place rather than sitting beside it: the deployment's is an
  // earlier take on the same records, and listed together they differed mostly in their look.
  const kits = bundle?.starters?.length
    ? bundle.starters.map((starter) => choice(starter, bundle))
    : [
        ...(facts.seed ?? []).map((starter) => choice(starter)),
        ...(facts.installed ?? []).flatMap((design) =>
          designStarters(design, facts.seed).map((starter) =>
            choice(starter, {
              bundleId: design.id,
              name: design.name,
              recordTypes: design.recordTypes ?? [],
              workflows: design.workflows ?? [],
            }),
          ),
        ),
      ];
  /*
    A starter that opens on the space's own blank template is already the empty space, and one
    somebody can say something to; offered beside it, "Empty space" is the same choice without the
    way to fill it.
  */
  if (kits.some((kit) => kit.starter?.template)) return kits;
  return [
    ...kits,
    {
      id: NO_STARTER,
      // Named by what is missing: what every space has anyway is not something anybody can see.
      name: 'Empty space',
      description: 'No task states, reactions, canvas or board. Set up your own in Social DNA.',
      icon: 'circle-dashed',
      includes: '',
      starter: undefined,
    },
  ];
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
