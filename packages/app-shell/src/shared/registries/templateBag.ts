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
 * reset all name `host-layout` members a template must never have — and its *contents* are the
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
import type { Stores } from '@shared/stores/storeBag';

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
  The chrome bag, lent for the mirror-image case.

  A module's declared card — the part a block contribution names — is module-authored, and a module
  renders against the chrome bag exactly as its panels do. But the card is drawn *inside* a
  template's post, by the block renderer, which is reached through the component registry rather
  than as a descendant of anything the provider owns. Grants follow authorship, so the card takes
  the chrome bag from here, the way a panel body takes the template's from above.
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
