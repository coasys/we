/**
 * buildRoutes
 *
 * Recursively converts a RouteSchema tree into nested SolidJS <Route> JSX.
 *
 * Layout routes (routes with both `children` schema and sub-`routes`) become
 * SolidJS layout routes — the parent component stays mounted while only the
 * outlet swaps on sub-navigation.
 *
 * Routes marked `keepAlive: true` are rendered permanently inside their parent
 * layout and CSS-toggled (display: contents / none), so their component tree
 * (e.g. CesiumGlobe) never unmounts when navigating to sibling routes.
 *
 * Stub <Route> components are emitted for keepAlive paths so the router matches
 * them without 404, while the real content lives in the persistent div.
 */
import type { Stores } from '@shared/stores/storeBag';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { Navigate, Route, useParams, useSearchParams } from '@solidjs/router';
import type { RouteSchema, SchemaNode } from '@we/schema-shared';
import { type ComponentRegistry, RenderSchema } from '@we/schema-solid';
import { RECORD_ROUTE_PATH } from '@we/template-views';
import type { JSX, ParentProps } from 'solid-js';
import { createContext, createMemo, For, Show, untrack, useContext } from 'solid-js';

/**
 * The surface a route's schema measures itself against — the box its template is drawn in.
 *
 * A route is rendered through its own `RenderSchema` pass, so it inherits nothing from the template
 * around it: the render context is a plain object handed to each pass, and `buildRoutes` used to hand
 * a route only its `$nav`. So `surface.tier` and `surface.width` — documented as answered wherever the
 * host mounts a schema — read as undefined inside every route, silently: a condition on the tier was
 * simply never true, which is how a header's labels stayed hidden on the widest board.
 *
 * A Solid context rather than another parameter, because the surface is created by the layout the
 * router renders *into* (`TemplateLayout`), which is below the point the route table is built. Route
 * components run under that layout's owner, so they can read what it provides.
 */
export const RouteSurface = createContext<unknown>();

/** A route pass's render context: its navigation depth, and the surface where there is one. */
function routeContext(baseDepth: number): Record<string, unknown> {
  const surface = useContext(RouteSurface);
  return surface ? { surface, $nav: { baseDepth } } : { $nav: { baseDepth } };
}

/**
 * The address's segments, as the bag the routes render against names them.
 *
 * Every caller hands this a template's bag, never the raw stores, and in a bag the address is the
 * navigation contract's: `navigation.segments`. Under `routeStore` it is absent, so reading it there
 * threw as soon as a template had a keepAlive route, and the section never drew. A tagged accessor
 * is called; a plain list (a test's fake) is read as it is.
 */
function addressSegments(stores: Stores): readonly string[] {
  const segments = (stores.navigation as { segments?: unknown } | undefined)?.segments;
  const value = typeof segments === 'function' ? (segments as () => unknown)() : segments;
  return Array.isArray(value) ? (value as string[]) : [];
}

/**
 * A route the host adds beside a template's own, which may say what makes it a different page.
 *
 * `pageIdentity` names the query parameters that say which record the page is of — the record page's
 * `id`. When one of them changes, or a path parameter does, the page is drawn afresh rather than
 * handed the new address: the router keeps a route's component while only its parameters change, so
 * without this a page went on holding the last record's state — a draft typed into one call's box was
 * still there on the next call's page, and sending it posted into the wrong call. Any other parameter
 * changing is the same page, and its state stays.
 *
 * The host's alone. A template's routes do not carry it: which of a template's parameters name what
 * its page is of is the template's to say, and nothing in the format says it yet.
 */
export type HostRoute = RouteSchema & { pageIdentity?: readonly string[] };

/** The host's page for one record, drawn with `body`: at the record address, and a page per record. */
export const recordRoute = (body: SchemaNode): HostRoute => ({
  ...body,
  path: RECORD_ROUTE_PATH,
  pageIdentity: ['id'],
});

export type ParentStackItem = { node: RouteSchema; fullPath: string; baseDepth: number };

