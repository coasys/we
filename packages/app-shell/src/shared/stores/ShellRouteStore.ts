/**
 * ShellRouteStore
 *
 * Provides an isolated RouteStore for the shell overlay (profile, settings, schema-tests,
 * about), and for a `$page` — a page of the template drawn in a panel at an address of its own.
 * Uses a <MemoryRouter> so that navigation never touches the browser URL.
 *
 * ## Why a separate router at all — a trust boundary, not a convenience
 *
 * Templates declare their own route tables, and templates install from strangers. `templateAcceptance`
 * vets structure and the store members a template may name; it does not inspect paths. So a template
 * sharing the browser Router's coordinate space could declare `/settings` and render whatever it
 * liked there. Out here that is not expressible.
 *
 * The quieter version of the same point: a surface you use to *fix* a bad template must not be
 * rendered by that template's route table. Settings has to look the same whichever template is
 * loaded, including a broken one, including one mid-install.
 *
 * Keeping the space mounted underneath is the other reason and the one usually given first, but it
 * is the weaker of the two — a cost people talk themselves out of, where a boundary is not. Both are
 * real: the overlay paints over a template that stays mounted, so a running call, a scroll position
 * and a half-typed draft all survive somebody opening their settings.
 *
 * The costs are accepted rather than overlooked: Back does not close an overlay and a reload does
 * not reopen it. See `docs/architecture/routing-and-view-state.md` for the shape a shareable
 * settings link would take if one is ever wanted — it is not a URL for this state.
 *
 * Mirrors the main template system's RouteStore + <Router>:
 * - createShellRouteStore makes the store, once per overlay, where the overlay is built
 * - the host's router binding (`ShellRouterRoot` under Solid, mounted as the <MemoryRouter> root) is
 *   handed that store and fills it from the router's location — exactly as the layout does for the
 *   main Router.
 *
 * Written against the reactivity port and nothing else, so it runs under any host.
 */
import type { ReactivityPort } from '@we/reactivity';

import { createRouterState, type NavigateOptions, navigationTarget, queryString } from './routerState';
import type { RouteStore } from './RouteStore';

/**
 * The shell's store, plus the one setter only the host's router binding may call.
 *
 * The query string has to come from the MemoryRouter's location rather than `window.location`,
 * which is the whole reason this store exists separately: the overlay's URL is deliberately not
 * the browser's. Everything but the binding reads it as a {@link RouteStore}.
 *
 * A type alias rather than an interface: it is `routeStore` to the overlay's templates, not a store
 * of its own, so it is not described to them under a name of its own.
 */
export type ShellRouteStore = RouteStore & {
  setSearch: (search: string) => void;
};

/**
 * The overlay's route store, made by whatever renders the overlay and handed to its router
 * binding. The signals inside start empty; the binding fills them once it is mounted inside the
 * MemoryRouter.
 */
export function createShellRouteStore({
  reactivity,
  at = '/',
  rootDepth = 0,
}: {
  reactivity: ReactivityPort;
  /**
   * Where the store starts, path and query: a `$page` is opened at an address, which is its state
   * until it navigates. The overlay starts at its root.
   */
  at?: string;
  /**
   * How many leading segments are the template's root, as `templateRootDepth` counts them for the
   * window's address. A page draws the template's routes under the space's own address, so its
   * `templateSegments` start after the space as the window's do; the overlay's paths are its own, so 0.
   */
  rootDepth?: number;
}): ShellRouteStore {
  const { untrack, memo } = reactivity;
  const start = at.includes('?') ? at.slice(0, at.indexOf('?')) : at;
  const router = createRouterState(reactivity, {
    path: start,
    params: Object.fromEntries(new URLSearchParams(at.includes('?') ? at.slice(at.indexOf('?')) : '')),
    notReady: 'ShellRouteStore: navigate called before router was ready',
  });
  const { currentPath, params, segments, page, go } = router;
  const templateSegments = memo(() => segments().slice(rootDepth));
  /** The query the memory router's location carries, as the binding reports it. */
  const setSearch = (search: string) => router.setParams(Object.fromEntries(new URLSearchParams(search)));

  /**
   * As `RouteStore.navigate`: a relative path is resolved, `query` is written for the caller, the
   * rest goes to the router. Against the overlay's own address, whose root is its `/`: resolving
   * against the browser's would put an overlay link under whatever page is behind the overlay.
   * `fresh` is already how this one works: the overlay remembers no query to put back.
   */
  function navigate(to: string, options?: NavigateOptions) {
    const { path, routerOptions } = navigationTarget(to, options, currentPath(), rootDepth);
    /*
      The query first, before the router draws the page: a page's `syncParam` state reads the address
      once, as it is set up, and the binding only reports the new location after the page is drawn.
      Without this a link to `/examples?mood=calm` set up its page from the query of the page it left.
    */
    if (typeof path === 'string') setSearch(path.includes('?') ? path.slice(path.indexOf('?')) : '');
    go(path, routerOptions);
  }

  /**
   * Writes one query parameter by navigating the memory router.
   *
   * The main `RouteStore` reaches for `history.replaceState` here so the route tree does not
   * re-resolve on a param-only change. That is not available to a MemoryRouter — its location is
   * not the browser's — so this navigates instead, and `replace` keeps it out of the overlay's
   * history the same way. The overlay's route tree is small enough that re-resolving costs
   * nothing worth engineering around.
   */
  function setParam(name: string, value: string | null, options?: { push?: boolean }) {
    const next = new URLSearchParams(untrack(params));
    if (value === null || value === undefined || value === '') next.delete(name);
    else next.set(name, value);
    const query = queryString(next);
    go(`${untrack(currentPath)}${query ? `?${query}` : ''}`, { replace: !options?.push });
  }

  const store: ShellRouteStore = {
    currentPath,
    segments,
    /*
      The same thing as `segments` for the overlay, which has no space prefix to sit below — its
      paths are its own from the first segment. A page opened in a space strips the space off, as the
      window's store does.
    */
    templateSegments,
    params,
    page,
    setNavigateFunction: router.provideNavigate,
    setCurrentPath: router.setCurrentPath,
    // The overlay is not a space, so there is nothing to keep across its navigations.
    setKeptParams: () => {},
    setSearch,
    navigate,
    setParam,
    /*
      The overlay's own history, not the browser's.

      `history.back()` would take the *page behind the overlay* back a step, which is the wrong
      stack entirely — an overlay is a memory router, so going back inside it means navigating this
      router. `navigate(-1)` is how a memory router expresses that, and at the start of its history
      it does nothing, which matches what the browser does.
    */
    back: () => go(-1),
  };

  return store;
}
