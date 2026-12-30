/**
 * Force layout, over d3-force.
 *
 * Adapting rather than writing one: d3-force is Barnes-Hut, well-tested, and already a dependency of
 * this repository. What this file adds is the two things the protocol asks for and d3 has no opinion
 * about — warm start, and containment.
 *
 * **Warm start.** d3's own model is "here are nodes, simulate from scratch", and a graph that gains
 * nodes continuously (expansion, and live query results arriving mid-call) would re-cook every time.
 * So previously-placed nodes are re-seeded at their last position with their velocity zeroed, and only
 * genuinely new nodes are dropped in cold — beside whichever neighbour introduced them, so they
 * arrive where they belong rather than in the middle of everything.
 *
 * **Containment.** Where the engine reports a parent holding children, a weak positional force pulls
 * those children toward their parent. Not true compound layout — that wants a hierarchical engine —
 * but enough that an expanded collection reads as a group rather than as its children scattered
 * across the canvas.
 */
import type { Layout, LayoutInput, LayoutResult, Placement, Point } from '@we/graph-protocol';
import type { GraphNode, LayoutRegion } from '@we/graph-protocol';
import {
  forceCenter,
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force';

export interface ForceLayoutOptions {
  /** Preferred edge length. */
  distance?: number;
  /** Node repulsion. More negative pushes further apart. */
  charge?: number;
  /** Pull toward the centre, 0–1. */
  centre?: number;
  /** Minimum spacing enforced between nodes, so labels stay readable. */
  collide?: number;
  /** How strongly children are held near an expanded parent, 0–1. */
  containment?: number;
  /** Ticks before the simulation is considered settled. */
  iterations?: number;
  /**
   * Seed the layout, so the same graph lays out the same way every time — what a map that is read
   * by where things are, or photographed, needs. Absent, it starts from fresh jitter each run.
   */
  seed?: number;
  /**
   * Run the whole simulation before the first paint and stop: a still drawing rather than one that
   * settles in front of the reader. With `seed`, the same picture on every load.
   */
  settle?: boolean;
  /**
   * Keep the boxes of chips and cards apart, by their real sizes (`LayoutInput.sizes`), with this much
   * clear space between them across and down. Without it, collision treats every node as a circle
   * `collide` across, which lets two long labels overlap and keeps two short ones needlessly far.
   */
  boxes?: { gapX?: number; gapY?: number };
  /**
   * Hold nodes that share a value together: the dotted path of a field (`data.topic`) whose value
   * names each node's group. Groups gather round homes — `groups[value].at` where given, otherwise
   * spread on a ring — so a map of several communities reads as several places.
   */
  groupBy?: string;
  /** Follow each hull's caption with how many nodes it holds: "Garden 6". */
  groupCounts?: boolean;
  /**
   * The clear space kept between two groups' hulls once the simulation settles; whole groups move
   * apart until no two overlap. Default 28. Only with `hulls` and `settle`.
   */
  hullGap?: number;
  /** How hard a group pulls its members home, 0–1. */
  groupStrength?: number;
  /** Each group's home, name and colour, by the value `groupBy` reads. */
  groups?: Record<string, { at?: [number, number]; label?: string; color?: string }>;
  /** Draw each group as a region round its members — a hull in its colour, named by its label. */
  hulls?: boolean;
  /** Preferred edge length by edge type, for a map where some kinds of link are closer than others. */
  distanceBy?: Record<string, number>;
  /**
   * Where somebody put a card: the node data fields holding its x and y, as `manual` reads them. A node
   * carrying a finite number in both is pinned there, and the rest float under the forces around it —
   * so a canvas keeps what people arranged and lets what nobody has placed settle by its relations.
   * A placement outranks `previous`, which is where the simulation last left a card that has none.
   */
  placedBy?: { x?: string; y?: string };
}

interface Datum extends SimulationNodeDatum {
  id: string;
}

const DEFAULTS = {
  distance: 90,
  charge: -220,
  centre: 0.05,
  collide: 28,
  containment: 0.08,
  iterations: 220,
};

/** Whether a node carries a finite number in both of the fields a placement is read from. */
function isPlaced(node: GraphNode, x: string, y: string): boolean {
  return Number.isFinite(node.data?.[x]) && Number.isFinite(node.data?.[y]);
}

/** A small seeded generator (mulberry32): the same seed, the same sequence. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A dotted path read off a node: `data.topic`, `type`. */
function readPath(node: GraphNode, path: string): unknown {
  let at: unknown = node;
  for (const key of path.split('.'))
    at = at && typeof at === 'object' ? (at as Record<string, unknown>)[key] : undefined;
  return at;
}

/** Convex hull of a point set (monotone chain), counter-clockwise. */
export function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function forceLayout(rawOptions?: Record<string, unknown>): Layout {
  const options = { ...DEFAULTS, ...(rawOptions as ForceLayoutOptions | undefined) };
  let simulation: Simulation<Datum, SimulationLinkDatum<Datum>> | undefined;
  let data: Datum[] = [];
  let ticks = 0;
  let regionsFor: () => LayoutRegion[] | undefined = () => undefined;
  let half: (id: string) => { w: number; h: number } = () => ({ w: 0, h: 0 });
  const withRegions = (result: LayoutResult): LayoutResult => {
    const regions = regionsFor();
    return regions ? { ...result, regions } : result;
  };

  function snapshot(): Map<string, Placement> {
    const positions = new Map<string, Placement>();
    for (const datum of data) {
      positions.set(datum.id, {
        x: datum.x ?? 0,
        y: datum.y ?? 0,
        ...(datum.fx != null ? { fixed: true } : {}),
      });
    }
    return positions;
  }

  return {
    id: 'force',
    description: 'Force-directed layout with warm start and light containment for expanded groups.',

    init(input: LayoutInput): LayoutResult {
      const { width, height } = input.viewport;
      const previous = input.previous;

      // Where a new node should appear: next to a neighbour that is already placed, so an expansion
      // grows out of the node that was clicked instead of erupting from the centre.
      const placedNeighbour = (id: string): Point | undefined => {
        for (const edge of input.edges) {
          const other = edge.source === id ? edge.target : edge.target === id ? edge.source : undefined;
          const at = other ? previous?.get(other) : undefined;
          if (at) return at;
        }
        return undefined;
      };

      const random = options.seed !== undefined ? seededRandom(options.seed) : Math.random;
      const groupOf = new Map<string, string>();
      if (options.groupBy)
        for (const node of input.nodes) {
          const value = readPath(node, options.groupBy);
          if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
            groupOf.set(node.id, String(value));
        }
      const groupIds = [...new Set(groupOf.values())];
      const homes = new Map<string, Point>();
      groupIds.forEach((id, index) => {
        const given = options.groups?.[id]?.at;
        const angle = (index / Math.max(1, groupIds.length)) * Math.PI * 2 - Math.PI / 2;
        homes.set(
          id,
          given
            ? { x: given[0], y: given[1] }
            : { x: width / 2 + Math.cos(angle) * width * 0.28, y: height / 2 + Math.sin(angle) * height * 0.28 },
        );
      });

      const placedX = options.placedBy ? (options.placedBy.x ?? 'x') : undefined;
      const placedY = options.placedBy ? (options.placedBy.y ?? 'y') : undefined;
      /*
        Where the cards nobody placed gather: the middle of the cards somebody did, since those are where
        the canvas is; the viewport's middle only when nothing is placed. A placement is in the canvas's
        own coordinates and the viewport's middle is not, so without this a card with no place was drawn
        toward a point that has nothing to do with where the rest of the canvas sits.
      */
      const pinned = placedX && placedY ? input.nodes.filter((node) => isPlaced(node, placedX, placedY)) : [];
      const middle: Point = pinned.length
        ? {
            x: pinned.reduce((sum, node) => sum + (node.data?.[placedX!] as number), 0) / pinned.length,
            y: pinned.reduce((sum, node) => sum + (node.data?.[placedY!] as number), 0) / pinned.length,
          }
        : { x: width / 2, y: height / 2 };
      data = input.nodes.map((node) => {
        if (placedX && placedY) {
          const rawX = node.data?.[placedX];
          const rawY = node.data?.[placedY];
          const px = typeof rawX === 'number' ? rawX : Number.NaN;
          const py = typeof rawY === 'number' ? rawY : Number.NaN;
          if (Number.isFinite(px) && Number.isFinite(py)) {
            return { id: node.id, x: px, y: py, vx: 0, vy: 0, fx: px, fy: py };
          }
        }
        const at = previous?.get(node.id);
        if (at) {
          return { id: node.id, x: at.x, y: at.y, vx: 0, vy: 0, ...(at.fixed ? { fx: at.x, fy: at.y } : {}) };
        }
        const home = groupOf.has(node.id) ? homes.get(groupOf.get(node.id)!) : undefined;
        const anchor = placedNeighbour(node.id) ?? home;
        const jitter = () => (random() - 0.5) * 60;
        return anchor
          ? { id: node.id, x: anchor.x + jitter(), y: anchor.y + jitter() }
          : { id: node.id, x: middle.x + jitter(), y: middle.y + jitter() };
      });

      const byId = new Map(data.map((datum) => [datum.id, datum]));
      const links = input.edges
        .filter((edge) => byId.has(edge.source) && byId.has(edge.target))
        .map((edge) => ({ source: edge.source, target: edge.target, type: edge.type }));
      const sizes = input.sizes;
      half = (id: string) => {
        const size = sizes?.get(id);
        return size ? { w: size.width / 2, h: size.height / 2 } : { w: options.collide / 2, h: options.collide / 2 };
      };
      const lengthOf = (link: { source: unknown; target: unknown; type?: string }) => {
        const base = (link.type ? options.distanceBy?.[link.type] : undefined) ?? options.distance;
        if (!options.boxes) return base;
        // Measured between box edges rather than centres, so a long label does not swallow its line.
        const a = typeof link.source === 'object' ? (link.source as Datum).id : (link.source as string);
        const b = typeof link.target === 'object' ? (link.target as Datum).id : (link.target as string);
        return base + (half(a).w + half(b).w) / 2;
      };

      simulation?.stop();
      simulation = forceSimulation<Datum>(data)
        .force('charge', forceManyBody().strength(options.charge))
        .force(
          'link',
          forceLink<Datum, SimulationLinkDatum<Datum>>(links)
            .id((datum) => datum.id)
            .distance(lengthOf),
        )
        .force('centre', forceCenter(middle.x, middle.y).strength(options.centre))
        .force('collide', options.boxes ? null : forceCollide(options.collide))
        .stop();
      if (options.seed !== undefined) simulation.randomSource(random);
      if (options.boxes) simulation.force('boxes', boxCollide(data, half, options.boxes, 0.8));
      if (groupOf.size) {
        const strength = options.groupStrength ?? 0.12;
        const homeOf = (d: Datum, axis: 'x' | 'y') => {
          const group = groupOf.get(d.id);
          const at = group ? homes.get(group) : undefined;
          return at ? at[axis] : axis === 'x' ? width / 2 : height / 2;
        };
        simulation
          .force(
            'groupX',
            forceX<Datum>((d) => homeOf(d, 'x')).strength((d) => (groupOf.has(d.id) ? strength : 0)),
          )
          .force(
            'groupY',
            forceY<Datum>((d) => homeOf(d, 'y')).strength((d) => (groupOf.has(d.id) ? strength : 0)),
          );
      }
      regionsFor = () => {
        if (!options.hulls || !groupOf.size) return undefined;
        const regions: LayoutRegion[] = [];
        for (const group of groupIds) {
          const corners: Point[] = [];
          for (const datum of data) {
            if (groupOf.get(datum.id) !== group) continue;
            const { w, h } = half(datum.id);
            const pad = 14;
            const x = datum.x ?? 0;
            const y = datum.y ?? 0;
            corners.push(
              { x: x - w - pad, y: y - h - pad },
              { x: x + w + pad, y: y - h - pad },
              { x: x + w + pad, y: y + h + pad },
              { x: x - w - pad, y: y + h + pad },
            );
          }
          if (!corners.length) continue;
          const outline = convexHull(corners);
          const xs = outline.map((p) => p.x);
          const ys = outline.map((p) => p.y);
          const meta = options.groups?.[group];
          regions.push({
            id: `group:${group}`,
            label: options.groupCounts
              ? `${meta?.label ?? group} ${data.filter((d) => groupOf.get(d.id) === group).length}`
              : (meta?.label ?? group),
            bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) },
            outline,
            ...(meta?.color ? { color: meta.color } : {}),
          });
        }
        return regions;
      };

      if (input.containment?.size && options.containment > 0) {
        const parentOf = new Map<string, string>();
        for (const [parent, children] of input.containment) {
          for (const child of children) parentOf.set(child, parent);
        }
        const anchorFor = (datum: Datum, axis: 'x' | 'y'): number => {
          const parent = parentOf.get(datum.id);
          const at = parent ? byId.get(parent) : undefined;
          return at?.[axis] ?? (axis === 'x' ? width / 2 : height / 2);
        };
        simulation
          .force(
            'containX',
            forceX<Datum>((d) => anchorFor(d, 'x')).strength((d) => (parentOf.has(d.id) ? options.containment : 0)),
          )
          .force(
            'containY',
            forceY<Datum>((d) => anchorFor(d, 'y')).strength((d) => (parentOf.has(d.id) ? options.containment : 0)),
          );
      }

      ticks = 0;
      if (options.settle) {
        simulation.tick(options.iterations);
        ticks = options.iterations;
        // Hard passes after the simulation cools, so no two boxes are left overlapping.
        if (options.boxes) separateBoxes(data, half, options.boxes, 60);
        if (options.hulls && groupOf.size) separateGroups(data, groupOf, half, options.hullGap ?? 28);
        return withRegions({ positions: snapshot() });
      }
      // One tick immediately, so the first paint has real positions rather than the seed jitter.
      simulation.tick();
      return withRegions({ positions: snapshot(), running: data.length > 1 });
    },

    tick(): LayoutResult {
      if (!simulation) return { positions: snapshot() };
      // Several d3 ticks per frame: one per animation frame settles too slowly to look deliberate on
      // a graph of any size, and the cost is linear.
      simulation.tick(3);
      ticks += 3;
      const running = ticks < options.iterations;
      if (!running && options.boxes) separateBoxes(data, half, options.boxes, 30);
      return withRegions({ positions: snapshot(), running });
    },

    fix(id: string, at: Point | null): void {
      const datum = data.find((d) => d.id === id);
      if (!datum) return;
      if (at) {
        datum.fx = at.x;
        datum.fy = at.y;
        datum.x = at.x;
        datum.y = at.y;
        // Re-energise, or dragging a node in a settled graph moves it without anything responding.
        simulation?.alphaTarget(0.15).restart();
        ticks = 0;
      } else {
        datum.fx = null;
        datum.fy = null;
        simulation?.alphaTarget(0);
      }
    },

    stop(): void {
      simulation?.stop();
      simulation = undefined;
    },
  };
}

