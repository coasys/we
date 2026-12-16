/**
 * What a new space can start with: the app's starters, when the app in use came in a bundle the seed
 * builds in and brings some, otherwise the deployment's — and an empty space either way. The first is
 * what a space gets unless somebody chooses otherwise in the create dialog. See `spaceStarter.ts` in `@we/schema-shared` for why the
 * app's come first.
 *
 * Only built-in bundles are asked, which is what keeps an installed bundle's starter out: an app
 * installed from a file is in the agent's library, never among the seed's bundles, so the lookup by
 * its bundle id finds nothing. Its starter would write into the space for everyone in it, and no
 * install asks about that yet.
 */
import type { SpaceStarter, TemplateSchema } from '@we/schema-shared';

import type { BundlePieces } from './bundlePieces';

export interface StarterFacts {
  /** The app in use — its `source` says which bundle it came in, if any. */
  app: Pick<TemplateSchema, 'source'> | undefined;
  /** The bundles the seed builds in. */
  builtIn: readonly (Pick<BundlePieces, 'bundleId' | 'name' | 'brand' | 'starters' | 'recordTypes' | 'workflows'> &
    Partial<Pick<BundlePieces, 'icon'>>)[];
  /** The seed's own starters. */
  seed: readonly SpaceStarter[] | undefined;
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
  /** The built-in bundle it came with, whose record types and workflows a space made from it gets. */
  bundleId?: string;
}

/**
 * Everything a new space can start with, the one it gets by default first: the app's starters when
 * the app in use came in a built-in bundle that brings some, otherwise the deployment's, then an
 * empty space — unless one of them already starts the space on a blank template of its own. A bundle
 * with no starter of its own is not among them: it is one to add beside the choice (`addableBundles`).
 */
export function spaceStarterChoices(facts: StarterFacts): StarterChoice[] {
  const bundleId = facts.app?.source?.bundle;
  const bundle = bundleId ? facts.builtIn.find((pieces) => pieces.bundleId === bundleId) : undefined;
  const app = bundle && (bundle.brand?.name ?? bundle.name);
  const choice = (starter: SpaceStarter, from?: typeof bundle): StarterChoice => ({
    id: starter.id,
    name: starter.name ?? starter.id,
    description: starter.description ?? '',
    icon: starter.icon ?? 'package',
    // What the app brings with it is part of what the space starts with, so the line says it too.
    includes: [starterIncludes(starter), from ? appIncludes(from.recordTypes.length, from.workflows.length) : '']
      .filter(Boolean)
      .join(' · '),
    starter,
    ...(from ? { app: app ?? from.name, bundleId: from.bundleId } : {}),
  });
  // An app's kit takes the deployment's place rather than sitting beside it: the deployment's is an
  // earlier take on the same records, and listed together they differed mostly in their look.
  const kits = bundle?.starters?.length
    ? bundle.starters.map((starter) => choice(starter, bundle))
    : (facts.seed ?? []).map((starter) => choice(starter));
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

/** A built-in bundle a new space can be set up for beside what it starts with. */
export interface AddableBundle {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** What it brings, counted — "1 record type · 1 workflow". */
  includes: string;
}

/**
 * The built-in bundles a person can tick to add in the create dialog: those that bring record types or
 * workflows and no starter of their own (Project management). One with a starter is reached through
 * that starter, which is what sets a space up for it. Each installs as "Set up a space…" would.
 */
export function addableBundles(builtIn: StarterFacts['builtIn']): AddableBundle[] {
  return builtIn
    .filter((bundle) => !bundle.starters?.length && (bundle.recordTypes.length > 0 || bundle.workflows.length > 0))
    .map((bundle) => ({
      id: bundle.bundleId,
      name: bundle.name,
      description: 'Set up with its shapes, flows and views.',
      icon: bundle.icon ?? 'package',
      includes: appIncludes(bundle.recordTypes.length, bundle.workflows.length),
    }));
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
