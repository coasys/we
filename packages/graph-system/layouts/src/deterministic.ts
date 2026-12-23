/**
 * The layouts that compute in one pass — tree, radial, grid, manual.
 *
 * All four are deterministic: they return positions from `init` and never tick, so
 * {@link LayoutResult.running} stays unset and the engine's tick loop never starts. That is worth
 * having alongside force not only for the visual result but because a graph that has finished moving
 * is far easier to read, click and screenshot — and for a hierarchy, force layout is actively worse
 * than arithmetic.
 */
import type {
  Layout,
  LayoutFrame,
  LayoutInput,
  LayoutRegion,
  LayoutResult,
  LayoutRoute,
  Placement,
  Point,
} from '@we/graph-protocol';
import { CONTAINMENT_EDGE_TYPES } from '@we/graph-protocol';

/** Roots are nodes nothing points at; failing that, the first node, so a cycle still draws. */
function findRoots(input: LayoutInput): string[] {
  const hasParent = new Set(input.edges.map((edge) => edge.target));
  const roots = input.nodes.filter((node) => !hasParent.has(node.id)).map((node) => node.id);
  if (roots.length) return roots;
  return input.nodes.length ? [input.nodes[0].id] : [];
}

/**
 * Breadth-first levels from a set of roots.
 *
 * Breadth-first rather than depth-first because a node reachable at depth 2 and depth 5 belongs on
 * the shallower row — otherwise the traversal order decides the drawing, and the same graph lays out
 * differently depending on which edge happened to be read first.
 */
function levelise(input: LayoutInput, roots: string[]): Map<string, number> {
  const children = new Map<string, string[]>();
  for (const edge of input.edges) {
    const list = children.get(edge.source);
    if (list) list.push(edge.target);
    else children.set(edge.source, [edge.target]);
  }

  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const root of roots) {
    depth.set(root, 0);
    queue.push(root);
  }
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head];
    const next = (depth.get(id) ?? 0) + 1;
    for (const child of children.get(id) ?? []) {
      if (depth.has(child)) continue;
      depth.set(child, next);
      queue.push(child);
    }
  }
  // Anything unreachable from a root still has to go somewhere; a trailing row beats not drawing it.
  const maxDepth = Math.max(0, ...depth.values());
  for (const node of input.nodes) if (!depth.has(node.id)) depth.set(node.id, maxDepth + 1);
  return depth;
}

function groupByLevel(depth: Map<string, number>): Map<number, string[]> {
  const levels = new Map<number, string[]>();
  for (const [id, level] of depth) {
    const row = levels.get(level);
    if (row) row.push(id);
    else levels.set(level, [id]);
  }
  return levels;
}

export interface TreeLayoutOptions {
  /** Gap between levels. */
  levelGap?: number;
  /** Gap between siblings on a level. */
  siblingGap?: number;
  direction?: 'down' | 'right';
  /**
   * How a node's rank is found. `shortest` (the default) puts it on the first rank a root reaches it
   * by; `longest` puts it after the last thing that leads to it — the rank a dependency chain needs,
   * where a task belongs after its slowest prerequisite, not its quickest.
   */
  rank?: 'shortest' | 'longest';
  /**
   * Name each rank, and draw it as a region behind its nodes: `"Step {n}"` numbers them from 1. For a
   * layered drawing whose ranks mean something — steps, stages, generations.
   */
  levelLabel?: string;
  /**
   * `start` lines boxes up by their leading edge on the rank (`right`: their left edge) rather than
   * centring them, using their drawn sizes — chips of different widths then read as a column.
   */
  align?: 'centre' | 'start';
  /**
   * `spread`: a line to a later rank leaves its source's far face and enters its target's near face,
   * lines that share a face spread along it rather than meeting at one point; a line back to an earlier
   * rank arcs over the top, and one within a rank joins the faces that face. Pair with `curve: 'smooth'`.
   */
  ports?: 'spread';
}

/** Ranks by the longest path from a root: a node comes after everything that leads to it. */
function longestRanks(input: LayoutInput): Map<string, number> {
  const incoming = new Map<string, string[]>();
  for (const edge of input.edges) incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  const depth = new Map<string, number>();
  const visiting = new Set<string>();
  const rankOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    if (visiting.has(id)) return 0; // a cycle: break it here rather than recurse forever
    visiting.add(id);
    const parents = incoming.get(id) ?? [];
    const rank = parents.length ? Math.max(...parents.map((parent) => rankOf(parent) + 1)) : 0;
    visiting.delete(id);
    depth.set(id, rank);
    return rank;
  };
  for (const node of input.nodes) rankOf(node.id);
  return depth;
}

/**
 * Order each row so its edges cross as little as possible.
 *
 * Without this a layered graph is only *layered* — rows are correct and the lines between them are a
 * tangle, because a node's position in its row is whatever order the traversal happened to reach it.
 * The barycentre heuristic is the standard fix and most of what a full layered engine buys you: sort
 * each row by the mean position of its neighbours in the row above, sweep down, then up, repeat.
 *
 * A few sweeps get most of the benefit; this is not Sugiyama, and when `tree` visibly fails on real
 * data the answer is to adapt dagre or ELK rather than to grow this function.
 */
