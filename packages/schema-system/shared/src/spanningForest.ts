/**
 * One tree out of a graph of connections: the sidebar's Knowledge.
 *
 * The rule, whole, so no template has to say it:
 *
 * - Only a **structural** link builds the tree: a connection between two given cards that has no
 *   relationship type. A typed one says something else (a dependency, a contradiction) and never
 *   makes a parent. A link to itself, or to a card that was not given, is not a link here.
 * - A link points from a card to the one under it: `target` under `source`, as a tree is drawn.
 * - Links are walked **oldest first** (`createdAt`, then the link's `id`, so the same data always
 *   gives the same tree; a link with no creation time comes last). A link becomes a tree edge when
 *   its target has no parent yet and the link closes no cycle. So a newer link never moves a card
 *   that is already placed, and a card moves only when its own tree link is deleted: the next
 *   oldest one takes over.
 * - Every other structural link is a **reference**: the target is listed under that other source
 *   too, as a pointer to the card's real place. The same pair said twice is one link.
 * - The tops are the cards that have no parent and that a structural link starts from (as a parent
 *   or as a reference). A card with no structural link, or with only typed ones, is not in the
 *   forest.
 *
 * Total, like every function an expression can call: input that is not a list reads as empty.
 */

export interface SpanningForest {
  /** The cards at the top, in the order the first link from each was walked. */
  roots: string[];
  /** A card's children, in the order they were linked. A card with none has no key. */
  children: Record<string, string[]>;
  /** The cards shown under a card as references, in link order. A card with none has no key. */
  references: Record<string, string[]>;
  /** Every card below a card, in tree order, for a tree drawn only so deep. A leaf has no key. */
  descendants: Record<string, string[]>;
  /** The entries given, by id: what a row needs to draw a card. */
  cards: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const idOf = (entry: unknown): string => {
  const id = isRecord(entry) ? entry.id : entry;
  return typeof id === 'string' ? id : '';
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A map keyed by ids that are the data's, so no key (`constructor`, `__proto__`) means anything. */
const table = <T>(): Record<string, T> => Object.create(null) as Record<string, T>;

/** A creation time as milliseconds; `Infinity` for none, so an undated link comes last. */
const timeOf = (value: unknown): number => {
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'string'
        ? Date.parse(value)
        : typeof value === 'number'
          ? value
          : NaN;
  return Number.isNaN(ms) ? Infinity : ms;
};

/** Code point order, so every host agrees. */
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface Edge {
  link: string;
  /** The link's `source`. */
  parent: string;
  /** The link's `target`. */
  child: string;
  time: number;
}

export function spanningForest(nodes: unknown, links: unknown): SpanningForest {
  const cards = table<unknown>();
  for (const entry of Array.isArray(nodes) ? nodes : []) {
    const id = idOf(entry);
    if (id && !(id in cards)) cards[id] = entry;
  }

  const edges: Edge[] = [];
  for (const raw of Array.isArray(links) ? links : []) {
    if (!isRecord(raw)) continue;
    const source = text(raw.source);
    const target = text(raw.target);
    if (text(raw.relationshipTypeId)) continue;
    if (!source || !target || source === target || !(source in cards) || !(target in cards)) continue;
    edges.push({ link: text(raw.id), parent: source, child: target, time: timeOf(raw.createdAt) });
  }
  edges.sort(
    (a, b) =>
      (a.time === b.time ? 0 : a.time < b.time ? -1 : 1) ||
      compare(a.link, b.link) ||
      compare(a.parent, b.parent) ||
      compare(a.child, b.child),
  );

  const parentOf = new Map<string, string>();
  const children = table<string[]>();
  const references = table<string[]>();
  // Insertion order: a card is listed where the first link from it was walked.
  const tops = new Set<string>();
  const said = new Set<string>();

  /** Whether `ancestor` is `card` or sits above it in the tree so far. */
  const above = (ancestor: string, card: string): boolean => {
    for (let at: string | undefined = card; at !== undefined; at = parentOf.get(at)) if (at === ancestor) return true;
    return false;
  };

  for (const { parent, child } of edges) {
    const pair = `${parent}\n${child}`;
    if (said.has(pair)) continue;
    said.add(pair);
    tops.add(parent);
    if (!parentOf.has(child) && !above(child, parent)) {
      parentOf.set(child, parent);
      (children[parent] ??= []).push(child);
    } else {
      (references[parent] ??= []).push(child);
    }
  }

  const roots = [...tops].filter((id) => !parentOf.has(id));

  const descendants = table<string[]>();
  const below = (id: string): string[] => {
    if (id in descendants) return descendants[id];
    const out: string[] = [];
    for (const child of children[id] ?? []) out.push(child, ...below(child));
    if (out.length) descendants[id] = out;
    return out;
  };
  for (const id of Object.keys(children)) below(id);

  return { roots, children, references, descendants, cards };
}
