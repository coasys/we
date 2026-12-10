/**
 * TemplateLayout
 *
 * Root layout component for the main <Router>. Mounted as `root={TemplateLayout}`
 * on the Router so it has access to useNavigate()/useLocation() from SolidJS Router.
 *
 * Responsibilities:
 * - Wire navigate + location into routeStore (as the overlay's ShellRouterRoot does for its own)
 * - Render the content viewport (offset from shell sidebar, AI panel)
 * - Render the active template (visibility-hidden when an app is active)
 * - Render the shell overlay (profile, settings, etc.) above the template
 *
 * Persistent app iframes (e.g. Flux) are NOT rendered here — this component is
 * remounted whenever the active template changes (see the keyed <Show> around
 * <Router> in TemplateProvider), which would tear down and reload any embedded
 * app mid-use. They're rendered by PersistentAppFrames instead, mounted once
 * alongside the shell chrome in TemplateProvider, outside the keyed Router.
 *
 * The shell overlay uses its own route store + <MemoryRouter> so shell schema
 * $routes outlets work with a real router context, without touching the browser URL.
 */
import { datasetAddressedBy } from '@shared/datasetIdentity';
import { firstScreenDrawn } from '@shared/firstScreen';
import { createLeaveGuards } from '@shared/leaveGuards';
import { activePanels as panelsFor } from '@shared/panelScope';
import { registerHostChromeReserve } from '@shared/registries/dockRegistry';
import { resolveParts } from '@shared/registries/moduleParts';
import { slotRegistry, SPACE_COVER_ANCHOR } from '@shared/registries/slotRegistry';
import { holdTemplatePanels, setTemplatePanels } from '@shared/registries/templatePanels';
import {
  buildTemplateBag,
  type CapabilityGroup,
  CHROME_TIER,
  CONTRACT_HOMES,
  dropPreviews,
} from '@shared/registries/templateSurface';
import { isValidThemeKey } from '@shared/registries/themeRegistry';
import { createShellRouteStore } from '@shared/stores/ShellRouteStore';
import type { Stores } from '@shared/stores/storeBag';
import { THEME_SCOPE_ATTRIBUTE } from '@shared/stores/ThemeStore';
import { TemplateBoundary } from '@solid/components/TemplateBoundary';
import { firstScreen } from '@solid/firstScreen';
import { ShellRouterRoot } from '@solid/layouts/ShellRouterRoot';
import { chromeComponentRegistry, componentRegistry as registry } from '@solid/registries/componentRegistry';
import { publishTemplateScope } from '@solid/registries/templateScope';
import { MemoryRouter, Route, useLocation, useNavigate } from '@solidjs/router';
import { Column } from '@we/components/solid';
import { panelResizing } from '@we/editor/runtime';
import { solidReactivity } from '@we/reactivity-solid';
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import {
  applyThemeVars,
  clearThemeVars,
  EDIT_SURFACE_ATTR,
  expandViewSlots,
  parseOverrides,
  SPACE_ROUTE_DEPTH,
  surfaceStyles,
} from '@we/schema-shared';
import { lazy } from 'solid-js';

const EditorOverlay = lazy(() => import('@we/editor').then((m) => ({ default: m.EditorOverlay })));
import { createSurface, RenderSchema } from '@we/schema-solid';
import type { ParentProps } from 'solid-js';
import { createEffect, createMemo, For, onCleanup, Show, untrack } from 'solid-js';

import { useStore } from '../stores/useStore';
import { buildRoutes, RouteSurface } from '../utils/buildRoutes';
import { createLiveSchema } from '../utils/liveSchema';
import { askBeforeLeaving } from './askBeforeLeaving';
import { resolveShellView, type ShellViewEntry } from './shellViews';

// Width of the collapsed shell sidebar — also set as --we-sidebar-width on :root.
export const SHELL_SIDEBAR_WIDTH = '80px';

// Right-edge offset of the content viewport — shrinks it to make room for the editor's rails and
// panels, and for any docked module. Shared with PersistentAppFrames so the persistent app iframes
// (rendered outside the template Router) line up with the same viewport the template content
// occupies.
export function computeRightOffset(stores: Stores): string {
  /*
    Just the docks now.

    The editor's own term used to be added here, because its panels positioned themselves and the
    shell had to be told how much of the edge they had taken. They are docks themselves now, so they
    are already in this sum — and the second term would have counted them twice.
  */
  const offset = stores.layoutStore.contentInset().right;
  return offset ? `${offset}px` : '0px';
}