function reduceCrossings(levels: Map<number, string[]>, input: LayoutInput, sweeps = 4): Map<number, string[]> {
  const above = new Map<string, string[]>();
  const below = new Map<string, string[]>();
  for (const edge of input.edges) {
    (above.get(edge.target) ?? above.set(edge.target, []).get(edge.target)!).push(edge.source);
    (below.get(edge.source) ?? below.set(edge.source, []).get(edge.source)!).push(edge.target);
  }

  const ordered = new Map(levels);
  const indexIn = (row: string[]) => new Map(row.map((id, i) => [id, i]));

  const sortRow = (row: string[], neighbourRow: string[], neighbours: Map<string, string[]>) => {
    const position = indexIn(neighbourRow);
    const barycentre = (id: string): number => {
      const linked = (neighbours.get(id) ?? []).map((other) => position.get(other)).filter((p) => p !== undefined);
      // A node with no neighbour in the adjacent row has no opinion; leaving it where it is keeps the
      // sort stable rather than dragging it to one end.
      if (!linked.length) return row.indexOf(id);
      return linked.reduce((sum, p) => sum + p, 0) / linked.length;
    };
    return [...row].sort((a, b) => barycentre(a) - barycentre(b) || a.localeCompare(b));
  };

  const depths = [...ordered.keys()].sort((a, b) => a - b);
  for (let sweep = 0; sweep < sweeps; sweep += 1) {
    // Down: each row settles against the one above it.
    for (let i = 1; i < depths.length; i += 1) {
      const row = ordered.get(depths[i])!;
      ordered.set(depths[i], sortRow(row, ordered.get(depths[i - 1])!, above));
    }
    // Up: and then against the one below, which is what resolves the rows the downward pass fixed early.
    for (let i = depths.length - 2; i >= 0; i -= 1) {
      const row = ordered.get(depths[i])!;
      ordered.set(depths[i], sortRow(row, ordered.get(depths[i + 1])!, below));
    }
  }
  return ordered;
}

/**
 * Keep a parent's children next to each other.
 *
 * The protocol passes a containment tree and this used to ignore it, so an expanded collection's
 * children scattered across their row wherever crossing-reduction put them. Grouping by parent first
 * means a group reads as a group; ordering *within* each group is still the barycentre's job.
 */
