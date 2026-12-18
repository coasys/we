/**
 * Which groups the app in use is drawn with.
 *
 * Four answers, decided by where the app came from, never by anything the app says about itself:
 * the library record it was read from (`TemplateSchema._fromStranger`, set from the record's
 * `origin`), then the bundle that record says brought it (`TemplateSchema.source`, which only a
 * bundle install writes and the library drops from anything else's):
 *
 * - **Read into the library from outside it** — an app installed from the marketplace — is a
 *   stranger's, drawn at the space tier like any template a stranger wrote. Its install asked
 *   nobody about anything wider, so nothing wider is what it gets.
 * - **Not from a bundle** — WE's own apps, and one somebody made here — is chrome, drawn at the
 *   chrome tier. `null` says so.
 * - **A bundle the deployment builds in** is drawn at `APP_TIER` whole. The deployment chose to ship
 *   it, so nobody was asked and there is nothing narrower to cap it by.
 * - **A bundle somebody installed, signed** is drawn at `APP_TIER` cut down to the groups they
 *   agreed to at install (`BundleGrant.groups`). An app that reaches further after a change nobody
 *   agreed to finds the rest absent.
 * - **A bundle somebody installed, unsigned** (or whose signature failed) is unverified, and drawn at
 *   the space tier whatever was agreed: with no key to hold to, "the same author as last time" is only
 *   what the file says, so nothing agreed for one file can follow it to the next. See
 *   `docs/spec/template/authorship.md`.
 *
 * An installed bundle with no grant on record — an install from before grants were kept, or an app
 * whose bundle has since been removed — is drawn at the space tier: what any template gets with
 * nobody asked. Installing it again records what it reaches and asks for it.
 *
 * A copy somebody forked keeps where it came from: its `source`, so a fork of an installed app stays
 * an app's, and its record's `origin`, so a fork of a stranger's stays a stranger's.
 */
import type { AuthorshipLevel, TemplateSchema } from '@we/schema-shared';

import { APP_TIER, buildTemplateBag, type CapabilityGroup, SPACE_TIER } from '../registries/templateSurface';
import type { BundleGrant } from './consent';

export interface AppTierFacts {
  /** Whether this deployment builds the bundle in. */
  builtIn: (bundleId: string) => boolean;
  /** What the person agreed to when they installed it, if anything was recorded. */
  granted: (bundleId: string) => BundleGrant | undefined;
  /** How far its install could tell who made it; absent reads as unverified. */
  authorship: (bundleId: string) => AuthorshipLevel | undefined;
}

export function appGrants(
  app: Pick<TemplateSchema, 'source' | '_fromStranger'>,
  facts: AppTierFacts,
): readonly CapabilityGroup[] | null {
  if (app._fromStranger) return SPACE_TIER;
  const bundle = app.source?.bundle;
  if (!bundle) return null;
  if (facts.builtIn(bundle)) return APP_TIER;
  const granted = facts.granted(bundle);
  if (!granted || facts.authorship(bundle) !== 'signed') return SPACE_TIER;
  const agreed = new Set(granted.groups);
  return APP_TIER.filter((group) => agreed.has(group));
}

/** The host's own questions a stranger's work waits on: before a destructive action, and before a join. */
export interface StrangerPrompts {
  destructive: (path: string, args: unknown[]) => boolean | Promise<boolean>;
  join: (link: string) => boolean | Promise<boolean>;
}

/**
 * The bag a stranger's work is drawn with — a space template, an installed app, its pages and its
 * sign-in screen — at these grants. Three things on top of the grants, which chrome does without
 * because it is written and reviewed here: an action other than an ambient one runs only while
 * somebody is doing something (`gesture: 'enforce'`), a destructive one waits for the host's own
 * question, and so does a join, neither of which the template can restyle or answer for the person.
 */
export function buildStrangerBag<T extends Record<string, unknown>>(
  stores: T,
  grants: readonly CapabilityGroup[],
  ask: StrangerPrompts,
  owner?: () => string,
): T & Record<string, unknown> {
  return buildTemplateBag(stores, {
    grants,
    onDestructive: ask.destructive,
    onJoin: ask.join,
    gesture: 'enforce',
    ...(owner ? { owner } : {}),
  });
}
