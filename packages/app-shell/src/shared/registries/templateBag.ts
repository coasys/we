/**
 * The store bag a *template's* nodes render against, lent to whatever renders one out of place.
 *
 * ## Why anything needs this
 *
 * What a node may name is decided by **who wrote it**, not by where it happens to render. Chrome is
 * authored in this repo and gets chrome grants; a template arrives from a stranger and gets the
 * space tier. `TemplateProvider` builds both bags and picks one per render site — which works while
 * every site renders one author's work.
 *
 * A **template panel** is not such a site. Its frame is chrome — the grip, the snap menu and the
 * reset all name `chrome-only` members a template must never have — and its *contents* are the
 * template's. One tree, two authors. Rendered whole through the chrome bag, as it was, a template's
 * panel node could name `runtimeStore`, `editorStore` and every other chrome-only member: a
 * capability escalation through `meta.panels`, reached by declaring a panel rather than by being
 * granted anything.
 *
 * So the frame stays chrome and the body renders through this — the template's own bag, lent by the
 * provider that builds it. `RenderSchema` already takes a bag per call site; this is how a component
 * inside one tree reaches a different one.
 *
 * A module-scoped lender rather than a context, for the same reason `hostDockStores` is one: the
 * consumer is reached through the slot registry, which is not a descendant of anything.
 */
import type { RouteStore } from '@shared/stores/RouteStore';
import type { Stores } from '@shared/stores/storeBag';
import type { RouteSchema } from '@we/schema-shared';

let lent: Stores | null = null;

/** Publish the bag. Returns the take-back, which the provider calls on unmount. */
export function provideTemplateBag(bag: Stores): () => void {
  lent = bag;
  return () => {
    if (lent === bag) lent = null;
  };
}

/**
 * The bag, or `null` before a template is mounted.
 *
 * Null is not a reason to fall back to the chrome bag. A panel body with nowhere to render is a
 * panel that draws nothing for a frame; a panel body rendered with chrome grants is the hole this
 * file exists to close, and it would open exactly when the ordering is unlucky.
 */
export function templateBag(): Stores | null {
  return lent;
}

/**
 * What a `$page` needs of the template it draws a page of: its routes, and its bag over another
 * address.
 *
 * `bag` is the template's own bag made again over the host's stores with `routeStore` in the route
 * store's place, so a page's `navigation.params`, `navigate` and `setParam` are its own while its
 * grants, its undo stacks and its `navigation.spacePath` are the template's. `routes` is the route
 * table the main router is built from — the same one, `$views` and `$part` already expanded.
 * Lent for the reason the bag is: the page is drawn inside a panel, which is not a descendant of the
 * provider.
 */
export interface TemplatePages {
  bag: (routeStore: RouteStore) => Stores;
  routes: () => RouteSchema[];
  /** Let go of what a bag made by `bag` holds — its previews. */
  release: (bag: Stores) => void;
}

let pages: TemplatePages | null = null;

/** Publish what a page needs. Returns the take-back, which the provider calls on unmount. */
export function provideTemplatePages(host: TemplatePages): () => void {
  pages = host;
  return () => {
    if (pages === host) pages = null;
  };
}

/** What a page needs, or `null` before a template is mounted. */
export function templatePages(): TemplatePages | null {
  return pages;
}

/*
  The same reach for the template's surface. A route gets it through `RouteSurface` because routes
  run under the layout's owner; a panel body does not — it is drawn under `PanelHost`, beside the
  chrome — so `surface.tier` read as undefined inside every panel, the same silent false the routes
  had before `buildRoutes` carried it. Lent here rather than through a context for the reason above:
  the consumer is reached through the slot registry, which is not a descendant of anything.
*/
/*
  The surface is the renderer's, and opaque here: the shared half lends it on to the routes without
  reading it, as \`RouteSurface\` does, so it names no framework's type.
*/
type SurfaceState = unknown;
let lentSurface: SurfaceState | null = null;

/** Publish the template's surface. Returns the take-back, which the layout calls on unmount. */
export function provideTemplateSurface(surface: SurfaceState): () => void {
  lentSurface = surface;
  return () => {
    if (lentSurface === surface) lentSurface = null;
  };
}

/** The lent surface, or `null` before a template is mounted — read it as `surface` reads nothing. */
export function templateSurface(): SurfaceState | null {
  return lentSurface;
}

