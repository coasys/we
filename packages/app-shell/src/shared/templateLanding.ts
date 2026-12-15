import { hasViewsMarker, isTemplatePage, type RouteSchema } from '@we/schema-shared';

/**
 * Whether a change of template should take the address to the new template's root.
 *
 * Only on a change (`previous` set and different), only in a space, only for a template that routes
 * itself (one hosting the space's sections is kept on one elsewhere), and only when the address is
 * not one of its pages. A page the host draws under every template (`hostSegments`, a record's page)
 * is one of every template's pages. See the effect in `TemplateProvider` for why each.
 */
export function landsOnRoot(options: {
  previous: string | undefined;
  current: string;
  routes: readonly RouteSchema[];
  /** The first segment of each page the host adds to every template. */
  hostSegments: ReadonlySet<string>;
  segments: readonly string[];
  templateSegments: readonly string[];
}): boolean {
  const { previous, current, routes, hostSegments, segments, templateSegments } = options;
  if (previous === undefined || previous === current) return false;
  if (hasViewsMarker(routes as RouteSchema[]) || !routes.length) return false;
  if (segments[0] !== 'space') return false;
  if (hostSegments.has(templateSegments[0] ?? '')) return false;
  return !isTemplatePage(routes, templateSegments);
}
