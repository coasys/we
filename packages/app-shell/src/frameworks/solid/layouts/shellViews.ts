/**
 * The shell's own views — profile, settings, the marketplace, the landing page — and how one is
 * looked up, beside the pages a bundle brings.
 *
 * Each view names the stores it renders against through an optional factory, so it gets exactly what
 * it needs and nothing more. Returning `$schema` from that factory overrides the rendered schema
 * with a mutable reactive store, which is how the schema-tests view makes mutations visible.
 *
 * ## Two records, not one
 *
 * Most views are ordinary chrome and are cheap to carry, so they are imported and held eagerly.
 * `lazyShellViews` is for the ones whose *code* should not exist in a build that cannot open them —
 * currently just the schema-test harness, which is ~97KB of test schemas. A lazy entry is a
 * `() => import(...)`, and the dynamic import is the whole mechanism: it is what makes the module a
 * separate chunk rather than part of the main bundle. Gating a static import behind a boolean does
 * not do that, however true the boolean is — see `schemaTestsView`.
 */
import {
  activityTemplate,
  homeTemplate,
  hostModeTemplate,
  landingPageTemplate,
  marketplaceTemplate,
  messagesTemplate,
  profileTemplate,
  searchTemplate,
  settingsTemplate,
  weProfileTemplate,
} from '@shared/schemas';
import type { RouteStore } from '@shared/stores/RouteStore';
import type { Stores } from '@shared/stores/storeBag';
import type { TemplateSchema } from '@we/schema-shared';
import { type Accessor, createResource } from 'solid-js';

export type ShellViewEntry = {
  schema: TemplateSchema;
  /** A bundle's page rather than WE's own view: drawn with that bundle's grants, not chrome's. */
  page?: true;
  /** Runs edge to edge, so its scroller reserves no gutter: see `overlaySurfaceStyle`. */
  bleed?: boolean;
  stores?: (base: Stores, shellRouteStore: RouteStore) => Partial<Stores> & { $schema?: TemplateSchema };
};

/** Views held in the main bundle. Ordinary chrome — every build can open all of them. */
const shellViews: Record<string, ShellViewEntry> = {
  about: { schema: landingPageTemplate },
  host: { schema: hostModeTemplate },
  activity: { schema: activityTemplate },
  home: { schema: homeTemplate },
  marketplace: { schema: marketplaceTemplate },
  messages: { schema: messagesTemplate },
  search: { schema: searchTemplate },
  profile: { schema: profileTemplate },
  settings: { schema: settingsTemplate },
};

/**
 * WE's own drawing of a view, used in its place where no app bundle is in use — so an app keeps the
 * view it has always opened (`BundlePages.ownApp`).
 */
const ownAppViews: Record<string, ShellViewEntry> = {
  profile: { schema: weProfileTemplate, bleed: true },
};

/**
 * Views fetched on demand, and only in a build that has them.
 *
 * The `import.meta.env.DEV` guard here is doing the job it can actually do: keeping the *loader*
 * out, so a production build has no route to the chunk. The chunk's absence from the main bundle is
 * the dynamic import's doing, not the guard's.
 */
const lazyShellViews: Record<string, () => Promise<ShellViewEntry>> = {
  ...(import.meta.env.DEV
    ? { 'schema-tests': () => import('./schemaTestsView').then((module) => module.schemaTestsView()) }
    : {}),
};

/**
 * What the bundles in play bring: their pages, looked up by the id each is opened at, and the one the
 * app's brand opens for "About". See `Bundle.pages`.
 */
export interface BundlePages {
  page?: (id: string) => TemplateSchema | undefined;
  aboutPage?: string;
  /** No app bundle is in use: WE is drawing its own app, so a view WE redrew opens as WE's. */
  ownApp?: boolean;
}

/**
 * Look up a view by id.
 *
 * A bundle's page answers first, by its own id or — for `about` — as the brand's About page,
 * so every way the host offers "About" opens the app's own where it has one. A host view's id
 * (`settings`, `profile`, …) always opens the host's view: the app in use may open its own pages by
 * the bare ids it gave them (`specs`), so without this a page it named `settings` would take the
 * host's Settings from every caller.
 *
 * Returns `null` for an id this build has no view for — which is the honest answer for `schema-tests`
 * in production, and the same answer an unknown id has always got. Otherwise an accessor, undefined
 * until a lazy view's chunk arrives; an eager one is never undefined, so nothing about the common
 * path becomes asynchronous.
 */
export function resolveShellView(id: string, bundles: BundlePages = {}): Accessor<ShellViewEntry | undefined> | null {
  const own = (map: object) => Object.prototype.hasOwnProperty.call(map, id);
  const hostView = own(shellViews) || own(lazyShellViews);
  const page =
    id === 'about' && bundles.aboutPage ? bundles.page?.(bundles.aboutPage) : hostView ? undefined : bundles.page?.(id);
  if (page) return () => ({ schema: page, page: true });
  const eager = (bundles.ownApp ? ownAppViews[id] : undefined) ?? shellViews[id];
  if (eager) return () => eager;
  const load = lazyShellViews[id];
  if (!load) return null;
  const [entry] = createResource(load);
  return entry;
}
