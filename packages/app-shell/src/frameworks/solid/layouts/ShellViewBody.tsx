/**
 * A shell view drawn with a router of its own: Settings, Profile, the marketplace, a bundle's page.
 *
 * Drawn by the overlay `TemplateLayout` puts over the space, and by a panel that holds a view (WE's
 * settings panel, `AppSettingsPanel`). Where the router starts and what it reports as it moves are
 * the overlay's by default (`shellStore.takePendingPath` and the rest); a panel hands its own, so
 * it keeps its own place.
 */
import { createLeaveGuards } from '@shared/leaveGuards';
import { overlaySurfaceStyle } from '@shared/overlaySurface';
import { resolveParts } from '@shared/registries/moduleParts';
import {
  buildTemplateBag,
  type CapabilityGroup,
  CHROME_TIER,
  CONTRACT_HOMES,
} from '@shared/registries/templateSurface';
import { createShellRouteStore } from '@shared/stores/ShellRouteStore';
import type { Stores } from '@shared/stores/storeBag';
import { type ShellPaths, ShellRouterRoot } from '@solid/layouts/ShellRouterRoot';
import { chromeComponentRegistry } from '@solid/registries/componentRegistry';
import { MemoryRouter, Route } from '@solidjs/router';
import { solidReactivity } from '@we/reactivity-solid';
import { createSurface, RenderSchema } from '@we/schema-solid';
import { untrack } from 'solid-js';

import { buildRoutes, RouteSurface } from '../utils/buildRoutes';
import type { ShellViewEntry } from './shellViews';

