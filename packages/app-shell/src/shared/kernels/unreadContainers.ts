/**
 * Which containers hold something this agent has not read: worked out from the space's containers, as
 * one read of them answers (`CONTAINER_ACTIVITY_QUERY` in `containerActivity.ts`), and this agent's read
 * markers for the space. Data in, data out — no stores, no reactivity — so a second host can implement
 * it against the recorded vectors beside this file (`vectors/unreadContainers.json`) or run it as is.
 *
 * Marking a container read changes the markers and nothing else, so the answer is worked out again
 * from the containers already held, never by reading the space again.
 */

/** One container as the activity read answers it: the newest thing said in it, and under it. */
export interface UnreadContainer {
  id: string;
  /** The container it is part of: an id, a list holding one, or the record. */
  partOf?: unknown;
  /** The newest thing said in it at the top level, as a record carrying `createdAt`. */
  $latestChild?: unknown;
  /** The newest response anywhere under it, as `$latestChild` is. */
  $latestReply?: unknown;
}

/** One of this agent's markers: the node, and when it was last read, as ISO-8601 UTC. */
export interface UnreadMarker {
  nodeId: string;
  lastReadAt: string;
}

export interface UnreadContainersInput {
  containers: readonly UnreadContainer[];
  markers: readonly UnreadMarker[];
}

const idOf = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return idOf(value[0]);
  return (value as { id?: string } | undefined)?.id ?? '';
};

const createdAtOf = (value: unknown): string => {
  const at = (value as { createdAt?: unknown } | undefined)?.createdAt;
  return typeof at === 'string' ? at : '';
};

/**
 * The ids of the containers holding something newer than this agent's marker for them — said in them
 * directly, or in reply to something that is — in the order the containers came.
 *
 * - **A reply is credited to the container its subject is part of.** A comment is a child of nothing:
 *   where it was said is derived, from the container the thing it answers is in.
 * - **A container with no marker is unread** when anything is in it: it has never been opened, so
 *   everything in it is new. A container with nothing in it is never unread.
 * - **Times compare as text.** ISO-8601 UTC, whose text order is time order — see `ReadMarker`. A time
 *   that is not text is no time at all.
 */
export function unreadContainerIds({ containers, markers }: UnreadContainersInput): string[] {
  const lastReadOf = new Map(markers.map((m) => [m.nodeId, m.lastReadAt]));
  // The newest reply under anything in each container, credited to that container.
  const replyIn = new Map<string, string>();
  for (const node of containers) {
    const at = createdAtOf(node.$latestReply);
    const home = idOf(node.partOf);
    if (at && home && at > (replyIn.get(home) ?? '')) replyIn.set(home, at);
  }
  return containers
    .filter((container) => {
      const child = createdAtOf(container.$latestChild);
      const reply = replyIn.get(container.id) ?? '';
      const latest = child > reply ? child : reply;
      if (!latest) return false;
      const marker = lastReadOf.get(container.id);
      return marker === undefined || latest > marker;
    })
    .map((container) => container.id);
}