type Half = (id: string) => { w: number; h: number };

/** Push two boxes apart along the axis they overlap least on, each by half, unless one is pinned. */
function pushApart(a: Datum, b: Datum, half: Half, gap: { gapX?: number; gapY?: number }, strength: number) {
  const ha = half(a.id);
  const hb = half(b.id);
  const dx = (b.x ?? 0) - (a.x ?? 0);
  const dy = (b.y ?? 0) - (a.y ?? 0);
  const overlapX = ha.w + hb.w + (gap.gapX ?? 16) - Math.abs(dx);
  const overlapY = ha.h + hb.h + (gap.gapY ?? 20) - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return;
  const aFixed = a.fx != null;
  const bFixed = b.fx != null;
  if (aFixed && bFixed) return;
  const share = aFixed ? [0, 1] : bFixed ? [1, 0] : [0.5, 0.5];
  if (overlapX / (ha.w + hb.w) < overlapY / (ha.h + hb.h)) {
    const move = overlapX * strength * (dx < 0 ? -1 : 1);
    a.x = (a.x ?? 0) - move * share[0];
    b.x = (b.x ?? 0) + move * share[1];
  } else {
    const move = overlapY * strength * (dy < 0 ? -1 : 1);
    a.y = (a.y ?? 0) - move * share[0];
    b.y = (b.y ?? 0) + move * share[1];
  }
}