/*
  The chrome bag, lent for the mirror-image cases.

  WE's own parts placed by an app (`host.sidebar`, `host.signIn.form`) are host-authored, and an app
  somebody installed is drawn with a narrower bag than chrome. `HostPartBody` draws each such part
  with this one, so the sign-in form inside an installed app's screen keeps its AI setup step though
  the app could not name one member of it.

  A module's declared card is not drawn with this: see `moduleCardBag` below.
*/
let chrome: Stores | null = null;

/** Publish the chrome bag. Returns the take-back. */
export function provideChromeBag(bag: Stores): () => void {
  chrome = bag;
  return () => {
    if (chrome === bag) chrome = null;
  };
}

/** The chrome bag, or `null` before the provider has built one. */
export function chromeBag(): Stores | null {
  return chrome;
}

/*
  The host's own stores, unbagged, for the one place outside the layout that draws a shell view: WE's
  settings panel (`AppSettingsPanel`), which builds the view's router over them as the overlay does
  (`ShellViewBody`). Host code only — no schema is ever drawn against this.
*/
let host: Stores | null = null;

/** Publish the host's stores. Returns the take-back. */
export function provideHostStores(stores: Stores): () => void {
  host = stores;
  return () => {
    if (host === stores) host = null;
  };
}

/** The host's stores, or `null` before the provider has composed them. */
export function hostStores(): Stores | null {
  return host;
}

/*
  The pre-sign-in bag, for an installed app's own sign-in screen.

  The screen is placed in the boot-screen slot, which is drawn with the chrome bag; the screen itself
  is a stranger's, so `AppSignInScreen` draws it with this instead. WE's sign-in form inside it is a
  host part, and goes back to the chrome bag through `HostPartBody`.
*/
let signIn: Stores | null = null;

/** Publish the pre-sign-in bag. Returns the take-back. */
export function provideSignInBag(bag: Stores): () => void {
  signIn = bag;
  return () => {
    if (signIn === bag) signIn = null;
  };
}

/** The pre-sign-in bag, or `null` before the provider has built one. */
export function signInBag(): Stores | null {
  return signIn;
}

/*
  The bag the app in use is drawn with, for its own pieces drawn outside the app's tree — its space
  panel, in the space-settings dock (`SpacePanel.tsx`). Lent as an accessor, because the provider
  rebuilds the bag when what the app was granted changes.
*/
let app: (() => Stores) | null = null;

/** Publish the app's bag. Returns the take-back. */
export function provideAppBag(bag: () => Stores): () => void {
  app = bag;
  return () => {
    if (app === bag) app = null;
  };
}

/** The app's bag, or `null` before the provider has built one. */
export function appBag(): Stores | null {
  return app?.() ?? null;
}

/*
  The bag WE's own built-in sections and templates are drawn with where they hold more than the space
  tier — see `builtInGrants.ts`. The Cards and Globe sections are drawn inside a template's routes, so
  `GrantedView` takes this one from here, the way a panel body takes the template's.
*/
let builtIn: Stores | null = null;

/** Publish the built-ins' bag. Returns the take-back. */
export function provideBuiltInBag(bag: Stores): () => void {
  builtIn = bag;
  return () => {
    if (builtIn === bag) builtIn = null;
  };
}

/** The built-ins' bag, or `null` before the provider has built one. */
export function builtInBag(): Stores | null {
  return builtIn;
}

/*
  The bag a module's declared card is drawn with — the part a block contribution names, drawn inside
  a template's post by the block renderer, which is reached through the component registry rather
  than as a descendant of anything the provider owns.

  The card is two authors at once: the module's, drawn where a template's post put it. So it gets
  the template's grants ∩ the groups the module asks for (`ModuleRequirements.groups`) — see
  `grants.ts` — never the chrome bag, which a module from a stranger would otherwise reach through
  any post that holds one of its blocks. The provider builds one per module and lends the lookup.
*/
let cardBags: ((moduleId: string) => Stores | null) | null = null;

/** Publish the lookup of a module card's bag. Returns the take-back. */
export function provideModuleCardBags(lookup: (moduleId: string) => Stores | null): () => void {
  cardBags = lookup;
  return () => {
    if (cardBags === lookup) cardBags = null;
  };
}

/** The bag a module's card is drawn with, or `null` before the provider has built them. */
export function moduleCardBag(moduleId: string): Stores | null {
  return cardBags?.(moduleId) ?? null;
}
