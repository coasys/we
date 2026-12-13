/**
 * What a route store holds whichever router it sits over: the path the router reports, the query it
 * carries, the segments and the page they make, the router's lent `navigate`, and the address a
 * navigation asks for.
 *
 * The app's `RouteStore` sits over the window's address and the overlay's `ShellRouteStore` over a
 * memory router of its own, and they differ in exactly two things: where a query parameter is written
 * (the window's history, or a navigation of the memory router) and what a bare path restores (the
 * app remembers each page's query, the overlay nothing). Everything else was the same code twice; it
 * is here, once, on the reactivity port.
 */
import type { ReactivityPort } from '@we/reactivity';
import { resolvePath } from '@we/schema-shared';

import { distinctSignal } from '../distinctSignal';

/**
 * The host router's own navigation: a path (or, for a router that keeps history, a delta) and the
 * router's options. Typed here rather than taken from a router, so the store names none.
 */
export type NavigateFunction = (to: string | number, options?: Record<string, unknown>) => void;

/** What `navigate` takes beside the path. */
export type NavigateOptions = {
  query?: Record<string, unknown>;
  /** The route a relative path is from, as its depth in segments. The renderer supplies it. */
  base?: { depth: number };
  /**
   * The address exactly as written: no remembered query string is put back, and the same path under
   * a different query is a different place. For going to what a page draws with nothing in its query.
   */
  fresh?: boolean;
  /**
   * `false` leaves behind the parameters the space keeps across navigation (`meta.keepParams`, a
   * reader's view choices) — for a link that means to change how the space is looked at, such as one
   * out of a canvas mode onto a record's own page. See `withKeptParams`.
   */
  keep?: boolean;
} & Record<string, unknown>;

/** `to` resolved from `here`, for a router whose template root is `root` segments deep. */
export function resolveNavigation(to: string, here: string, root: number, base?: unknown): string {
  const depth = (base as { depth?: unknown } | undefined)?.depth;
  return resolvePath(to, here, { depth: typeof depth === 'number' ? depth : root, root });
}

/**
 * A query value as the text the address carries. A list is comma-joined, which is what `split()`
 * reads back; an object is written as JSON rather than as "[object Object]".
 */
function paramText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
  if (Array.isArray(value)) return value.map(paramText).join(',');
  return JSON.stringify(value) ?? '';
}

/**
 * Query values as a query string, without its `?`. Empty values are left out.
 *
 * `:` and `/` left as they are. Both are legal in a query, and a record id is a URI, so encoding
 * them turned `?call=scheme://obj/x` into `?call=scheme%3A%2F%2Fobj%2Fx` — the same call written two
 * ways, depending on whether a link or `setParam` wrote it. Every reader decodes either form alike.
 */
export function queryString(values: URLSearchParams | Record<string, unknown>): string {
  const search = new URLSearchParams();
  const entries = values instanceof URLSearchParams ? [...values] : Object.entries(values);
  for (const [name, value] of entries) {
    if (value !== null && value !== undefined && value !== '') search.set(name, paramText(value));
  }
  return search.toString().replace(/%3A/gi, ':').replace(/%2F/gi, '/');
}

/** Two query records with the same parameters, each holding the same value. */
function sameParams(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

/**
 * The address `navigate(to, options)` asks for, from `here` in a router whose template root is `root`
 * segments deep: `to` resolved, with `query` written for the caller. The rest of `options` is the
 * router's (`replace`, `state`), or undefined when there is none.
 */
export function navigationTarget(
  to: string,
  options: NavigateOptions | undefined,
  here: string,
  root: number,
): { path: string; fresh: boolean; stated: boolean; routerOptions: Record<string, unknown> | undefined } {
  const { query, base, fresh, keep: _keep, ...routerOptions } = options ?? {};
  const resolved = resolveNavigation(to, here, root, base);
  const written = query && typeof query === 'object' ? queryString(query) : '';
  return {
    path: written ? `${resolved}${resolved.includes('?') ? '&' : '?'}${written}` : resolved,
    fresh: Boolean(fresh),
    // A `query` passed at all states the query, even one whose values are all empty: `{ q: '' }`
    // clears `q`, and must not read as a bare path that brings back the query last seen there.
    stated: Boolean(query && typeof query === 'object') || resolved.includes('?'),
    routerOptions: Object.keys(routerOptions).length ? routerOptions : undefined,
  };
}

/**
 * A router's state, starting at `path` and `params`. `notReady` is what `go` warns when nothing has
 * lent a `navigate` yet.
 */
export function createRouterState(
  reactivity: Pick<ReactivityPort, 'signal' | 'memo' | 'untrack'>,
  initial: { path: string; params: Record<string, string>; notReady: string },
) {
  const { signal, memo, untrack } = reactivity;
  /*
    Compared before they are written rather than left to the signal, because whether an equal write
    wakes the readers of `segments` and `params` is not something the port promises. Pressing a card
    that is already selected writes the same parameters again, and every reader of `params` — each
    query naming the selection among them — re-ran and resubscribed for it.
  */
  const [currentPath, setCurrentPath] = distinctSignal(reactivity, initial.path);
  const [params, setParams] = distinctSignal(reactivity, initial.params, sameParams);
  const [navigateFunction, setNavigateFunction] = signal<NavigateFunction | null>(null);

  /** Lend the router's `navigate`, and take it back again — but only if it is still the one that was lent. */
  function provideNavigate(navigate: NavigateFunction): () => void {
    setNavigateFunction(navigate);
    return () => {
      if (untrack(navigateFunction) === navigate) setNavigateFunction(null);
    };
  }

  const segments = memo(() => currentPath().split('/').filter(Boolean));
  // The path, and the record the page is about when the query names one — see `RouteStore.page`.
  const page = memo(() => {
    const id = params().id;
    return id ? `${currentPath()}?${queryString({ id })}` : currentPath();
  });

  /** Hand `to` to the router's `navigate`, or warn that there is none yet. */
  function go(to: string | number, options?: Record<string, unknown>) {
    const nav = navigateFunction();
    if (nav) nav(to, options);
    else console.warn(initial.notReady);
  }

  return { currentPath, setCurrentPath, params, setParams, segments, page, provideNavigate, go };
}

/**
 * A navigation inside one space, carrying the address parameters that space keeps.
 *
 * A space template names parameters that describe how its reader is looking rather than what at —
 * Coasys's Page or Canvas (`view`) — in `meta.keepParams`, and every reader's choice of a view for a
 * view slot (`view-<slot>`) is kept as well. Each was carried by hand before, on every link the
 * template wrote, and a link written without it — a navigation from outside the template — dropped
 * the reader back to the default.
 *
 * Only within the space: leaving it is leaving how it was being looked at. A parameter the target
 * names itself, even empty, is the target's.
 */
export function withKeptParams(
  path: string,
  here: string,
  params: Record<string, string>,
  kept: readonly string[],
): string {
  const [pathname, search = ''] = path.split('?');
  const space = (at: string) => {
    const [first, second] = at.split('/').filter(Boolean);
    return first === 'space' && second ? `/space/${second}` : null;
  };
  const from = space(here);
  if (!from || space(pathname) !== from) return path;
  const query = new URLSearchParams(search);
  let added = false;
  for (const [name, value] of Object.entries(params)) {
    if (!value || query.has(name)) continue;
    if (!kept.includes(name) && !name.startsWith('view-')) continue;
    query.set(name, value);
    added = true;
  }
  if (!added) return path;
  return `${pathname}?${queryString(query)}`;
}