function groupByParent(row: string[], containment: ReadonlyMap<string, string[]> | undefined): string[] {
  if (!containment?.size) return row;
  const parentOf = new Map<string, string>();
  for (const [parent, children] of containment) {
    for (const child of children) parentOf.set(child, parent);
  }
  if (!row.some((id) => parentOf.has(id))) return row;

  const groups = new Map<string, string[]>();
  for (const id of row) {
    const key = parentOf.get(id) ?? `\u0000${id}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(id);
  }
  return [...groups.values()].flat();
}

/** Layered hierarchy — the right shape for containment, org charts and dependency chains. */
export function treeLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { levelGap: 120, siblingGap: 90, direction: 'down', ...(rawOptions as TreeLayoutOptions) };
  return {
    id: 'tree',
    description: 'Layered hierarchy with barycentre crossing reduction; groups children under their parent.',
    init(input): LayoutResult {
      const ranks = options.rank === 'longest' ? longestRanks(input) : levelise(input, findRoots(input));
      const levels = reduceCrossings(groupByLevel(ranks), input);
      const positions = new Map<string, Placement>();
      const widest = Math.max(1, ...[...levels.values()].map((row) => row.length));
      const right = options.direction === 'right';
      const extent = (id: string) => {
        const size = input.sizes?.get(id);
        return size ? (right ? size.width : size.height) : 0;
      };
      const regions: LayoutRegion[] = [];
      const across = (id: string) => {
        const size = input.sizes?.get(id);
        return size ? (right ? size.height : size.width) : 0;
      };
      // With named levels the ranks are columns, so a rank is as far from the next as its widest box
      // needs: a band holds its boxes with room to spare, and the gap between bands stays clear.
      const pad = 10;
      const bandGap = 10;
      const broadest = Math.max(0, ...[...levels.values()].flat().map(extent));
      const step = options.levelLabel ? Math.max(options.levelGap, broadest + pad * 2 + bandGap) : options.levelGap;
      const sorted = [...levels].sort((a, b) => a[0] - b[0]);

      for (const [level, unordered] of sorted) {
        const row = groupByParent(unordered, input.containment);
        const along = level * step;
        const deepest = Math.max(0, ...row.map(extent));
        row.forEach((id, index) => {
          // Centre each row against the widest, so the tree is symmetrical rather than left-ragged.
          const offset = (index - (row.length - 1) / 2) * options.siblingGap + (widest * options.siblingGap) / 2;
          const shift = options.align === 'start' && !options.levelLabel ? (extent(id) - deepest) / 2 : 0;
          positions.set(id, right ? { x: along + shift, y: offset } : { x: offset, y: along + shift });
        });
      }
      if (options.levelLabel) {
        // Equal bands, one per rank and a gap apart, each centred on its rank and as deep as the boxes
        // in all of them reach, with room above for the name.
        const header = 26;
        let min = Infinity;
        let max = -Infinity;
        for (const [id, at] of positions) {
          const centre = right ? at.y : at.x;
          min = Math.min(min, centre - across(id) / 2);
          max = Math.max(max, centre + across(id) / 2);
        }
        const band = broadest + pad * 2;
        for (const [level] of sorted) {
          const from = level * step - band / 2;
          const to = from + band;
          const span = { min: min - pad - header, max: max + pad };
          regions.push({
            id: `level:${level}`,
            label: options.levelLabel.replace('{n}', String(level + 1)),
            caption: 'header',
            bounds: right
              ? { minX: from, maxX: to, minY: span.min, maxY: span.max }
              : { minX: span.min, maxX: span.max, minY: from, maxY: to },
          });
        }
      }
      const routes = options.ports === 'spread' ? spreadPorts(input, positions, right, across, ranks) : undefined;
      return {
        positions: keepFixed(positions, input),
        ...(regions.length ? { regions } : {}),
        ...(routes ? { routes } : {}),
      };
    },
  };
}

/**
 * A line forward, to a later rank, leaves its source's far face and enters its target's near face, and
 * where several share a face they are spread along it in the order of the nodes at their other ends, so
 * none cross at the face and none share a point on it.
 *
 * Only forward. Pinned the same way, a line to a node in the same rank — or an earlier one — had to
 * leave away from its target and turn all the way round to come in from the far side. A line within a
 * rank is left unpinned, so the engine joins the faces the two nodes turn to each other; a line back to
 * an earlier rank leaves and enters over the top (the left, running down), an arc clear of the ranks
 * between rather than a loop through them.
 */
function spreadPorts(
  input: LayoutInput,
  positions: Map<string, Placement>,
  right: boolean,
  across: (id: string) => number,
  ranks: Map<string, number>,
): Map<string, LayoutRoute> {
  const routes = new Map<string, LayoutRoute>();
  const lateral = (id: string) => {
    const at = positions.get(id);
    return at ? (right ? at.y : at.x) : 0;
  };
  const spread = (ids: { edge: string; other: string }[], node: string) => {
    const sorted = [...ids].sort((a, b) => lateral(a.other) - lateral(b.other));
    const room = Math.max(0, across(node) - 12);
    const pitch = sorted.length > 1 ? Math.min(7, room / (sorted.length - 1)) : 0;
    return new Map(sorted.map((s, i) => [s.edge, (i - (sorted.length - 1) / 2) * pitch]));
  };
  const rankOf = (id: string) => ranks.get(id) ?? 0;
  const forward = input.edges.filter((edge) => rankOf(edge.target) > rankOf(edge.source));
  const outgoing = new Map<string, { edge: string; other: string }[]>();
  const incoming = new Map<string, { edge: string; other: string }[]>();
  for (const edge of forward) {
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), { edge: edge.id, other: edge.target }]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), { edge: edge.id, other: edge.source }]);
  }
  const leave = new Map([...outgoing].flatMap(([node, ids]) => [...spread(ids, node)]));
  const enter = new Map([...incoming].flatMap(([node, ids]) => [...spread(ids, node)]));
  for (const edge of forward) {
    routes.set(edge.id, {
      source: right ? 'e' : 's',
      target: right ? 'w' : 'n',
      shift: { source: leave.get(edge.id) ?? 0, target: enter.get(edge.id) ?? 0 },
    });
  }
  for (const edge of input.edges) {
    if (rankOf(edge.target) >= rankOf(edge.source)) continue;
    routes.set(edge.id, { source: right ? 'n' : 'w', target: right ? 'n' : 'w' });
  }
  return routes;
}

export interface RadialLayoutOptions {
  /** Distance between rings. */
  ringGap?: number;
  /**
   * The node the rings are drawn round — its id, or the record id it stands for (`data.recordId`).
   * For a neighbourhood grown from one record: the rings count steps from it along any line, whichever
   * way the line points, and everything reached through one neighbour sits in that neighbour's slice of
   * the circle, so a line runs outward rather than across. A fit frames the circle round it, so it
   * stays in the middle of the view. Absent, the rings count down from the graph's roots and each
   * ring is spread evenly.
   */
  centre?: string;
}

/** Concentric rings by distance from the roots — reads as "how far from the centre of this topic". */
export function radialLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { ringGap: 140, ...(rawOptions as RadialLayoutOptions) };
  return {
    id: 'radial',
    description: 'Concentric rings by hop distance from the graph roots.',
    init(input): LayoutResult {
      const centre = options.centre
        ? input.nodes.find((node) => node.id === options.centre || node.data?.recordId === options.centre)
        : undefined;
      if (centre) {
        const positions = keepFixed(aroundCentre(input, centre.id, options.ringGap), input);
        /*
          Framed round the centre, not round whatever the rings reached: a record with one neighbour
          would otherwise sit at the edge of the view with its neighbour in the middle. At least a
          ring's width each way, so a sparse neighbourhood is not blown up to fill the view.
        */
        const reach = Math.max(options.ringGap, ...[...positions.values()].map((p) => Math.hypot(p.x, p.y)));
        const frame = { bounds: { minX: -reach, minY: -reach, maxX: reach, maxY: reach }, minZoom: 0 };
        return { positions, frame };
      }

      const levels = groupByLevel(levelise(input, findRoots(input)));
      const positions = new Map<string, Placement>();

      for (const [level, row] of levels) {
        if (level === 0 && row.length === 1) {
          positions.set(row[0], { x: 0, y: 0 });
          continue;
        }
        const radius = Math.max(level, 1) * options.ringGap;
        row.forEach((id, index) => {
          const angle = (index / row.length) * Math.PI * 2;
          positions.set(id, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
        });
      }
      return { positions: keepFixed(positions, input) };
    },
  };
}

/**
 * Rings round one node, each branch in its own slice.
 *
 * Breadth-first along every line in both directions, so each node hangs off the neighbour that first
 * reached it — the tree a neighbourhood actually is. Every branch gets a slice of the circle in
 * proportion to how many leaves it ends in, and a node sits in the middle of its slice, so a branch
 * that opens wide has room and a line never crosses another branch to reach its child. Anything the
 * centre does not reach goes on a ring beyond the rest, spread evenly.
 */
function aroundCentre(input: LayoutInput, centre: string, ringGap: number): Map<string, Placement> {
  const neighbours = new Map<string, string[]>();
  const link = (a: string, b: string) => {
    const list = neighbours.get(a);
    if (list) list.push(b);
    else neighbours.set(a, [b]);
  };
  for (const edge of input.edges) {
    if (edge.source === edge.target) continue;
    link(edge.source, edge.target);
    link(edge.target, edge.source);
  }

  const depth = new Map<string, number>([[centre, 0]]);
  const children = new Map<string, string[]>();
  const queue = [centre];
  for (let head = 0; head < queue.length; head += 1) {
    const id = queue[head];
    for (const next of neighbours.get(id) ?? []) {
      if (depth.has(next)) continue;
      depth.set(next, depth.get(id)! + 1);
      children.set(id, [...(children.get(id) ?? []), next]);
      queue.push(next);
    }
  }

  const leaves = new Map<string, number>();
  const leavesOf = (id: string): number => {
    const known = leaves.get(id);
    if (known !== undefined) return known;
    const count = (children.get(id) ?? []).reduce((sum, child) => sum + leavesOf(child), 0) || 1;
    leaves.set(id, count);
    return count;
  };

  const positions = new Map<string, Placement>([[centre, { x: 0, y: 0 }]]);
  // Start a quarter turn back, so a lone neighbour sits above the centre rather than to its right.
  const place = (id: string, from: number, span: number) => {
    const kids = children.get(id) ?? [];
    const total = kids.reduce((sum, child) => sum + leavesOf(child), 0);
    let at = from;
    for (const child of kids) {
      const share = (span * leavesOf(child)) / total;
      const angle = at + share / 2;
      const radius = depth.get(child)! * ringGap;
      positions.set(child, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
      place(child, at, share);
      at += share;
    }
  };
  place(centre, -Math.PI / 2, Math.PI * 2);

  const unreached = input.nodes.filter((node) => !positions.has(node.id));
  const outer = (Math.max(0, ...depth.values()) + 1) * ringGap;
  unreached.forEach((node, index) => {
    const angle = -Math.PI / 2 + (index / unreached.length) * Math.PI * 2;
    positions.set(node.id, { x: Math.cos(angle) * outer, y: Math.sin(angle) * outer });
  });
  return positions;
}

export interface GridLayoutOptions {
  columns?: number;
  gap?: number;
  /** Sort key from the node's data bag, so the grid has a meaningful reading order. */
  sortBy?: string;
}

/** A plain grid — the honest default for a set of things with no relationships worth drawing. */
export function gridLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { gap: 140, ...(rawOptions as GridLayoutOptions) };
  return {
    id: 'grid',
    description: 'Uniform grid, optionally ordered by a node data field.',
    init(input): LayoutResult {
      const nodes = [...input.nodes];
      if (options.sortBy) {
        const key = options.sortBy;
        nodes.sort((a, b) => String(a.data?.[key] ?? '').localeCompare(String(b.data?.[key] ?? '')));
      }
      const columns = options.columns ?? Math.max(1, Math.ceil(Math.sqrt(nodes.length)));
      const positions = new Map<string, Placement>();
      nodes.forEach((node, index) => {
        positions.set(node.id, {
          x: (index % columns) * options.gap,
          y: Math.floor(index / columns) * options.gap,
        });
      });
      return { positions: keepFixed(positions, input) };
    },
  };
}

export interface ManualLayoutOptions {
  /**
   * Where to read a node's stored position from — `data.<key>`.
   * A canvas's positions are *data*, not something computed, which is the whole inversion that makes a
   * freeform canvas a mode of this engine rather than a different engine.
   */
  xField?: string;
  yField?: string;
  /** Spacing used to place a node that has no stored position yet, when no `size` is given. */
  gap?: number;
  /**
   * The box a node takes, in world units — what a parked node is given room for, and what a placed
   * node is assumed to fill when its data names no size of its own. Absent means a `gap`-sided square.
   *
   * A slot narrower than the card parked in it is how cards arrived overlapping: the default spacing
   * was 160 and a canvas card is 180 wide.
   */
  size?: { width: number; height: number };
  /**
   * The box a node of one kind takes, where it is not the card `size` — a card's opened field is a
   * one-line box, and given a card's room a column of them ran into the next card and spilled into
   * the tray. Keyed by node kind (`property`, `literal`, …).
   */
  kindSizes?: Record<string, { width: number; height: number }>;
  /** Data fields holding a node's own size, for a card somebody resized. */
  widthField?: string;
  heightField?: string;
  /** Clear space kept between a parked node and anything beside it. Default 0 without `size`, 24 with. */
  margin?: number;
  /**
   * Gather every node with no stored position in one labelled box beside the content, captioned with
   * this and a count, rather than in a tray across the top of the view.
   *
   * The tray follows the camera, so with positions never written for what it parked, the same cards
   * sat somewhere different after every reload or pan, with nothing drawn around them to say why they
   * were there. The box is worked out from the placed cards alone, so it is in the same place on
   * every visit, and it is a region the renderer draws, so "not put anywhere yet" is said rather than
   * left to be guessed. Absent keeps the tray.
   */
  unplacedLabel?: string;
  /** How many cards wide the box of unplaced cards is. Default 4. */
  unplacedColumns?: number;
  /**
   * Lay every node with no stored position out in rows on the canvas itself, below the placed content and
   * level with its left edge, with no box and no caption: a card nobody has placed is simply a card on the
   * canvas, at a free spot. `unplacedColumns` is how many cards wide a row is.
   *
   * Worked out from the placed cards alone, so every reader sees the same spot and nothing is written —
   * peers never race to place the same card. A card is placed for real by being moved, which stores a
   * coordinate and takes it out of the rows. Ignored while `unplacedLabel` names a box.
   */
  unplacedBelow?: boolean;
  /**
   * `origin`: open the canvas at actual size on its world's origin, the point `0,0` at the view's top
   * left (inset by the graph's fit margin), so a card stored at `x, y` is drawn there on screen. Absent,
   * a fit frames the content, centred. Content wider or taller than the view runs on past its edge, to
   * be panned to, as a page does.
   */
  frame?: 'origin';
}

/**
 * Positions come from the nodes themselves.
 *
 * The canvas case. Everything else here derives position from structure; this one treats position as
 * the data being edited, and only invents one for a node that has never been placed — arranged in a
 * grid off to one side rather than stacked at the origin, so a batch of new nodes is separable.
 */
/**
 * Where a node with no stored position goes.
 *
 * A row along the top of whatever is currently on screen — a tray of things that are on the canvas
 * and nowhere in particular, waiting to be put somewhere.
 *
 * In *view* rather than at the origin, which is the whole point. The origin is the one place
 * guaranteed to be wrong: it is wherever the reader is not, so a card created while panned
 * elsewhere appeared to vanish. Grouped in a row rather than scattered, so "I have not placed
 * these" reads as a state rather than as clutter — and a template can style them apart, since a
 * node the layout parked is one whose data carries no coordinate.
 *
 * Falls back to the origin before a surface has been measured, which is the one moment there is no
 * better answer.
 */
function trayPosition(input: LayoutInput, index: number, pitch: { x: number; y: number }, columns?: number): Point {
  const visible = input.visible;
  const perRow = columns ?? Math.max(1, Math.floor((visible?.width ?? pitch.x * 5) / pitch.x));
  const column = index % perRow;
  const row = Math.floor(index / perRow);
  // Inset by half a slot so the first card is not flush against the edge of the view. A position is
  // a node's centre, so half a slot in is also exactly where a slot-sized card's edge meets the view.
  return {
    x: (visible?.x ?? 0) + pitch.x / 2 + column * pitch.x,
    y: (visible?.y ?? 0) + pitch.y / 2 + row * pitch.y,
  };
}

/** Edges whose target goes in the column to its source's left — what a node says about itself, its properties. */
const LEFT_EDGE_TYPES: readonly string[] = ['property', 'value'];

/** How far out from its card a column of opened fields sits, in gaps. */
const BESIDE_GAPS = 6;

/** How many slots beside a parent are tried before a node goes to the tray. */
const SLOT_TRIES = 12;

/** A node's box around its centre, as edges. */
interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const boxAround = (at: Point, width: number, height: number): Box => ({
  left: at.x - width / 2,
  top: at.y - height / 2,
  right: at.x + width / 2,
  bottom: at.y + height / 2,
});

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

export function manualLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { xField: 'x', yField: 'y', gap: 160, ...(rawOptions as ManualLayoutOptions) };
  const size = options.size ?? { width: options.gap, height: options.gap };
  const margin = options.margin ?? (options.size ? 24 : 0);
  /** One slot of the tray: a node's box and the clear space after it. */
  const pitch = { x: size.width + margin, y: size.height + margin };
  const boxed = typeof options.unplacedLabel === 'string' && options.unplacedLabel !== '';
  /** Unplaced cards in rows below the content: parked afresh every run, as the box's are. */
  const below = !boxed && options.unplacedBelow === true;
  /** The box a node fills — its own size where its data names one, the option's otherwise. */
  const sizeOf = (node: LayoutInput['nodes'][number]) => {
    const width = Number(options.widthField ? node.data?.[options.widthField] : undefined);
    const height = Number(options.heightField ? node.data?.[options.heightField] : undefined);
    const base = options.kindSizes?.[node.kind ?? ''] ?? size;
    return {
      width: Number.isFinite(width) && width > 0 ? width : base.width,
      height: Number.isFinite(height) && height > 0 ? height : base.height,
    };
  };
  /*
    A drag held over the stored coordinate — until the stored coordinate moves.

    A hold that outlived its write was the bug: once somebody dragged a card, their canvas drew their
    drop point for the life of the page, whatever the data said afterwards. A peer moving the same
    card was written, synced, re-read and then overruled here, so two people who had both touched it
    each saw their own arrangement until a reload.

    So each hold remembers the coordinate it was made over (`over`), and the data wins the moment a
    read brings a different one — which is this agent's own write landing, or somebody else's. Until
    then it holds, which is what keeps a drop from snapping back for the round trip. `over` is
    `undefined` for a hold made on a node no run has read yet: the next run records what it finds
    rather than taking it as a change.
  */
  const pinned = new Map<string, { at: Point; over: Point | null | undefined }>();
  /** The coordinate each node carried on the last run — `null` for one that carried none. */
  let stored = new Map<string, Point | null>();

  const coordinateOf = (node: LayoutInput['nodes'][number]): Point | null => {
    const x = Number(node.data?.[options.xField]);
    const y = Number(node.data?.[options.yField]);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  };
  const sameCoordinate = (a: Point | null, b: Point | null) => (a && b ? a.x === b.x && a.y === b.y : a === b);
  /*
    Nodes this layout parked itself, so a later run can tell its own work from somebody else's.

    Without it the warning below fires on every healthy canvas. A card that has never been dragged
    carries no coordinate, so the first run parks it — and on the *second* run that parked position
    arrives as `previous`, which counts as reused. Nothing was read from data, nothing new was
    parked, something was reused: the exact shape of "this layout did nothing", reported at a canvas
    that had just laid out a set of freshly extracted cards perfectly well.
  */
  const parked = new Set<string>();
  /** The top left of the box's first slot, kept from run to run. */
  let boxOrigin: Point | null = null;

  return {
    id: 'manual',
    description:
      'Reads each node position from its own data; new nodes are parked in a grid, or in a labelled box beside the content.',
    // Position is the data here, so every node is placed and none is held *against* anything. Saying
    // so keeps a renderer from marking all of them as pinned, which marks the rule rather than the
    // exception and reads as every card being in some special state.
    derivesPositions: false,
    init(input): LayoutResult {
      const positions = new Map<string, Placement>();
      let unplaced = 0;
      let fromData = 0;
      let reused = 0;
      const seen = new Map<string, Point | null>();
      /** Nodes with nowhere yet, parked after everything else has claimed its room. */
      const toPark: LayoutInput['nodes'] = [];

      /*
        A node that has left the graph is forgotten — hidden, filtered out, deleted. The engine drops
        its position with it, so when it comes back it is parked afresh in whatever view the reader
        has now. That is on purpose: zooming out and showing a batch of suggestions again is how a
        reader moves one that landed on top of their work.
      */
      const present = new Set(input.nodes.map((node) => node.id));
      for (const id of parked) if (!present.has(id)) parked.delete(id);

      for (const node of input.nodes) {
        const coordinate = coordinateOf(node);
        seen.set(node.id, coordinate);

        const hold = pinned.get(node.id);
        if (hold && hold.over === undefined) hold.over = coordinate;
        if (hold && sameCoordinate(hold.over ?? null, coordinate)) {
          positions.set(node.id, { ...hold.at, fixed: true });
          continue;
        }
        // The stored coordinate moved under the hold: somebody's write landed, so the data answers.
        if (hold) pinned.delete(node.id);

        if (coordinate) {
          positions.set(node.id, { ...coordinate, fixed: true });
          // It has a coordinate of its own now — somebody dragged it — so this layout is no longer
          // the reason it is where it is. Forgetting keeps the set from growing for the life of the
          // canvas and from excusing a genuine no-op later.
          parked.delete(node.id);
          fromData += 1;
          continue;
        }
        const previous = input.previous?.get(node.id);
        /*
          With a box, a card with no position is parked afresh every run. Where the box is depends on
          the placed cards, which may have moved since, and a card kept where it was last time would be
          left outside the box. So is one arriving from another layout — switching out of the tree
          would otherwise leave every unplaced card where the tree drew it. Working it out afresh is
          also what makes the box the same on every visit.
        */
        if (previous && !boxed && !below) {
          positions.set(node.id, previous);
          // A position this layout invented is not evidence that it had nothing to do — it is the
          // evidence that it did something, one run ago.
          if (!parked.has(node.id)) reused += 1;
          continue;
        }
        toPark.push(node);
      }

      /*
        Parking, once everything else is where it is.

        Each new node takes the first slot of the tray whose box is clear of every node already
        placed — stored, held, or parked on an earlier run — rather than the slot its index names. By
        index, a second batch of suggestions restarted at slot 0 on top of the first, and a tray row
        drawn across the top of the view covered whatever the reader had put there.

        The tray starts in the view and is not confined to it. It is as wide as the view, or as wide as
        a square of what is being parked if that is wider, and it runs on past the bottom of the view
        for as long as there are nodes to seat. Confined to the view, a reader zoomed in close had room
        for two slots and every card after the second was stacked on them; overlapping is the one thing
        a parked card must not do, and a card below the fold is one zoom-out away. A reader who wants
        the whole batch in view zooms out and shows them again.
      */
      const taken: Box[] = [];
      for (const node of input.nodes) {
        const at = positions.get(node.id);
        if (!at) continue;
        const own = sizeOf(node);
        taken.push(boxAround(at, own.width, own.height));
      }
      /*
        A node opened out of another goes beside it: a card's fields in a column to its right, one
        under the next, and what it contains — a note's blocks — in a row below it.

        Parked in the tray, a field landed wherever the tray had room, which on a busy canvas is
        across the view from the card it is a field of, and the line between them was all that said
        so. Placed in the order the graph holds them, which is the order the expander returned, so a
        card's fields read top to bottom as its model declares them. A slot that would cover something
        is skipped for the next one along; only a node with nowhere near its parent goes to the tray.
      */
      const openedFrom = new Map<string, { parent: string; left: boolean }>();
      for (const edge of input.edges) {
        if (CONTAINMENT_EDGE_TYPES.includes(edge.type) && !openedFrom.has(edge.target))
          openedFrom.set(edge.target, { parent: edge.source, left: LEFT_EDGE_TYPES.includes(edge.type) });
      }
      const nextSlot = new Map<string, number>();
      const stillToPark: LayoutInput['nodes'] = [];
      const nodeById = new Map(input.nodes.map((node) => [node.id, node]));
      for (const node of toPark) {
        const from = openedFrom.get(node.id);
        const parentAt = from ? positions.get(from.parent) : undefined;
        const parent = from ? nodeById.get(from.parent) : undefined;
        if (!from || !parentAt || !parent) {
          stillToPark.push(node);
          continue;
        }
        const own = sizeOf(node);
        const parentSize = sizeOf(parent);
        const gap = Math.max(12, margin || 16);
        const key = `${from.parent}\u0000${from.left ? 'left' : 'right'}`;
        /*
          A column each side, from the card's top down: its properties to the left, what it contains to
          the right. They used to share the right and a row below, and grew into each other — a note's
          blocks displaced its properties and the other way round. Two columns cannot meet.

          Further out than the gap between them, because the lines to a column fan out from the card's
          edge, and at one gap they arrived bunched against it.
        */
        const reach = parentSize.width / 2 + gap * BESIDE_GAPS + own.width / 2;
        const slotAt = (index: number): Point => ({
          x: parentAt.x + (from.left ? -reach : reach),
          y: parentAt.y - parentSize.height / 2 + own.height / 2 + index * (own.height + gap / 2),
        });
        let index = nextSlot.get(key) ?? 0;
        let placed: Point | undefined;
        for (let tries = 0; tries < SLOT_TRIES && !placed; tries++, index++) {
          const candidate = slotAt(index);
          if (!taken.some((other) => overlaps(other, boxAround(candidate, own.width, own.height)))) placed = candidate;
        }
        if (!placed) {
          stillToPark.push(node);
          continue;
        }
        positions.set(node.id, { ...placed, fixed: true });
        taken.push(boxAround(placed, own.width, own.height));
        nextSlot.set(key, index);
        parked.add(node.id);
        unplaced += 1;
      }
      toPark.length = 0;
      toPark.push(...stillToPark);

      const regions: LayoutRegion[] = [];
      if (boxed && toPark.length) {
        /*
          The box: a grid to the right of everything placed, its top level with the content's top.

          Beside the content rather than in the view, because the view moves and the content does not:
          the same cards are in the same box after a reload, a pan or a visit from another computer.
          After that first run it stays put (below).
          A canvas with nothing placed yet has no content to stand beside, so the box starts at the
          origin, which is where the camera fits a canvas holding only the box.
        */
        const columns = Math.max(1, Math.floor(options.unplacedColumns ?? 4));
        const gutter = Math.max(margin, 24) * 3;
        const inset = Math.max(margin, 16);
        // The box goes round each card at its own size: one larger than a slot spills past the slot's edges.
        const slots = (origin: Point) => {
          const edges = { minX: origin.x, minY: origin.y, maxX: origin.x, maxY: origin.y };
          const at = toPark.map((node, index) => {
            const own = sizeOf(node);
            const point = {
              x: origin.x + (index % columns) * pitch.x + size.width / 2,
              y: origin.y + Math.floor(index / columns) * pitch.y + size.height / 2,
            };
            edges.minX = Math.min(edges.minX, point.x - own.width / 2);
            edges.minY = Math.min(edges.minY, point.y - own.height / 2);
            edges.maxX = Math.max(edges.maxX, point.x + own.width / 2);
            edges.maxY = Math.max(edges.maxY, point.y + own.height / 2);
            return point;
          });
          const bounds = {
            minX: edges.minX - inset,
            minY: edges.minY - inset,
            maxX: edges.maxX + inset,
            maxY: edges.maxY + inset,
          };
          return { at, bounds };
        };
        /*
          The box stays where it was while cards move around it. Worked out afresh from the content on
          every run, it followed each drag of a placed card. It moves only when a card lands on it.
        */
        const clear = (bounds: { minX: number; minY: number; maxX: number; maxY: number }) =>
          !taken.some((box) =>
            overlaps(box, { left: bounds.minX, top: bounds.minY, right: bounds.maxX, bottom: bounds.maxY }),
          );
        let box = boxOrigin ? slots(boxOrigin) : undefined;
        if (!box || !clear(box.bounds)) {
          const right = taken.length ? Math.max(...taken.map((other) => other.right)) : -gutter;
          const top = taken.length ? Math.min(...taken.map((other) => other.top)) : 0;
          boxOrigin = { x: right + gutter + inset, y: top + inset };
          box = slots(boxOrigin);
        }
        toPark.forEach((node, index) => {
          positions.set(node.id, { ...box.at[index], fixed: true });
          parked.add(node.id);
          unplaced += 1;
        });
        regions.push({
          id: 'manual:unplaced',
          // The count is here because only the layout knows it, and a box whose size the reader has to
          // estimate says less than "12".
          label: `${options.unplacedLabel} · ${toPark.length}`,
          bounds: box.bounds,
        });
        toPark.length = 0;
      } else {
        boxOrigin = null;
      }

      if (below && toPark.length) {
        /*
          Rows under everything placed, from its left edge: the same spot for every reader, since only
          the placed cards decide it. A canvas with nothing placed starts at the origin.
        */
        const columns = Math.max(1, Math.floor(options.unplacedColumns ?? 4));
        const left = taken.length ? Math.min(...taken.map((other) => other.left)) : 0;
        const top = taken.length ? Math.max(...taken.map((other) => other.bottom)) + Math.max(margin, 24) : 0;
        toPark.forEach((node, index) => {
          const at = {
            x: left + (index % columns) * pitch.x + size.width / 2,
            y: top + Math.floor(index / columns) * pitch.y + size.height / 2,
          };
          positions.set(node.id, { ...at, fixed: true });
          parked.add(node.id);
          unplaced += 1;
        });
        toPark.length = 0;
      }

      const visible = input.visible;
      const viewColumns = Math.max(1, Math.floor((visible?.width ?? pitch.x * 5) / pitch.x));
      const columns = Math.max(viewColumns, Math.ceil(Math.sqrt(toPark.length)));
      // Every slot is either free or holds one box, so the search always ends within this many.
      const limit = taken.length + toPark.length + columns;
      let cursor = 0;
      for (const node of toPark) {
        const own = sizeOf(node);
        let at: Point = trayPosition(input, cursor, pitch, columns);
        for (; cursor < limit * 4; cursor++) {
          const candidate = trayPosition(input, cursor, pitch, columns);
          if (!taken.some((box) => overlaps(box, boxAround(candidate, own.width, own.height)))) {
            at = candidate;
            cursor += 1;
            break;
          }
        }
        positions.set(node.id, { ...at, fixed: true });
        taken.push(boxAround(at, own.width, own.height));
        parked.add(node.id);
        unplaced += 1;
      }
      stored = seen;

      /*
        Say so only when this layout genuinely did nothing.

        The failure worth reporting is choosing `manual` for a graph that has no stored positions:
        every node keeps exactly where the previous layout left it, so on screen it is
        indistinguishable from a layout that ran and decided nothing needed moving — and "it silently
        does nothing" is the conclusion people reach.

        "No node carries x/y" is *not* that failure, and warning on it was wrong. A canvas whose cards
        have never been dragged carries no positions and is working perfectly: the nodes get parked
        into a grid, which is a visible arrangement and the whole reason `unplaced` exists. Reported
        anyway, it fired as a matter of course on every fresh canvas and then stayed on screen after
        the first drag made it untrue — a permanent warning about a state that had passed.

        So the test is what *happened*, not what was read: nothing from data, nothing parked, and
        something reused means every node stayed put and the layout was a no-op.
      */
      const warnings: string[] = [];
      if (fromData === 0 && unplaced === 0 && reused > 0) {
        warnings.push(
          `manual layout: no node carries "${options.xField}" and "${options.yField}", so every node was left exactly where it already was. ` +
            `It suits a canvas, where position is the data being edited — a graph without stored positions wants a layout that derives them.`,
        );
      }
      const frame = options.frame === 'origin' ? originFrame(positions, input, sizeOf) : undefined;
      return { positions, warnings, ...(regions.length ? { regions } : {}), ...(frame ? { frame } : {}) };
    },

    fix(id, at) {
      // Held in the layout rather than written back: persisting a position is a data mutation, and
      // the template decides whether a drag is worth writing (a canvas saves it, an explorer does not).
      // Every move of a drag re-holds over what was last read, so a peer's write that lands mid-drag
      // becomes the baseline rather than tearing the card out of the hand on the next run.
      if (at) pinned.set(id, { at, over: stored.get(id) });
      else pinned.delete(id);
    },
  };
}

/**
 * The frame a canvas opens on with `frame: 'origin'`: from the world's origin to the far edge of what is
 * placed, held at actual size and anchored at its top left.
 */
function originFrame(
  positions: Map<string, Placement>,
  input: LayoutInput,
  sizeOf: (node: LayoutInput['nodes'][number]) => { width: number; height: number },
): LayoutFrame {
  let maxX = 1;
  let maxY = 1;
  for (const node of input.nodes) {
    const at = positions.get(node.id);
    if (!at) continue;
    const own = sizeOf(node);
    maxX = Math.max(maxX, at.x + own.width / 2);
    maxY = Math.max(maxY, at.y + own.height / 2);
  }
  return { bounds: { minX: 0, minY: 0, maxX, maxY }, minZoom: 1, anchor: 'start' };
}

/** A user-pinned node stays where it was put, whatever the layout would prefer. */
function keepFixed(positions: Map<string, Placement>, input: LayoutInput): Map<string, Placement> {
  if (!input.previous) return positions;
  for (const [id, previous] of input.previous) {
    if (previous.fixed && positions.has(id)) positions.set(id, previous);
  }
  return positions;
}
