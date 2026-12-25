import { RECORD_ROUTE_PATH } from '@we/template-views';

/** The first path segment of each route the host mounts beside a template's sections — what the landing rule leaves alone. */
const HOST_ROUTE_SEGMENTS: ReadonlySet<string> = new Set([RECORD_ROUTE_PATH.split('/')[1]]);

export interface SectionLandingViews {
  /** Every section the route table is built from, with the segment each answers to. */
  routableViews: readonly { id: string; segment: string }[];
  /** The ids of the sections the community has in the space (not this agent's nav, which hides some). */
  enabledViewIds: readonly string[];
  /** The agent's nav, in order; the first is where an address that names no section lands. */
  nav: readonly { segment: string }[];
}

/**
 * Where a space's own template corrects an address to, as a pure function: the section segment, or
 * `null` where it leaves the address alone.
 *
 * `page` is the address after `/space/<id>/` — only its first segment is read. The correction is for
 * an address naming no section (bare space) or a section the community has turned off. A host route,
 * or a segment that is no section at all (a page of another template), is not corrected.
 *
 * The one rule, read by two callers: the template provider's section guard, which writes the
 * correction, and a call's navigation, which must tell that automatic correction from a person's
 * choice of another page. It does not look at whether the template has sections or has settled;
 * the callers answer those.
 */
export function sectionLanding(page: string, views: SectionLandingViews): string | null {
  if (!views.nav.length) return null;
  const current = page.split('/')[0];
  if (current) {
    if (HOST_ROUTE_SEGMENTS.has(current)) return null;
    const id = views.routableViews.find((view) => view.segment === current)?.id;
    if (!id) return null;
    if (views.enabledViewIds.includes(id)) return null;
  }
  return views.nav[0].segment;
}