/**
 * The other three edges, from docked module panels alone.
 *
 * Separate from `computeRightOffset` because that one is also the editor's, and the editor only
 * ever grows from the right. Kept as CSS strings for the same reason: these feed DS props, and an
 * offset of zero should read as `'0px'` rather than as an omitted prop that inherits something.
 *
 * The left offset composes with the shell sidebar rather than replacing it — a left dock opens
 * *beside* the sidebar, not over it, so its width adds to the sidebar's.
 */
export function computeLeftOffset(stores: Stores): string {
  const dock = stores.layoutStore.contentInset().left;
  const sidebar = `var(--we-sidebar-width, ${SHELL_SIDEBAR_WIDTH})`;
  return dock ? `calc(${sidebar} + ${dock}px)` : sidebar;
}

// The app's own top and bottom bands (`meta.frame`) are held before any panel's — a top bar is chrome.
export function computeTopOffset(stores: Stores): string {
  return `${stores.layoutStore.appFrame().top + stores.layoutStore.contentInset().top}px`;
}

export function computeBottomOffset(stores: Stores): string {
  return `${stores.layoutStore.appFrame().bottom + stores.layoutStore.contentInset().bottom}px`;
}

// ---------------------------------------------------------------------------
// Shell overlay inner — its own route store, and the MemoryRouter that store mirrors
// ---------------------------------------------------------------------------