export function ShellViewBody(props: {
  /** The host's own handle. A view's store factory is host code and reads wiring through it. */
  stores: Stores;
  /**
   * What the overlay's schema renders against — the chrome bag for WE's own views, and for a bundle's
   * page the bag its bundle was granted, since a page is the app's and the app may be a stranger's.
   */
  chromeStores: Stores;
  /** The groups that bag holds, for the overlay's own navigation namespace. */
  grants: readonly CapabilityGroup[];
  view: ShellViewEntry;
  /** Where the router starts and what it reports as it moves; the overlay's when not given. */
  paths?: ShellPaths;
}) {
  // The overlay's own router state, for this overlay's life: another view is another overlay.
  const shellRouteStore = createShellRouteStore({ reactivity: solidReactivity });
  // The overlay is its own surface: it is a sibling of the template's box, not inside it, so a
  // settings page adapts to the overlay's width rather than to whatever the space behind it is.
  const overlaySurface = createSurface();
  // Shell views name themes too — the schema-tests page demonstrates a scoped `cyberpunk` section —
  // and they are mounted on demand, so the template's own pass never sees them.
  //
  // Everything this setup reads from props is fixed for the overlay's life: the bags are made once by
  // the host, and the overlay is mounted keyed on its view, so another view is another overlay.
  untrack(() => props.stores.themeStore.requestNamedThemes(props.view.schema));
  // Built from the raw stores (the schema-tests view reaches for `testDataset` and `backendPorts`,
  // both host wiring), then merged into the *chrome* bag, which is what actually gets rendered.
  const { $schema: reactiveSchema, ...storeEntries } =
    untrack(() => props.view.stores?.(props.stores, shellRouteStore)) ?? {};
  /*
    The overlay's router, put through the same bag as everything else it renders against.

    Substituting the raw store here would hand the schema untagged accessors, and `walkPath` calls
    only tagged ones — so `currentPath`, `segments` and `params` would all read as absent, silently.
    That is not cosmetic: `/spaces/space` in Settings filters the spaces list on
    `navigation.params.id`, so an untagged read empties the filter and the page draws nothing at
    all. The bag also drops `setCurrentPath`/`setNavigateFunction`, which are ShellRouterRoot's to
    call and no schema's.

    The address is the navigation contract's, which also holds the spaces, so the namespace is built
    again over the host's stores with this router in the route store's place: the overlay's
    `navigation.params` is its own address, and `shell.spaces` the same list as anywhere.
  */
  const navigationStores = untrack(() =>
    Object.fromEntries(Object.keys(CONTRACT_HOMES.navigation).map((store) => [store, props.stores[store]])),
  );
  // A bundle's page is a stranger's work, so its address is gated on gestures as the rest of its bag is.
  const grants = untrack(() => props.grants);
  const shellBag = buildTemplateBag(
    { ...navigationStores, routeStore: shellRouteStore },
    grants === CHROME_TIER ? { grants } : { grants, gesture: 'enforce' },
  );
  /*
    The overlay's own leave guards, asked by its own router: a page drawn here (a bundle's page is a
    stranger's, and may guard a form) holds this router, not the one under the overlay, and a guard
    on the space behind it does not hold a move between settings pages.
  */
  const overlayLeaveGuards = createLeaveGuards();
  const paths = untrack(() => props.paths);
  const shellStores: Stores = {
    ...untrack(() => props.chromeStores),
    navigation: shellBag.navigation,
    routeStore: shellBag.routeStore,
    /*
      A page here keeps its view state (`syncParam`) in the overlay's address, as its links move in
      it: read from the window's, `?shelf=mine` opened with the marketplace was never seen, and a
      choice made in the overlay was written into the address of the space behind it.
    */
    $routeParams: {
      ...(untrack(() => props.chromeStores.$routeParams) as object),
      get: (name: string) => shellRouteStore.params()[name],
      set: (name: string, value: string | null, options?: { push?: boolean }) =>
        shellRouteStore.setParam(name, value, options),
    },
    $leaveGuards: { hold: overlayLeaveGuards.hold },
    ...(storeEntries as Partial<Stores>),
  };
  /*
    `$part` expanded here too, because a shell view is chrome and chrome may place a module's pieces.

    Every other surface that renders module-aware schema already does this — the slot registry's
    nodes in `TemplateProvider`, a panel's body in `TemplatePanelBody`, a template's routes on the
    `$views` path — and the overlays were the one that did not, so a `$part` in Settings rendered as
    `Unknown component "$part"` rather than as the thing it names.

    It matters for exactly the case that found it. Settings draws the call module's device chooser
    through `call.deviceSettings` rather than importing it, because a template package importing a
    module would invert the dependency and make an optional capability mandatory; the part is how a
    surface places something it must not depend on. Resolving to nothing where the module is absent
    is the same property, and is why the section is gated on `modules.call` rather than on this.

    At mount rather than in a memo, as `TemplatePanelBody` does it: modules register at boot, before
    any overlay can be opened, and `resolveParts` returns by identity when there is nothing to
    expand — so a view that places none pays nothing.
  */
  const resolved = resolveParts(reactiveSchema ?? untrack(() => props.view.schema));
  const schema = (Array.isArray(resolved) ? resolved[0] : resolved) as typeof props.view.schema;
  // Read here: inside the router's root, `props` is the router's.
  const bleed = untrack(() => props.view.bleed);

  return (
    <MemoryRouter
      root={(props) => (
        <ShellRouterRoot store={shellRouteStore} leaveGuards={overlayLeaveGuards} paths={paths}>
          {/*
            This surface is the one host site that adds a box: the other three attach to an element
            that was already there and already sized. It sits between the overlay's box and the
            view's root node, and it is the overlay's scroller too, at `height: 100%` (see
            `overlaySurfaceStyle` for why it must be both).
          */}
          <div {...overlaySurface.outerAttrs} style={overlaySurfaceStyle(bleed)} ref={overlaySurface.outerRef}>
            <div {...overlaySurface.tierAttrs} ref={overlaySurface.tierRef} />
            {/* The overlay's routes measure against the overlay, as its own chrome does — see `RouteSurface`. */}
            <RouteSurface.Provider value={overlaySurface.surface}>
              <RenderSchema
                node={schema}
                stores={shellStores}
                registry={chromeComponentRegistry}
                context={{ surface: overlaySurface.surface }}
                children={props.children}
              />
            </RouteSurface.Provider>
          </div>
        </ShellRouterRoot>
      )}
    >
      {buildRoutes(shellStores, schema.routes ?? [], '', [], chromeComponentRegistry)}
      <Route path="*" component={() => null} />
    </MemoryRouter>
  );
}
