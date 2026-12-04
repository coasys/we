/**
 * Unread dots and mentions, answered from one read of a space's containers. Which containers are
 * unread is the unread kernel's (`kernels/unreadContainers.ts`); who is mentioned is here.
 *
 * Both used to read every `CollectionBlock` in the space with every field. On a real space that is
 * two reads of ~450 KB each, about 11 s apiece against a remote backend, and nearly all of it `children`
 * — the id of everything in every container, which neither question looks at. One read naming the
 * three fields they do use carries a few KB.
 *
 * `mentions` is selected rather than included. Included, it asks the backend to hydrate its targets,
 * and it declares none, so a backend that insists on a target refuses the whole read as soon as one
 * node mentions somebody.
 */
import type { AuthorVerdict, TypedEntityQuery } from '@we/backend-shared';
import type { CollectionBlock } from '@we/entities';

/**
 * The one read. Typed against the record, so a field named here that the entity does not declare is
 * a compile error rather than an empty column.
 *
 * Two things say a container has something new in it. `$latestChild` is the newest thing said in it
 * at the top level. `$latestReply` is the newest response under a node — a comment on a post — which
 * is a child of nothing: where it was said is derived, from the container its subject is part of. So
 * each row also carries `partOf`, and a reply is credited to its subject's container.
 */
export const CONTAINER_ACTIVITY_QUERY: TypedEntityQuery<CollectionBlock> = {
  properties: ['author', 'createdAt', 'mentions', 'partOf'],
  include: {
    $latestChild: { from: 'children', order: { createdAt: 'DESC' }, limit: 1 },
    $latestReply: { from: 'thread', order: { createdAt: 'DESC' }, limit: 1 },
  },
};

export interface ContainerActivity {
  id: string;
  author?: string;
  createdAt?: unknown;
  mentions?: unknown;
  partOf?: unknown;
  $latestChild?: unknown;
  $latestReply?: unknown;
}

/**
 * A message naming this agent. `author` is the device that signed it; `verdict` is the backend's word
 * on that signature where it could not confirm it (`cantCheck`, `flagged`), absent where it could.
 */
export interface MentionRow {
  id: string;
  author: string;
  createdAt: number;
  verdict?: AuthorVerdict;
}

/**
 * Nodes naming `did` — or any of `did`, given a list (every DID that is the person: this device, the person's other
 * devices and the person) — newest first, each once.
 *
 * Filtered here rather than pushed down: matching on the contents of a to-many relation is a
 * relation filter, which both adapters declare they cannot do (`AdapterCapabilities.relationFilters`).
 * `createdAt` is the backend's comparable timestamp, compared as a number here.
 */
export function mentionsOf(containers: readonly ContainerActivity[], did: string | readonly string[]): MentionRow[] {
  const named = new Set(typeof did === 'string' ? [did] : did);
  return containers
    .filter((node) =>
      (Array.isArray(node.mentions) ? (node.mentions as unknown[]) : []).some(
        (m) => typeof m === 'string' && named.has(m),
      ),
    )
    .map((node) => ({ id: node.id, author: String(node.author ?? ''), createdAt: Number(node.createdAt) }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/**
 * The answers to one mentions lookup per DID that is this agent, as one list: newest first, a message
 * naming two of them (my device and my person) once, and the first fifty — what one lookup returned.
 */
export function mergeMentions(answers: readonly (readonly MentionRow[])[], limit = 50): MentionRow[] {
  const byId = new Map<string, MentionRow>();
  for (const rows of answers) for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}
