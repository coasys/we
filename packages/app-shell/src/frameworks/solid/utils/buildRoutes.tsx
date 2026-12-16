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
import { templateSurface } from '@shared/registries/templateBag';
import type { Stores } from '@shared/stores/storeBag';
import { componentRegistry } from '@solid/registries/componentRegistry';
import { Navigate, Route } from '@solidjs/router';
import type { RouteSchema } from '@we/schema-shared';
import { type ComponentRegistry, RenderSchema } from '@we/schema-solid';
import type { JSX, ParentProps } from 'solid-js';
import { createContext, For, useContext } from 'solid-js';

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
  /*
    A route's `component` runs in the router's own scope, and the provider above reaches it only
    where the router's outlet really is under the layout's owner — it is not on every mount. The
    lent template surface is the same answer there: the surface the whole template measures
    against, published beside its bag — see `templateBag.ts`.
  */
  const surface = useContext(RouteSurface) ?? templateSurface();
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
    const component = () => {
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
    return <Route path={route.path} component={component} />;
  });
}