export function buildRoutes(
  stores: Stores,
  routes: RouteSchema[],
  parentPath = '',
  parentStack: ParentStackItem[] = [],
  /*
    Which registry the route's nodes render against — the template's by default, chrome's where the
    caller mounts host-authored schema (shell views). A template's routes never carry the extra
    components: which bag and which registry answer the same question.
  */
  registry: ComponentRegistry = componentRegistry,
): JSX.Element[] {
  return routes.map((route) => {
    // Compute full path for baseDepth and absolute redirect resolution
    const fullPath =
      route.path === '/' && parentPath
        ? parentPath
        : parentPath + (route.path.startsWith('/') || !parentPath ? '' : '/') + route.path;
    const baseDepth = fullPath.split('/').filter(Boolean).length;

    // Redirect routes navigate immediately without rendering content.
    if (route.redirect) {
      const isRelative = route.redirect.startsWith('./') || route.redirect.startsWith('../');
      const target = isRelative ? route.redirect : parentPath + route.redirect;
      return <Route path={route.path} component={() => <Navigate href={target} />} />;
    }

    if (route.routes?.length) {
      // Layout route: stays mounted while sub-routes change.
      // Split THIS route's OWN children into keepAlive leaves vs normal routes.
      // keepAlive children are rendered persistently and CSS-toggled;
      // normal children go through the router outlet.
      const childDepth = fullPath.split('/').filter(Boolean).length + 1;
      const childKeepAliveRoutes = route.routes.filter((r) => r.keepAlive && !r.redirect && !r.routes?.length);
      const childNormalRoutes = route.routes.filter((r) => !r.keepAlive || r.redirect || r.routes?.length);

      const component = (props: ParentProps) => {
        const layout = RenderSchema({
          node: route,
          stores,
          registry,
          context: routeContext(baseDepth),
          /*
            Inject outlet + keepAlive children into the { type: '$routes' } slot.

            A getter, so they are built where the outlet is drawn — inside this route's pass, which
            is what lets the routes nested here see this route's local state. Built here as an
            argument, they were made before the pass began and saw only the scope around it.
          */
          get children() {
            return (
              <>
                {/* Always-mounted keepAlive routes — hidden when not active */}
                <For each={childKeepAliveRoutes}>
                  {(kaRoute) => {
                    const kaPath = fullPath + kaRoute.path;
                    const kaDepth = kaPath.split('/').filter(Boolean).length;
                    const kaContent = RenderSchema({
                      node: kaRoute,
                      stores,
                      registry,
                      context: routeContext(kaDepth),
                    });
                    // Active when the URL segment at childDepth-1 matches this route's path segment
                    const segmentIndex = childDepth - 1;
                    const routeSegment = kaRoute.path.replace(/^\//, '');
                    const isActive = () => addressSegments(stores)[segmentIndex] === routeSegment;
                    return (
                      <div
                        style={{
                          display: isActive() ? 'contents' : 'none',
                          width: '100%',
                          height: '100%',
                        }}
                      >
                        {kaContent}
                      </div>
                    );
                  }}
                </For>
                {/* Normal outlet — non-keepAlive routes render here */}
                {props.children}
              </>
            );
          },
        });
        return parentStack.reduceRight<JSX.Element>((child, meta) => {
          return RenderSchema({
            node: meta.node,
            stores,
            registry,
            context: routeContext(meta.baseDepth),
            children: child,
          });
        }, layout);
      };

      // Emit stub Routes for keepAlive children so the router matches their paths
      // without 404; the actual content lives in the persistent CSS-toggled divs above.
      const keepAliveStubs = childKeepAliveRoutes.map((r) => <Route path={r.path} component={() => null} />);
      const childRoutes = buildRoutes(stores, childNormalRoutes, fullPath, [], registry);
      return (
        <Route path={route.path} component={component}>
          {keepAliveStubs}
          {childRoutes}
        </Route>
      );
    }

    // Normal leaf route
    const draw = () => {
      const leaf = RenderSchema({ node: route, stores, registry, context: routeContext(baseDepth) });
      return parentStack.reduceRight<JSX.Element>((child, meta) => {
        return RenderSchema({
          node: meta.node,
          stores,
          registry,
          context: routeContext(meta.baseDepth),
          children: child,
        });
      }, leaf);
    };
    const identity = (route as HostRoute).pageIdentity;
    if (!identity?.length) return <Route path={route.path} component={draw} />;

    // A page of one record: drawn afresh for the next — see `HostRoute`.
    const component = () => {
      const params = useParams();
      const [search] = useSearchParams();
      const page = createMemo(() => JSON.stringify([{ ...params }, identity.map((name) => search[name] ?? '')]));
      /*
        The child takes the key, though it does not read it: `Show` calls a child afresh for each new
        value only when the child takes an argument. One taking none is treated as content and drawn
        once, so the last record's page would stay.
      */
      return (
        <Show when={page()} keyed>
          {(_page) => untrack(draw)}
        </Show>
      );
    };
    return <Route path={route.path} component={component} />;
  });
}
