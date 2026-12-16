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
 * Only built-in bundles are listed, which keeps an installed bundle's starter out: an app installed
 * from a file is in the agent's library, never among the seed's bundles. Its starter would write into
 * the space for everyone in it, and no install asks about that yet.
 */
import type { SpaceStarter, TemplateSchema } from '@we/schema-shared';

import type { BundlePieces } from './bundlePieces';

export interface SocialDnaFacts {
  /** The app in use — its `source` says which bundle it came in, if any. */
  app: Pick<TemplateSchema, 'source'> | undefined;
  /** The bundles the seed builds in. */
  builtIn: readonly (Pick<
    BundlePieces,
    'bundleId' | 'name' | 'description' | 'starters' | 'recordTypes' | 'workflows'
  > &
    Partial<Pick<BundlePieces, 'icon'>>)[];
  /** The seed's own starters. */
  seed: readonly SpaceStarter[] | undefined;
}

/** One social DNA a space can install, as the create dialog and the space settings list it. */
export interface SocialDnaEntry {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** What it brings, counted from its records and shapes — "3 task states · 1 reaction · 2 record types". */
  includes: string;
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
    return {
      id: bundle.bundleId,
      name: bundle.name,
      description: bundle.description,
      icon: bundle.icon ?? 'package',
      includes: [
        starter ? starterIncludes(starter) : '',
        appIncludes(bundle.recordTypes.length, bundle.workflows.length),
      ]
        .filter(Boolean)
        .join(' · '),
      bundleId: bundle.bundleId,
      ...(starter ? { starter } : {}),
    };
  });
  const own: SocialDna[] = appBundle?.starters?.length
    ? []
    : (facts.seed ?? []).map((starter) => ({
        id: starter.id,
        name: starter.name ?? starter.id,
        description: starter.description ?? '',
        icon: starter.icon ?? 'package',
        includes: starterIncludes(starter),
        starter,
      }));
  return [...bundles, ...own];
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
  return [app?.id, app?.starter ? undefined : deployment?.id].filter((id): id is string => id !== undefined);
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
