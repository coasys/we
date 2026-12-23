/**
 * Arranging the cards under one card: a pure reading of an outline, answered with the placements that
 * lay what hangs below the card out as a tree, the card itself where it is.
 *
 * Kept apart from the function catalog (`functions.ts`) because it is the whole of what the function
 * does, and so a test can call it without a host. The tree is `treeLayout`'s; this adds only the
 * choosing of the cards (the outline's rows below one card) and the anchoring (the card does not move,
 * so the tree grows from where it stands).
 */
import { treeLayout } from '@we/graph-layouts';

type TreeInput = Parameters<ReturnType<typeof treeLayout>['init']>[0];
type TreeNode = TreeInput['nodes'][number];
type TreeEdge = TreeInput['edges'][number];

/** One row of an outline as a GraphView reports it (`onOutline`): the part this reads. */
export interface ArrangeRow {
  id: string;
  type: string;
  ref?: boolean;
  /** The rows it is listed under, outermost first; the last is its parent. */
  within: string[];
  recordId?: string;
  recordType?: string;
}

export interface ArrangeOptions {
  /** The outline's rows. */
  rows: ArrangeRow[];
  /** The card whose cards are arranged: a row's `id`. */
  root: string;
  /** Where the card stands, in the canvas's units: the tree hangs from this point. */
  x: number;
  y: number;
  /** A box for each kind of card, by the row's `type`; a kind not named takes `fallback`. */
  sizes?: Record<string, { width: number; height: number }>;
  fallback?: { width: number; height: number };
  /** Room kept between a card and the next, across and down. Default 28 and 64. */
  gap?: { x?: number; y?: number };
}

/** A card's new place, as `ops.core.placeCards` takes it. */
export interface ArrangedCard {
  node: string;
  nodeType: string;
  x: number;
  y: number;
}

const BOX = { width: 220, height: 110 };

/**
 * The cards under `root` placed as a tree below it. A card listed under a second parent keeps the
 * place its first listing gives it (a `ref` row only says it is here too), and the root itself is
 * never in the answer: it stays where it is.
 */
export function arrangeChildren(options: ArrangeOptions): ArrangedCard[] {
  const { rows, root } = options;
  const first = rows.find((row) => row.id === root && !row.ref);
  if (!first) return [];
  const sizeOf = (type: string) => options.sizes?.[type] ?? options.fallback ?? BOX;

  const below = rows.filter((row) => !row.ref && row.id !== root && row.within.includes(root));
  const cards = new Map<string, ArrangeRow>();
  for (const row of below) if (!cards.has(row.id) && row.recordId && row.recordType) cards.set(row.id, row);
  if (!cards.size) return [];

  const nodes: TreeNode[] = [first, ...cards.values()].map((row) => ({
    id: row.id,
    kind: 'entity',
    type: row.type,
  }));
  const edges: TreeEdge[] = [];
  for (const row of cards.values()) {
    const parent = row.within[row.within.length - 1];
    if (parent !== undefined && (parent === root || cards.has(parent))) {
      edges.push({ id: `${parent}->${row.id}`, source: parent, target: row.id, type: 'relation' });
    }
  }

  const sizes = new Map(nodes.map((node) => [node.id, sizeOf(node.type)] as const));
  const widest = Math.max(...[...sizes.values()].map((size) => size.width));
  const tallest = Math.max(...[...sizes.values()].map((size) => size.height));
  const placed = treeLayout({
    direction: 'down',
    siblingGap: widest + (options.gap?.x ?? 28),
    levelGap: tallest + (options.gap?.y ?? 64),
  }).init({ nodes, edges, sizes, viewport: { width: 1000, height: 800 } });

  const at = placed.positions.get(root);
  if (!at) return [];
  return [...cards.values()].flatMap((row) => {
    const place = placed.positions.get(row.id);
    return place
      ? [
          {
            node: row.recordId as string,
            nodeType: row.recordType as string,
            x: Math.round(options.x + place.x - at.x),
            y: Math.round(options.y + place.y - at.y),
          },
        ]
      : [];
  });
}