function ShellOverlayInner(props: {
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
  const shellStores: Stores = {
    ...untrack(() => props.chromeStores),
    navigation: shellBag.navigation,
    routeStore: shellBag.routeStore,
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

  return (
    <MemoryRouter
      root={(props) => (
        <ShellRouterRoot store={shellRouteStore} leaveGuards={overlayLeaveGuards}>
          {/*
            `height: 100%`, because this surface is the one host site that adds a box.

            The other three attach to an element that was already there and already sized. This one
            sits between the overlay's scroll container and the view's root node, and every shell
            view's root sizes itself with `minHeight: '100%'` — so the box has to pass a *definite*
            height through or that percentage has nothing to resolve against.

            Left at `auto` it resolved differently per engine: Chrome resolves a percentage through
            an auto-height ancestor and looked correct, Firefox follows CSS2.1 and treats it as
            indefinite, so profile and settings collapsed to their content height and the space
            template showed through underneath. `min-height: 100%` here does *not* fix it — the box
            is still auto-height, so the child's percentage is still indefinite. Measured in Chrome
            150 and Firefox 152.

            `height` rather than `min-height` costs nothing when the view is taller than the
            viewport: overflow is visible, so a long settings page still overflows this box and
            scrolls the overlay above it.
          */}
          <div
            {...overlaySurface.outerAttrs}
            style={{ ...surfaceStyles(), height: '100%' }}
            ref={overlaySurface.outerRef}
          >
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

// ---------------------------------------------------------------------------
// TemplateLayout — mounted as root prop of the main <Router>
// ---------------------------------------------------------------------------

export function TemplateLayout(
  props: ParentProps & {
    /** The space template's bag. This layout renders that template. */
    stores: Stores;
    /** The chrome bag, for the shell overlays this layout also mounts. */
    chromeStores: Stores;
    /** The bag and grants a bundle's page is drawn with — its bundle's, never chrome's unless it is WE's. */
    pageTier: (page: TemplateSchema) => { bag: Stores; grants: readonly CapabilityGroup[] };
    /** The host's own handle, for this layout's own wiring and layout arithmetic. */
    hostStores: Stores;
    /**
     * What stands in place of the space's template while the space at the address cannot be drawn —
     * the host's space gate, with the bag it is drawn with, or nothing while that is not settled.
     * Given, the template is not mounted at all: not its root, not its routes and not its panels, so
     * nothing of it reads a dataset that is not there or not a WE space. See `spaceGateFor`.
     */
    gate?: () => { node: SchemaNode; stores: Stores } | null;
  },
) {
  // `stores` is the *template* bag and is used for exactly one thing: rendering the template.
  // Everything else here — route wiring, panel geometry, theme resolution — is host work and reads
  // `host`, which still has the members a bag deliberately withholds.
  // Both bags are made once by the host and never replaced.
  const stores = untrack(() => props.hostStores);
  const templateStores = untrack(() => props.stores);

  // Wire useNavigate/useLocation (available here because we're inside <Router>) into routeStore
  const navigate = useNavigate();
  const location = useLocation();
  /*
    What the shell template is painting over the content, so floating panels clear it.

    Registered from here rather than published by the template, because a template is data and has
    no store to publish from. The host reads the declaration and folds it into the same sum a
    module's declared reserve lands in — see `moduleChrome` in ShellStore.

    Keyed on the template, and withdrawn on unmount: a shell that stops declaring a bar must stop
    reserving the band, or every panel keeps dodging chrome that is not there any more.
  */
  createEffect(() => {
    registerHostChromeReserve(
      'template',
      props.gate ? undefined : stores.templateStore.currentTemplate?.meta?.chromeReserve,
    );
  });

  /*
    The first screen is drawn once a template is on it and the space the address names is on screen
    with its record there (`firstScreenDrawn`) — the moment the Feed, when it is the opening view,
    has mounted and said it is reading. With nothing waiting, the work held since boot starts now;
    see `shared/firstScreen.ts`.
  */
  createEffect(() => {
    const space = stores.datasetStore.currentDataset();
    const drawn = firstScreenDrawn({
      templateId: stores.templateStore.currentTemplate?.id,
      spaceShown: !stores.datasetStore.isWeSpace() || !!stores.spaceStore.currentSpace(),
      // The router's own address: `routeStore` hears it from an effect below this one, so on the first
      // run it still names no space — which read as "drawn" before any space was on screen.
      segments: location.pathname.split('/').filter(Boolean),
      addresses: (segment) => !!space && datasetAddressedBy(space, segment),
    });
    if (drawn) firstScreen.drawn();
  });
  onCleanup(() => registerHostChromeReserve('template', undefined));

  /*
    What panels this interface says it has, handed to the shell to place.

    A declaration only — the shell decides what it means against a viewport the template cannot see,
    and whatever the reader has dragged outranks it. Published from here because a template is data
    and has nothing to publish from.
  */
  /**
   * The layout for where the reader actually is: the section's own suggestion, with the shell's
   * having the last word.
   *
   * Per view rather than per template because that is the unit a layout is *about* — a graph wants a
   * transcript beside it and an inbox does not, and both are sections of one interface. The active
   * one is derived rather than stored: the shell's routes are built from these same sections, so the
   * segment under the space in the URL is the section on screen.
   *
   * The shell wins on a collision. A section is portable — it renders inside interfaces it knows
   * nothing about — so what it says about the screen is a suggestion, and the interface that owns
   * the screen is the one that gets to overrule it.
   */
  const activePanels = createMemo(() => {
    const segments = stores.routeStore.segments();
    // The section on screen, matched the same way its route is, so the two agree about where you
    // are. Everything after that is `panelScope`'s, where it can be tested without a router.
    const view = stores.spaceStore.spaceViews().find((section) => segments.includes(section.segment))?.schema
      ?.meta?.panels;
    const shell = stores.templateStore.currentTemplate?.meta?.panels ?? [];
    // The app's own panels ride under the space's — `panelScope` owns the merge so the precedence
    // is testable without a layout.
    const app = stores.templateStore.appTemplate().meta?.panels ?? [];
    return panelsFor(shell, view, segments, app);
  });

  // None while the gate stands in for the template: a panel's body is the template's too.
  createEffect(() =>
    setTemplatePanels(props.gate ? [] : activePanels(), stores.templateStore.currentTemplate?.id ?? ''),
  );
  // Withdrawn when this layout leaves — unless the layout replacing it declares in the same breath.
  onCleanup(holdTemplatePanels());

  /**
   * The template's root node with its `$part` markers expanded.
   *
   * The root is a template's *chrome* — it is rendered here rather than by the router, so it is the
   * one part of an interface the route table never sees. An interface putting a module's fragment
   * in a bar that stands over every page writes it here, and until now the marker reached the
   * renderer intact and mounted nothing.
   *
   * Rendered through `createLiveSchema` (below, per template), never handed to the renderer
   * directly. `resolveParts` copies the path to every part, and the renderer reads its node once:
   * handed the copy, the chrome around a part stopped following edits.
   */
  /*
    What the root is mounted for: the template, and the root's own state and queries. A node whose
    `$localState` or `$queries` change is mounted afresh (`findMutations`), since what it holds is set
    up when it mounts; the root has no parent to swap it in, so it is keyed here instead. Without it a
    template that gained a query at its root, as an assistant's first build does, drew lists that
    never read anything until the space was opened again.
  */
  const rootKey = createMemo(() => {
    const template = stores.templateStore.currentTemplate as TemplateSchema & Record<string, unknown>;
    const id = template.id || 'empty';
    return `${id}:${JSON.stringify([template.$localState ?? null, template.$queries ?? null])}`;
  });

  const templateWithParts = (): SchemaNode => {
    // View slots first, so a view a slot draws gets its parts too — see `viewSlots.ts`.
    const slotted = expandViewSlots(stores.templateStore.currentTemplate, stores.spaceStore.slotViewPool());
    const expanded = resolveParts(slotted);
    return (Array.isArray(expanded) ? expanded[0] : expanded) ?? slotted;
  };

  // Taken back on unmount. A template switch unmounts this layout, and without the cleanup the
  // store kept navigating through the dead router — a link that silently did nothing.
  onCleanup(stores.routeStore.setNavigateFunction(navigate));
  /*
    Ask before leaving work a template's guard holds: every navigation this router makes, Back and
    Forward included, waits on the host's prompt while one is active. See `askBeforeLeaving`.
  */
  askBeforeLeaving(useStore('leaveGuards'), (message) => stores.shellStore.requestLeave(message));
  // Both halves, and `search` is not incidental: it is a separate signal on the router's location,
  // so reading it here is what makes this effect re-run when a link changes only the query — one
  // record page to the next. See `setCurrentPath`.
  createEffect(() => stores.routeStore.setCurrentPath(location.pathname, location.search));

  /*
    A shell view (settings, profile, the marketplace) opening over the template no longer ends an
    editing session: it pauses it, and closing the view returns to it as it was. Ending it was the old
    way of keeping the editor out of the way of the page on top, and each part now keeps out of the
    way by itself: the editing bar and every panel hide while a shell view is up, the selection ring
    draws only where its node can be seen, and the editor answers presses only inside the template.
    Switching template still ends the session — the editing session does that whenever the template changes.
  */

  // Scoped space theme — applied to the template content area only.
  // activeTemplateTheme() returns the editing theme (when editing in scoped mode) or the
  // space theme, and null in global mode (template inherits from documentElement).
  /*
    The scoped theme is *applied*, not merely declared.

    This used to spread `themeParametersToStyle(overrides)` into the wrapper's style, which writes the theme's
    parameters and stops there — no chroma ceilings, no legible fills, no chosen labels, no state
    directions, no corrected foregrounds. Every one of those is a measurement, and measuring needs a
    real element, so none of them could happen from a style object.

    The effect was that scoping a theme changed how the template looked. In global mode the template
    inherits documentElement, which has been through the whole pipeline; scoped, it got the raw
    parametric values — muted text at Lc 45 instead of 60, and a chroma ceiling falling back to a
    flat 0.18 for every hue. Toggling the scope switch was supposed to move the *chrome* and instead
    restyled the content, which is how it was noticed.

    Applying to the wrapper element runs the identical derivation the root gets. The one thing that
    cannot come from here is the inherited text colour, which is why `color` stays below.
  */
  let scopeEl: HTMLElement | undefined;
  let lastScopedThemeId: string | null = null;

  /*
    The template's own surface.

    This element already is the boundary — it carries THEME_SCOPE_ATTRIBUTE precisely because it
    marks where the edge of the template content is — so it becomes the container too rather than
    gaining a wrapper. That matters beyond tidiness: it is also the scroll container, and a box
    between it and the fixed viewport would have to reproduce the scrolling to keep the background
    covering the whole overflow area.

    Declared by the host and not left to templates on purpose. A container query with no container
    resolves to false *silently*, so a template's `mdUpProps` would render its base value, look
    entirely correct, and never adapt.
  */
  const templateSurface = createSurface();

  createEffect(() => {
    const td = stores.themeStore.activeTemplateTheme();
    if (!scopeEl) return;
    /*
      Hold what is on screen while the answer is still coming.

      A pinned personal theme is referenced by an id whose record loads asynchronously, so for a
      moment `activeTemplateTheme()` is a *fallback* rather than the theme asked for. Painting it
      here is what produced the white flash between the boot screen and the pinned theme — the token
      CSS's `:root` defaults are the light theme, so the fallback is about as visible as a wrong
      answer can be. Doing nothing leaves the template inheriting the document, which is already
      wearing something sensible.
    */
    if (stores.themeStore.templateThemePending()) return;
    if (!td) {
      // Global mode: the wrapper must go back to *inheriting* the document theme. Writing a default
      // palette here instead would cut it off from the root — see `clearThemeVars`.
      clearThemeVars(scopeEl);
      lastScopedThemeId = null;
      return;
    }
    // Both sides, for `applyThemeVars` to choose between — see `applyThemeToDOM` in ThemeStore.
    const overrides = parseOverrides(td.overrides);
    if (isValidThemeKey(td.id) && !overrides.themeName) overrides.themeName = td.id;
    // Editing keeps the id and changes parameters; switching changes the id. Only the second
    // cross-fades — the same distinction the document root makes, and for the same reason.
    const isSwitch = td.id !== lastScopedThemeId;
    lastScopedThemeId = td.id;
    applyThemeVars(scopeEl, overrides, { crossFade: isSwitch });
  });

  const spaceThemeStyle = createMemo((): Record<string, string> => {
    const td = stores.themeStore.activeTemplateTheme();
    if (!td) return {};
    return {
      /**
       * Re-resolve the inherited text colour against this wrapper's own tokens.
       *
       * The global stylesheet sets `color: var(--we-role-text)` on `html, body, #root`. A custom
       * property is substituted where the declaration lives, so that resolves against
       * documentElement — the *personal* theme in scoped mode — and then inherits down as a
       * finished colour. Re-declaring the token on this wrapper does not re-run that substitution,
       * so a light space under a dark personal theme rendered light surfaces with white text on
       * anything that did not set its own colour.
       *
       * It must name the same thing the global rule does, which is now the role rather than a scale
       * position — otherwise a space theme pinning `text` would be overridden here by the scale,
       * for every element that inherits rather than setting its own colour, which is most of them.
       *
       * `background-color` needs no equivalent: it does not inherit, so the wrapper's own surfaces
       * paint from the tokens it declares.
       */
      color: 'var(--we-role-text)',
    };
  });

  const spaceThemeName = createMemo(() => {
    const td = stores.themeStore.activeTemplateTheme();
    if (!td) return undefined;
    const overrides = parseOverrides(td.overrides);
    return overrides.themeName ?? (isValidThemeKey(td.id) ? td.id : undefined);
  });

  const rightOffset = () => computeRightOffset(stores);
  const leftOffset = () => computeLeftOffset(stores);
  const topOffset = () => computeTopOffset(stores);
  const bottomOffset = () => computeBottomOffset(stores);

  return (
    <>
      {/* Content viewport — offset from the shell sidebar, the editor panels, and any docked module.
          Sized by its four offsets rather than by `height: 100vh`, so a dock on the top or bottom
          edge takes room from it the same way one on the left or right does. */}
      <Column
        position="fixed"
        top={topOffset()}
        bottom={bottomOffset()}
        left={leftOffset()}
        right={rightOffset()}
        // Suspended during either kind of drag, so the viewport edge tracks the cursor exactly rather
        // than lagging a third of a second behind it.
        transition={
          panelResizing() || stores.layoutStore.dockResizing()
            ? 'none'
            : 'top 300ms ease, right 300ms ease, bottom 300ms ease, left 300ms ease'
        }
      >
        {/*
          Main template content, and the scoped space theme.

          These are one element on purpose. The theme used to live on a `display: contents` div
          inside this one, which declares the space's CSS vars but generates no box — so it could
          never paint, and the scroll container had no background at all. Everything the template's
          own content did not cover fell through to the canvas, which `html, body, #root` paints
          from documentElement's tokens: the *shell* theme. Scrolling past a template that sized
          itself to the viewport showed exactly that.

          A scrolling element's background covers its whole scrollable overflow area rather than
          just the visible box, so painting here — from vars declared here — means no template can
          leak the shell's background however it handles its own height. Overlays are siblings, so
          they correctly stay on the shell theme.
        */}
        <Column
          display="block"
          position="absolute"
          top="0"
          left="0"
          width="100%"
          height="100%"
          zIndex={1}
          visibility={stores.appStore.activeAppId() ? 'hidden' : 'visible'}
          pointerEvents={stores.appStore.activeAppId() ? 'none' : 'auto'}
          overflow="auto"
          scrollbarGutter="stable"
          // The surface a template is painted on, so it is the `page` role rather than the scale
          // position that happened to look right in the two themes that existed. It carries
          // `data-we-theme` on the same element, which is what makes the difference visible: a
          // space theme pinning `page` restyled everything it owned and left this — its own
          // backing — a shade off, showing as a frame around a template that did not fill the
          // viewport. Defaults to `neutral-50`, exactly what was here.
          bg="page"
          data-we-theme={spaceThemeName()}
          // The boundary a scoped theme's CSS is confined to — see THEME_SCOPE_ATTRIBUTE. Always
          // present, not conditional on there being a scoped theme: it marks where the edge of the
          // template content is, which is true whether or not anything is currently scoped to it.
          {...{ [THEME_SCOPE_ATTRIBUTE]: '' }}
          // What the visual editor may select from — the template's own content. See EDIT_SURFACE_ATTR.
          {...{ [EDIT_SURFACE_ATTR]: '' }}
          // …and the boundary a template's *size* is measured against, which is the same edge.
          {...templateSurface.outerAttrs}
          // The element a scoped theme is applied to — see the effect above.
          ref={(el: HTMLElement) => {
            scopeEl = el;
            templateSurface.outerRef(el);
          }}
          styles={{ ...spaceThemeStyle(), ...surfaceStyles() }}
        >
          {/*
            The boundary that matters most, and note what is *outside* it: the sidebar, the shell
            overlays and the template switcher. A template that throws becomes a panel with a
            message in it, and the app is still an app — the user can switch template, leave the
            space, or open settings. Without this, Solid unmounts the whole tree on any uncaught
            throw, so somebody else's template blanked the window and took the way out with it.
          */}
          {/*
            Where the tier lands. Zero-size and out of flow, because an element cannot query itself
            and this is something inside that can. CSS decides which tier this surface is at and
            writes it here; the store reads the answer back, so `$surface.tier` and the children's
            `*UpProps` are the same decision rather than two that agree most of the time.
          */}
          <div {...templateSurface.tierAttrs} ref={templateSurface.tierRef} />
          <TemplateBoundary
            what="this space's template"
            action={
              <we-button variant="ghost" onClick={() => props.hostStores.shellStore.openView('settings', '/apps')}>
                Choose another template
              </we-button>
            }
          >
            <Show
              when={!props.gate && rootKey()}
              keyed
              fallback={
                /*
                  The space gate, in the template's place and on its surface: the same box, theme and
                  measure, with WE's registry, since what it places are WE's own parts.
                */
                <Show when={props.gate?.()} keyed>
                  {(gate) => (
                    <RouteSurface.Provider value={templateSurface.surface}>
                      <RenderSchema
                        node={gate.node}
                        stores={gate.stores}
                        registry={chromeComponentRegistry}
                        context={{ surface: templateSurface.surface }}
                      />
                    </RouteSurface.Provider>
                  )}
                </Show>
              }
            >
              {(_template) => (
                /*
                  The template's routes are rendered into `props.children` below, each through a pass
                  of its own that inherits none of this context — so the surface goes to them as a
                  Solid context as well. Without it `surface.tier` was undefined in every route.

                  One live copy per template, so a switch starts afresh and only edits are diffed.
                */
                <RouteSurface.Provider value={templateSurface.surface}>
                  <RenderSchema
                    node={createLiveSchema(templateWithParts)}
                    stores={templateStores}
                    registry={registry}
                    /*
                  `$nav` so a template's own chrome can navigate relatively.

                  Chrome lives in the template's root node, which is rendered here rather than by
                  the router — so it has no route to take a base depth from, and a relative path in
                  it reached the router as written and landed on the catch-all. A self-routing
                  template's nav strip is chrome, and its links are to its own screens, so the base
                  it wants is the space it is mounted under.

                  `SPACE_ROUTE_DEPTH` rather than a literal 2, derived from the path the host mounts
                  every template at. Harmless for the marker kind, whose chrome uses absolute paths
                  because its links cross spaces.
                */
                    context={{ surface: templateSurface.surface, $nav: { baseDepth: SPACE_ROUTE_DEPTH } }}
                    // For the template's panels, which are docked outside this tree.
                    onScope={publishTemplateScope}
                    children={props.children}
                  />
                </RouteSurface.Provider>
              )}
            </Show>
          </TemplateBoundary>
        </Column>

        {/*
          What the host draws over the space (`SPACE_COVER_ANCHOR`): the new space's assistant. In
          the space's area rather than the window, above the template and below the shell overlay
          further down, so settings, a profile or the marketplace open over it exactly as they open
          over the space, and an app on screen in the space's place hides it with the template. Not
          while the gate stands in for the template: there is no space here to be over.

          Takes no pointer itself; what is drawn here takes it where it needs it.
        */}
        <Show when={!props.gate}>
          <Column
            position="absolute"
            top="0"
            left="0"
            width="100%"
            height="100%"
            zIndex={2}
            pointerEvents="none"
            visibility={stores.appStore.activeAppId() ? 'hidden' : 'visible'}
          >
            <For each={untrack(() => slotRegistry.nodesFor(SPACE_COVER_ANCHOR))}>
              {(node) => <RenderSchema node={node} stores={props.chromeStores} registry={chromeComponentRegistry} />}
            </For>
          </Column>
        </Show>

        {/* The visual editor's annotations. Portalled to a layer of its own above the panels, since
            the template draws inside panels as well as here — see EditorOverlay. Fetched with the
            rest of the editing surface, so a session that never edits never downloads it. */}
        <EditorOverlay />

        {/* Shell overlay rendered above the template */}
        <Show when={stores.shellStore.activeView()} keyed>
          {(shellViewId) => {
            // `null` means this build has no such view — an unknown id, or the schema-test harness
            // in a production build. Otherwise an accessor: already filled for the ordinary views,
            // and filled a frame later for one whose chunk is being fetched. See `resolveShellView`.
            const view = resolveShellView(shellViewId, {
              page: stores.templateStore.bundlePage,
              aboutPage: stores.templateStore.brand().aboutPage,
            });
            if (!view) return null;
            return (
              <Column
                display="block"
                position="absolute"
                top="0"
                left="0"
                width="100%"
                height="100%"
                zIndex={11}
                overflow="auto"
                // Reserve the scrollbar gutter permanently. Without this, any shell view whose
                // content crosses the viewport height gains and loses its scrollbar as content
                // changes, and every reflow shifts the whole page horizontally. Most visible in the
                // benchmark runner, which swaps between routes of wildly different heights, but it
                // affects any shell view with variable-length content.
                scrollbarGutter="stable"
              >
                {/* A fault in settings or the marketplace must not take the space behind it down. */}
                <TemplateBoundary
                  what={shellViewId}
                  action={
                    <we-button variant="ghost" onClick={() => stores.shellStore.closeView()}>
                      Close
                    </we-button>
                  }
                >
                  {/* The overlay's box is painted while the chunk arrives, so a lazy view opens
                      onto the surface it is about to fill rather than onto the template behind it. */}
                  {/* Keyed: the overlay is built for one view, so another view is a new overlay rather than
                      the last one's schema and stores under a new name. */}
                  <Show when={view()} keyed>
                    {(entry) => {
                      if (!entry.page)
                        return (
                          <ShellOverlayInner
                            stores={stores}
                            chromeStores={props.chromeStores}
                            grants={CHROME_TIER}
                            view={entry}
                          />
                        );
                      /*
                        A page is drawn with its bundle's grants as they are now: narrowed or taken
                        away while it is open, it is drawn again with what is agreed, rather than
                        keeping what it was opened with. Compared as the groups, so a settings write
                        that leaves them as they were draws nothing again.
                      */
                      const tier = createMemo(() => props.pageTier(entry.schema), undefined, {
                        equals: (a, b) => a.grants.join() === b.grants.join(),
                      });
                      return (
                        <Show when={tier()} keyed>
                          {(drawn) => {
                            // What the page previewed goes with it, closed or drawn again.
                            onCleanup(() => dropPreviews(drawn.bag));
                            return (
                              <ShellOverlayInner
                                stores={stores}
                                chromeStores={drawn.bag}
                                grants={drawn.grants}
                                view={entry}
                              />
                            );
                          }}
                        </Show>
                      );
                    }}
                  </Show>
                </TemplateBoundary>
              </Column>
            );
          }}
        </Show>
      </Column>
    </>
  );
}