/** A d3 force keeping rectangular boxes apart — chips are as wide as their labels, not round. */
function boxCollide(nodes: Datum[], half: Half, gap: { gapX?: number; gapY?: number }, strength: number) {
  return () => {
    for (let i = 0; i < nodes.length; i += 1)
      for (let j = i + 1; j < nodes.length; j += 1) pushApart(nodes[i], nodes[j], half, gap, strength * 0.5);
  };
}

/** Hard separation, after the simulation: full-strength passes until no two boxes overlap. */
function separateBoxes(nodes: Datum[], half: Half, gap: { gapX?: number; gapY?: number }, passes: number) {
  for (let pass = 0; pass < passes; pass += 1)
    for (let i = 0; i < nodes.length; i += 1)
      for (let j = i + 1; j < nodes.length; j += 1) pushApart(nodes[i], nodes[j], half, gap, 1);
}

/**
 * Move whole groups apart until no two groups' boxes overlap — what keeps two hulls from running into
 * each other. Each group moves as one, so nothing inside a group changes shape; the push is along the
 * axis that needs the shorter move, shared between the two.
 */
function separateGroups(nodes: Datum[], groupOf: Map<string, string>, half: Half, gap: number): void {
  const groups = [...new Set(groupOf.values())];
  const box = (group: string) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const d of nodes) {
      if (groupOf.get(d.id) !== group) continue;
      const { w, h } = half(d.id);
      minX = Math.min(minX, (d.x ?? 0) - w);
      maxX = Math.max(maxX, (d.x ?? 0) + w);
      minY = Math.min(minY, (d.y ?? 0) - h);
      maxY = Math.max(maxY, (d.y ?? 0) + h);
    }
    return { minX, minY, maxX, maxY };
  };
  // A group with a pinned card in it cannot move as one: its cards were put where they are.
  const held = new Set(nodes.filter((d) => d.fx != null && groupOf.has(d.id)).map((d) => groupOf.get(d.id)!));
  const shift = (group: string, dx: number, dy: number) => {
    for (const d of nodes)
      if (groupOf.get(d.id) === group) {
        d.x = (d.x ?? 0) + dx;
        d.y = (d.y ?? 0) + dy;
      }
  };
  for (let pass = 0; pass < 80; pass += 1) {
    let moved = false;
    for (let i = 0; i < groups.length; i += 1)
      for (let j = i + 1; j < groups.length; j += 1) {
        const a = box(groups[i]);
        const b = box(groups[j]);
        const overlapX = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + gap;
        const overlapY = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY) + gap;
        if (overlapX <= 0 || overlapY <= 0) continue;
        // Each moves its half, or the whole of it where the other is held; where both are held the
        // overlap stays rather than a pinned card moving.
        const heldA = held.has(groups[i]);
        const heldB = held.has(groups[j]);
        if (heldA && heldB) continue;
        moved = true;
        const shareA = heldA ? 0 : heldB ? 1 : 0.5;
        const shareB = heldB ? 0 : heldA ? 1 : 0.5;
        if (overlapX < overlapY) {
          const step = overlapX * (b.minX + b.maxX >= a.minX + a.maxX ? 1 : -1);
          shift(groups[i], -step * shareA, 0);
          shift(groups[j], step * shareB, 0);
        } else {
          const step = overlapY * (b.minY + b.maxY >= a.minY + a.maxY ? 1 : -1);
          shift(groups[i], 0, -step * shareA);
          shift(groups[j], 0, step * shareB);
        }
      }
    if (!moved) break;
  }
}
