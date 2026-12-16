/**
 * What pinning or clearing one end of a connection does to the record holding its route.
 *
 * A pure function, extracted for the reason `connect.ts` and `kernels/dockLayout.ts` are: the call site is
 * three awaits against a peer-to-peer data layer and cannot be tested without one, while the *rule*
 * is a handful of branches and is where the behaviour actually lives.
 *
 * One `EdgeRoute` holds two different things — the sides a connection is pinned to, and the points
 * it is bent through — and the awkwardness this rule exists to contain is that a cleared anchor
 * cannot be an update. `Ad4mModel`'s update skips `''` exactly as it skips `undefined`, so writing an
 * empty side leaves the old one stored and the line does not move; the record has to be replaced.
 * Replacing it is where the bends went missing, because anything the new record does not restate is
 * gone — which is how dropping an end on another card silently discarded every point somebody had
 * drawn.
 */

/** The stored route, as much of it as the decision needs. */
export interface StoredRoute {
  sourceAnchor?: string;
  targetAnchor?: string;
  /** The bends, as stored — a list, or absent. Whatever the last writer wrote, so it is checked. */
  points?: unknown;
}

/**
 * What to do with the record.
 *
 * `create` and `replace` differ only in whether there is an existing record to remove first, and are
 * kept apart because the caller must not delete something that was never there.
 */
export type RouteWrite =
  | { action: 'none' }
  | { action: 'create'; fields: Record<string, unknown> }
  | { action: 'replace'; fields: Record<string, unknown> }
  | { action: 'update'; fields: Record<string, unknown> }
  | { action: 'delete' };

/** Whether a stored `points` value actually holds a bend, as opposed to being absent or empty. */
function bent(points: unknown): points is unknown[] {
  return Array.isArray(points) && points.length > 0;
}

/**
 * Decide the write for pinning `end` of a connection to `side` on one board.
 *
 * An empty `side` clears that end. The bends survive every path here: letting go of a side says
 * nothing about the shape somebody drew, and a waypoint is stored in the connection's own frame
 * precisely so it keeps its proportions when an end moves.
 */
export function routeWrite(existing: StoredRoute | undefined, end: 'source' | 'target', side: string): RouteWrite {
  const field = end === 'source' ? 'sourceAnchor' : 'targetAnchor';
  const otherField = end === 'source' ? 'targetAnchor' : 'sourceAnchor';

  if (!existing) {
    // Nothing to clear, and nothing worth storing: a route recording "no anchors" is a record that
    // changes nothing and would have to be swept up later.
    return side ? { action: 'create', fields: { [field]: side } } : { action: 'none' };
  }

  const other = existing[otherField];
  const points = existing.points;

  if (side) return { action: 'update', fields: { [field]: side } };
  // Nothing pinned and nothing drawn — the way back out leaves nothing behind, or a board
  // accumulates a route per connection anybody ever touched.
  if (!other && !bent(points)) return { action: 'delete' };
  return {
    action: 'replace',
    fields: { ...(other ? { [otherField]: other } : {}), ...(bent(points) ? { points } : {}) },
  };
}

/**
 * What writing a route's whole list of points comes to, for the route already stored for the
 * connection on this canvas (or none).
 *
 * The whole list rather than the point that moved, because a route is one shape: written per point,
 * two people bending the same line would each overwrite half of the other's and what came out would
 * be neither of theirs. Last-write-wins on a shape is a shape somebody chose; last-write-wins on
 * each point is a shape nobody did.
 *
 * An empty list is a straightened route, and a route with nothing left to say — no points and no
 * anchors — is deleted, so the way back leaves nothing behind. A straightened route still pinned at
 * an end keeps the record and clears its bends.
 */
export function rerouteWrite(existing: StoredRoute | undefined, points: readonly unknown[]): RouteWrite {
  if (!existing) return points.length ? { action: 'create', fields: { points } } : { action: 'none' };
  if (!points.length && !existing.sourceAnchor && !existing.targetAnchor) return { action: 'delete' };
  return { action: 'update', fields: { points: points.length ? points : '' } };
}
