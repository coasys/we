/**
 * Which way a hierarchy grows — one wrapper for every layout that lays out top to bottom.
 *
 * A tree drawn left to right (a conversation, a dependency chain read as steps) and a mind map growing
 * out to both sides of its centre are the same arithmetic as a tree drawn downwards, turned. Writing
 * that turn once, outside the layouts, is what keeps `forest` and `tree` each one algorithm: they lay
 * out downwards, and this rotates what they return — positions, regions and routes alike — so a region
 * still frames its cards and a routed line still runs where the layout meant it to.
 *
 * - `down` — as the layout draws it.
 * - `right` / `left` — ranks become columns, growing that way.
 * - `sides` — the root in the middle and its children split between right and left, each side a tree
 *   of its own: a mind map. A child's `data.side` (`left`/`right`, or `-1`/`1`) chooses; otherwise
 *   they alternate, which keeps the two halves the same size.
 *
 * `align: 'start'` lines boxes up by the edge nearest their parent instead of centring them on the
 * rank: chips of different widths in one column then read as a list rather than as a ragged stack.
 */
import type { GraphNode, Layout, LayoutInput, LayoutRegion, LayoutResult, Placement } from '@we/graph-protocol';

export type Direction = 'down' | 'right' | 'left' | 'sides';

export interface OrientOptions {
  direction?: Direction;
  align?: 'centre' | 'start';
}

type Turn = (p: { x: number; y: number }) => { x: number; y: number };

const TURNS: Record<'right' | 'left', Turn> = {
  right: ({ x, y }) => ({ x: y, y: x }),
  left: ({ x, y }) => ({ x: -y, y: x }),
};

function turnResult(result: LayoutResult, turn: Turn): LayoutResult {
  const positions = new Map<string, Placement>();
  for (const [id, at] of result.positions) positions.set(id, { ...at, ...turn(at) });
  const box = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
    const a = turn({ x: b.minX, y: b.minY });
    const c = turn({ x: b.maxX, y: b.maxY });
    return { minX: Math.min(a.x, c.x), minY: Math.min(a.y, c.y), maxX: Math.max(a.x, c.x), maxY: Math.max(a.y, c.y) };
  };
  return {
    ...result,
    positions,
    ...(result.regions
      ? {
          regions: result.regions.map((region): LayoutRegion => ({
            ...region,
            bounds: box(region.bounds),
            ...(region.outline ? { outline: region.outline.map(turn) } : {}),
          })),
        }
      : {}),
    ...(result.frame ? { frame: { ...result.frame, bounds: box(result.frame.bounds) } } : {}),
    // A route's points turn with everything else; its sides no longer name the faces it was meant for.
    ...(result.routes
      ? {
          routes: new Map(
            [...result.routes].map(([id, route]) => [id, route.through ? { through: route.through.map(turn) } : {}]),
          ),
        }
      : {}),
  };
}

/** Swap each box's width and height, for a layout about to be turned a quarter. */
function turnSizes(input: LayoutInput): LayoutInput {
  if (!input.sizes) return input;
  const sizes = new Map<string, { width: number; height: number }>();
  for (const [id, size] of input.sizes) sizes.set(id, { width: size.height, height: size.width });
  return { ...input, sizes };
}

/**
 * Line boxes up by the edge nearest their parent, and pack the ranks to the boxes actually in them:
 * each rank starts `gap` past the widest box of the rank before. A tree grown sideways has ranks of
 * very different widths — a long question, short answers — and a uniform pitch either cuts the long
 * ones or strands the short ones far from their parent.
 */
function alignStart(
  result: LayoutResult,
  input: LayoutInput,
  sign: 1 | -1,
  roots: Set<string>,
  gap: number,
): LayoutResult {
  if (!input.sizes) return result;
  const width = (id: string) => input.sizes?.get(id)?.width ?? 0;
  const childrenOf = new Map<string, string[]>();
  for (const edge of input.edges) childrenOf.set(edge.source, [...(childrenOf.get(edge.source) ?? []), edge.target]);
  const depth = new Map<string, number>();
  const queue = [...roots].filter((id) => result.positions.has(id));
  for (const id of queue) depth.set(id, 0);
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head];
    for (const kid of childrenOf.get(id) ?? []) {
      if (depth.has(kid)) continue;
      depth.set(kid, depth.get(id)! + 1);
      queue.push(kid);
    }
  }
  const widest = new Map<number, number>();
  for (const [id, rank] of depth) widest.set(rank, Math.max(widest.get(rank) ?? 0, width(id)));
  // Where each rank starts, measured out from the roots' centre line.
  const rootLine = Math.max(0, ...[...roots].map((id) => result.positions.get(id)?.x ?? 0).map((x) => sign * x));
  const startOf = new Map<number, number>([[0, rootLine]]);
  const ranks = [...widest.keys()].sort((a, b) => a - b);
  for (const rank of ranks) {
    if (rank === 0) continue;
    const before = startOf.get(rank - 1) ?? rootLine;
    const extent = rank - 1 === 0 ? (widest.get(0) ?? 0) / 2 : (widest.get(rank - 1) ?? 0);
    startOf.set(rank, before + extent + gap);
  }
  const positions = new Map<string, Placement>();
  for (const [id, at] of result.positions) {
    const rank = depth.get(id);
    if (rank === undefined || rank === 0) positions.set(id, at);
    else positions.set(id, { ...at, x: sign * (startOf.get(rank)! + width(id) / 2) });
  }
  return { ...result, positions };
}

