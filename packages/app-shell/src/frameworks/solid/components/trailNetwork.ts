/**
 * The trail behind a cursor, as a small network: where the pointer passes, nodes appear a little either
 * side of its path, link to their near neighbours, drift apart and fade. A soft glow runs along the
 * last moment of the path underneath.
 *
 * Plain state and arithmetic, in the layer's pixels, so it can be tested without a canvas. The
 * component (`CursorTrails.tsx`) feeds it where each cursor is aimed and draws what it says.
 *
 * The cursor itself glides to each new position over its ease time, in CSS, so the trail follows
 * where the cursor is *drawn* — part-way along that glide — rather than where it is going. Otherwise
 * the nodes would appear ahead of the arrow.
 */

/** How long a node lives, from where the cursor passed to gone. */
export const NODE_LIFE_MS = 750;
/** How long the glow under the nodes remembers the path. */
export const GLOW_MS = 350;
/** About one node per this many pixels travelled, counted across frames. */
const SPACING_PX = 9;
/** How far either side of the path a node lands, at most. */
const SCATTER_PX = 11;
/** Nodes this close are linked. */
export const LINK_PX = 30;

interface Aim {
  x: number;
  y: number;
  t: number;
}

export interface TrailNode {
  x: number;
  y: number;
  /** Drift, in pixels over its life. */
  vx: number;
  vy: number;
  born: number;
  size: number;
}

export interface Trail {
  aims: Aim[];
  /** Where the cursor was drawn, recently: the glow's path. */
  path: Aim[];
  nodes: TrailNode[];
  /** Distance travelled since the last node, in nodes. */
  carry: number;
  last?: { x: number; y: number };
  easeMs: number;
  rand: () => number;
}

/** A trail for one cursor. Seeded by its id, so the same movement scatters the same way. */
export function createTrail(id: string, easeMs: number): Trail {
  let seed = 0x9e3779b9;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 0x01000193) >>> 0;
  seed = (seed % 2147483646) + 1;
  return {
    aims: [],
    path: [],
    nodes: [],
    carry: 0,
    easeMs,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  };
}

/** The cursor was aimed at `x, y` at `t`. Repeats are ignored: a cursor holding still adds nothing. */
export function aim(trail: Trail, x: number, y: number, t: number): void {
  const last = trail.aims[trail.aims.length - 1];
  if (last && last.x === x && last.y === y) return;
  trail.aims.push({ x, y, t });
  if (trail.aims.length > 8) trail.aims.splice(0, trail.aims.length - 8);
}

/**
 * Where the cursor is drawn at `now`: gliding from the aim before the latest to the latest, over the
 * ease time that started when the latest arrived. Undefined until it has been aimed anywhere.
 */
export function drawnAt(trail: Trail, now: number): { x: number; y: number } | undefined {
  const latest = trail.aims[trail.aims.length - 1];
  if (!latest) return undefined;
  const before = trail.aims[trail.aims.length - 2];
  if (!before || trail.easeMs <= 0) return { x: latest.x, y: latest.y };
  const k = Math.min(1, Math.max(0, (now - latest.t) / trail.easeMs));
  return { x: before.x + (latest.x - before.x) * k, y: before.y + (latest.y - before.y) * k };
}

/** Moves the trail on to `now`: new nodes where the cursor has passed, old ones gone. True while anything shows. */
export function advance(trail: Trail, now: number): boolean {
  const at = drawnAt(trail, now);
  if (at) {
    if (trail.last) {
      const dx = at.x - trail.last.x;
      const dy = at.y - trail.last.y;
      trail.carry += Math.hypot(dx, dy) / SPACING_PX;
      const count = Math.floor(trail.carry);
      trail.carry -= count;
      for (let i = 0; i < count; i++) {
        const f = (i + trail.rand()) / count;
        const angle = trail.rand() * Math.PI * 2;
        const r = 2 + trail.rand() * (SCATTER_PX - 2);
        const drift = 4 + trail.rand() * 8;
        trail.nodes.push({
          x: trail.last.x + dx * f + Math.cos(angle) * r,
          y: trail.last.y + dy * f + Math.sin(angle) * r,
          vx: Math.cos(angle) * drift,
          // A little downward, as if settling.
          vy: Math.sin(angle) * drift + 3,
          born: now,
          size: 0.8 + trail.rand() * 0.8,
        });
      }
      if (dx !== 0 || dy !== 0) trail.path.push({ x: at.x, y: at.y, t: now });
    }
    trail.last = at;
  }
  trail.nodes = trail.nodes.filter((node) => now - node.born < NODE_LIFE_MS);
  trail.path = trail.path.filter((point) => now - point.t < GLOW_MS);
  const latest = trail.aims[trail.aims.length - 1];
  const gliding = !!latest && now - latest.t < trail.easeMs;
  return gliding || trail.nodes.length > 0 || trail.path.length > 0;
}

/** A node as drawn at `now`: where it has drifted to, and how fresh it is (1 just made, 0 gone). */
export interface DrawnNode {
  x: number;
  y: number;
  fresh: number;
  size: number;
}

export function nodesAt(trail: Trail, now: number): DrawnNode[] {
  return trail.nodes.map((node) => {
    const age = Math.min(1, (now - node.born) / NODE_LIFE_MS);
    const ease = (1 - (1 - age) ** 2) * 0.6;
    return { x: node.x + node.vx * ease, y: node.y + node.vy * ease, fresh: 1 - age, size: node.size };
  });
}

/** Which nodes are linked: each to the next few made after it, when they are close. */
export function linksOf(nodes: DrawnNode[]): [DrawnNode, DrawnNode, number][] {
  const out: [DrawnNode, DrawnNode, number][] = [];
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < Math.min(nodes.length, i + 6); j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (d <= LINK_PX) out.push([nodes[i], nodes[j], d]);
    }
  }
  return out;
}

/**
 * Where along the gradient a part this fresh sits: 1 is the pink end, 0 the purple. Curved so the
 * colour reaches the far end while the trail is still bright — linear, the far end only arrived as
 * the trail faded out, and a trail read as all one colour.
 */
export const gradientAt = (fresh: number): number => fresh ** 2.5;
