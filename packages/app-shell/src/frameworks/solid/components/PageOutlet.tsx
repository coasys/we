/**
 * PageOutlet — what a template's `$page` node becomes: the template's routes, drawn at `path`, under an
 * address of their own.
 *
 * A panel can hold a page of the space — the Feed, a call, a record type — that stays where it is put
 * while the main view goes elsewhere. So the page has its own router: a `MemoryRouter` opened at
 * `path`, and a route store over it (`createShellRouteStore`, the one the shell overlay uses, here
 * with the space's depth as its root), which fills `navigation.params`, `segments`, `templateSegments`
 * and `navigate` / `setParam` for everything inside. A link in the page moves the page; the window's
 * address, and the main view, stay put. `navigation.spacePath` is the space's still, so the same
 * `navigation.spacePath + '/calls'` leads to the same place from either.
 *
 * The routes are the template's own, and so is the bag: the template's grants, its undo stacks, with
 * the route store and the router binding behind `syncParam` replaced. See `TemplatePages` in
 * `templateBag.ts` for what the provider lends.
 *
 * The page's address is not kept: closing the panel and opening another starts at its `path`, as a
 * panel's own state does. Rendering without a template mounted draws nothing.
 */
import { type TemplatePages, templatePages } from '@shared/registries/templateBag';
import { templateRootDepth } from '@shared/stores/RouteStore';
import { createShellRouteStore } from '@shared/stores/ShellRouteStore';
import { createMemoryHistory, MemoryRouter, Route, useLocation, useNavigate } from '@solidjs/router';
import { solidReactivity } from '@we/reactivity-solid';
import { createEffect, type JSX, onCleanup, type ParentProps, untrack } from 'solid-js';

import { buildRoutes } from '../utils/buildRoutes';

/** The page's router binding: the store learns the router's location, as `ShellRouterRoot` does for the overlay. */
function PageRouterRoot(props: ParentProps<{ store: ReturnType<typeof createShellRouteStore> }>): JSX.Element {
  const store = untrack(() => props.store);
  const navigate = useNavigate();
  const location = useLocation();
  onCleanup(store.setNavigateFunction(navigate));
  createEffect(() => store.setCurrentPath(location.pathname));
  createEffect(() => store.setSearch(location.search));
  return <>{props.children}</>;
}

/** The address a page opens at: `path`, with `query`'s entries as its query string. */
export function pageAddress(path: unknown, query: unknown): string {
  const base = typeof path === 'string' && path ? path : '/';
  if (!query || typeof query !== 'object') return base;
  const entries = Object.entries(query as Record<string, unknown>).filter(
    ([, value]) => value !== undefined && value !== null && value !== '',
  );
  if (!entries.length) return base;
  const search = new URLSearchParams(entries.map(([name, value]) => [name, String(value)]));
  return `${base}${base.includes('?') ? '&' : '?'}${search.toString()}`;
}

type PageProps = { path?: string; query?: Record<string, unknown> };

export function PageOutlet(props: PageProps): JSX.Element {
  const pages = templatePages();
  return <>{pages && <PageAt {...props} pages={pages} />}</>;
}

/** The page itself, once there is a template to draw it from. */
function PageAt(props: PageProps & { pages: TemplatePages }): JSX.Element {
  const pages = untrack(() => props.pages);
  // The address the page is opened at, fixed for its life: another page is another panel instance.
  const at = untrack(() => pageAddress(props.path, props.query));
  const routeStore = createShellRouteStore({ reactivity: solidReactivity, at, rootDepth: templateRootDepth(at) });
  const bag = pages.bag(routeStore);
  onCleanup(() => pages.release(bag));
  const history = createMemoryHistory();
  history.set({ value: at, replace: true, scroll: false });
  return (
    <MemoryRouter
      history={history}
      root={(rootProps) => <PageRouterRoot store={routeStore}>{rootProps.children}</PageRouterRoot>}
    >
      {buildRoutes(bag, pages.routes())}
      <Route path="*" component={() => null} />
    </MemoryRouter>
  );
}

export default PageOutlet;