const sideOf = (node: GraphNode | undefined): 1 | -1 | undefined => {
  const side = node?.data?.side;
  if (side === 'left' || side === -1 || side === '-1') return -1;
  if (side === 'right' || side === 1 || side === '1') return 1;
  return undefined;
};

/** The layout, turned to grow the way `direction` says. */
export function oriented(make: (options?: Record<string, unknown>) => Layout, id: string) {
  return (rawOptions?: Record<string, unknown>): Layout => {
    const {
      direction = 'down',
      align = 'centre',
      ...rest
    } = (rawOptions ?? {}) as OrientOptions & Record<string, unknown>;
    if (direction === 'down') return make(rest);
    const gap = typeof rest.levelGap === 'number' ? rest.levelGap : 40;
    const layouts: Layout[] = [];
    const fresh = () => {
      const layout = make(rest);
      layouts.push(layout);
      return layout;
    };
    return {
      id,
      description: `${make(rest).description ?? id}, grown ${direction === 'sides' ? 'to both sides' : direction}.`,
      init(input): LayoutResult {
        layouts.length = 0;
        const roots = new Set(
          input.nodes.filter((node) => !input.edges.some((edge) => edge.target === node.id)).map((node) => node.id),
        );
        if (direction !== 'sides') {
          const sign = direction === 'right' ? 1 : -1;
          const turned = turnResult(fresh().init(turnSizes(input)), TURNS[direction]);
          return align === 'start' ? alignStart(turned, input, sign, roots, gap) : turned;
        }

        // A mind map: each of the root's children, with everything under it, goes to one side.
        const byId = new Map(input.nodes.map((node) => [node.id, node]));
        const childrenOf = new Map<string, string[]>();
        for (const edge of input.edges)
          childrenOf.set(edge.source, [...(childrenOf.get(edge.source) ?? []), edge.target]);
        const root = [...roots][0];
        const positions = new Map<string, Placement>();
        const regions: LayoutRegion[] = [];
        if (!root) return { positions };
        const branches = childrenOf.get(root) ?? [];
        const sides = new Map<string, 1 | -1>();
        let alternate: 1 | -1 = 1;
        for (const branch of branches) {
          const side = sideOf(byId.get(branch)) ?? alternate;
          sides.set(branch, side);
          alternate = alternate === 1 ? -1 : 1;
        }
        const rootSize = input.sizes?.get(root);
        for (const side of [1, -1] as const) {
          const mine = new Set<string>([root]);
          const stack = branches.filter((branch) => sides.get(branch) === side);
          while (stack.length) {
            const next = stack.pop()!;
            if (mine.has(next)) continue;
            mine.add(next);
            stack.push(...(childrenOf.get(next) ?? []));
          }
          if (mine.size < 2) continue;
          const half: LayoutInput = {
            ...input,
            nodes: input.nodes.filter((node) => mine.has(node.id)),
            edges: input.edges.filter((edge) => mine.has(edge.source) && mine.has(edge.target)),
          };
          let result = turnResult(fresh().init(turnSizes(half)), TURNS[side === 1 ? 'right' : 'left']);
          if (align === 'start') result = alignStart(result, half, side, new Set([root]), gap);
          const centre = result.positions.get(root) ?? { x: 0, y: 0 };
          // Each half is moved so its root lands on the origin, and clear of the root's own box.
          const push = rootSize && align !== 'start' ? (side * rootSize.width) / 2 - side * 20 : 0;
          for (const [nodeId, at] of result.positions) {
            if (nodeId === root) continue;
            positions.set(nodeId, { ...at, x: at.x - centre.x + push, y: at.y - centre.y });
          }
          for (const region of result.regions ?? []) regions.push(region);
        }
        positions.set(root, { x: 0, y: 0 });
        return { positions, ...(regions.length ? { regions } : {}) };
      },
      tick: () => layouts[0]?.tick?.() ?? { positions: new Map() },
      stop: () => layouts.forEach((layout) => layout.stop?.()),
    };
  };
}
