/**
 * `mend`: a tiled labyrinth of short wiggly segments with holes. Segments wear away near a slowly
 * drifting centre and are repaired by small accent diamonds flying in from spare material, which
 * regrow the gap from the end they land on. The pointer speeds repair where it passes and, where it
 * rests over a hole, plants a temporary bridge.
 *
 * ## The labyrinth
 *
 * Grown from the seed rather than traced from artwork: the centrelines of a random stripe pattern,
 * broken at their junctions into short pieces — see `labyrinth`. It tiles, so any size is covered
 * by copies of one tile that meet at the seams.
 */
import {
  clamp,
  f1,
  type FieldKit,
  type FieldPattern,
  type FieldPointer,
  HAIRLINE,
  lcg,
  type Point,
  seededHash,
} from './shared';

const DEFAULT_SEED = 716;
/** The tile, in pixels (the reference tile's size), and the labyrinth's wavelength in it. */
const TILE_W = 364.8;
const TILE_H = 273.6;
const WAVELENGTH = 17;
/** Waves summed for the field; more is closer to an isotropic maze and costs only at build. */
const WAVES = 64;
/** Skeleton pixel size, in pixels of the field. */
const PX = 1.2;
/** Branches shorter than this many skeleton pixels that end in nothing are trimmed as noise. */
const SPUR = 5;
/** A segment is at most about this long, in skeleton pixels. */
const PIECE = 12;

type Poly = Point[];

const tiles = new Map<number, Poly[]>();

/**
 * The labyrinth for a seed: short polylines in one tile's coordinates (they may run past its edges,
 * and copies of the tile meet them there).
 *
 * Four steps, all on a grid that wraps at the tile's edges:
 *
 * 1. A random-wave field: plane waves of one wavelength, each with a whole number of periods across
 *    the tile, so the field — and everything after it — tiles without a seam.
 * 2. Its two sides, above zero and below: each a maze of meandering stripes that branch and end.
 * 3. Both thinned to one-pixel centrelines (Zhang–Suen), which run between each other.
 * 4. The centrelines traced into polylines that break at every junction, smoothed, and cut into
 *    short pieces. Pieces meeting at a junction or a cut share the end point, which is what repair
 *    grows from.
 */
export function labyrinth(seed: number): Poly[] {
  const cached = tiles.get(seed);
  if (cached) return cached;
  const rng = lcg(Math.imul(seed, 2654435761) + 97);
  const nx = Math.round(TILE_W / PX);
  const ny = Math.round(TILE_H / PX);
  const sx = TILE_W / nx;
  const sy = TILE_H / ny;
  const at = (i: number, j: number) => (((j % ny) + ny) % ny) * nx + (((i % nx) + nx) % nx);

  // 1. Wave numbers (a, b) within a narrow band of 1/λ: every one fits the tile exactly.
  const k0 = 1 / WAVELENGTH;
  const ring: [number, number][] = [];
  const amax = Math.ceil(TILE_W * k0 * 1.2);
  const bmax = Math.ceil(TILE_H * k0 * 1.2);
  for (let a = 0; a <= amax; a++)
    for (let b = -bmax; b <= bmax; b++) {
      if (a === 0 && b <= 0) continue;
      if (Math.abs(Math.hypot(a / TILE_W, b / TILE_H) - k0) < 0.08 * k0) ring.push([a, b]);
    }
  const waves = Array.from({ length: WAVES }, () => {
    const [a, b] = ring[Math.floor(rng() * ring.length)];
    return { a: (2 * Math.PI * a) / nx, b: (2 * Math.PI * b) / ny, phase: 2 * Math.PI * rng() };
  });
  // Separable: cos(ai + bj + φ) = cos(ai)cos(bj + φ) − sin(ai)sin(bj + φ).
  const field = new Float32Array(nx * ny);
  for (const w of waves) {
    const ca = Float32Array.from({ length: nx }, (_, i) => Math.cos(w.a * i));
    const sa = Float32Array.from({ length: nx }, (_, i) => Math.sin(w.a * i));
    for (let j = 0; j < ny; j++) {
      const cb = Math.cos(w.b * j + w.phase);
      const sb = Math.sin(w.b * j + w.phase);
      const row = j * nx;
      for (let i = 0; i < nx; i++) field[row + i] += ca[i] * cb - sa[i] * sb;
    }
  }

  // 2–3. Each side of the zero level — the stripes and the gaps between them — thinned to its
  // centrelines. The two sets of lines never touch, and between them they run roughly parallel.
  const ring8 = (b: Uint8Array, i: number, j: number) => [
    b[at(i, j - 1)],
    b[at(i + 1, j - 1)],
    b[at(i + 1, j)],
    b[at(i + 1, j + 1)],
    b[at(i, j + 1)],
    b[at(i - 1, j + 1)],
    b[at(i - 1, j)],
    b[at(i - 1, j - 1)],
  ];
  const transitions = (n: number[]) => {
    let t = 0;
    for (let k = 0; k < 8; k++) if (!n[k] && n[(k + 1) % 8]) t++;
    return t;
  };
  const thin = (b: Uint8Array) => {
    for (let changed = true; changed;) {
      changed = false;
      for (const pass of [0, 1]) {
        const drop: number[] = [];
        for (let j = 0; j < ny; j++)
          for (let i = 0; i < nx; i++) {
            const p = j * nx + i;
            if (!b[p]) continue;
            const n = ring8(b, i, j);
            const count = n.reduce((s, v) => s + v, 0);
            if (count < 2 || count > 6 || transitions(n) !== 1) continue;
            const [n2, , n4, , n6, , n8] = n;
            if (pass === 0 ? n2 * n4 * n6 || n4 * n6 * n8 : n2 * n4 * n8 || n2 * n6 * n8) continue;
            drop.push(p);
          }
        for (const p of drop) b[p] = 0;
        if (drop.length) changed = true;
      }
    }
    return b;
  };
  const above = thin(Uint8Array.from(field, (v) => (v > 0 ? 1 : 0)));
  const below = thin(Uint8Array.from(field, (v) => (v > 0 ? 0 : 1)));
  const img = Uint8Array.from(above, (v, p) => v | below[p]);

  // 4. Trace. A pixel is a node when its neighbourhood does not cross the line exactly twice: an end
  // (once) or a junction (three or more). Adjacent junction pixels are one junction, at their centre.
  const OFFS = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
    [1, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
  ];
  const coord = (p: number): Point => ({ x: (p % nx) * sx, y: Math.floor(p / nx) * sy });
  const neighbours = (p: number) => {
    const i = p % nx;
    const j = Math.floor(p / nx);
    const out: number[] = [];
    for (const [di, dj] of OFFS) {
      const q = at(i + di, j + dj);
      if (img[q]) out.push(q);
    }
    return out;
  };
  const isNode = new Uint8Array(nx * ny);
  const ends = new Uint8Array(nx * ny);
  for (let p = 0; p < img.length; p++) {
    if (!img[p]) continue;
    const t = transitions(ring8(img, p % nx, Math.floor(p / nx)));
    if (t !== 2) isNode[p] = 1;
    if (t <= 1) ends[p] = 1;
  }
  const junction = new Map<number, Point>();
  for (let p = 0; p < img.length; p++) {
    if (!isNode[p] || junction.has(p)) continue;
    const cluster = [p];
    junction.set(p, coord(p));
    for (let c = 0; c < cluster.length; c++)
      for (const q of neighbours(cluster[c]))
        if (isNode[q] && !junction.has(q)) {
          junction.set(q, coord(q));
          cluster.push(q);
        }
    // The cluster's centre, unwrapped about its first pixel.
    const first = coord(p);
    let cx = 0;
    let cy = 0;
    for (const q of cluster) {
      const c = unwrapNear(first, coord(q));
      cx += c.x;
      cy += c.y;
    }
    const centre = { x: cx / cluster.length, y: cy / cluster.length };
    for (const q of cluster) junction.set(q, centre);
  }

  const used = new Uint8Array(nx * ny);
  const polys: Poly[] = [];
  const emit = (pixels: number[], closedLoop: boolean) => {
    const startNode = isNode[pixels[0]];
    const endNode = isNode[pixels[pixels.length - 1]];
    const dangling = (startNode && ends[pixels[0]]) || (endNode && ends[pixels[pixels.length - 1]]);
    if (pixels.length < 3 || (dangling && pixels.length < SPUR)) return;
    // Unwrap along the path, then smooth the interior once, keeping some of the pixel wobble; ends
    // stay put so pieces still meet.
    const pts: Point[] = [];
    for (const p of pixels) {
      const c =
        startNode && p === pixels[0]
          ? junction.get(p)!
          : endNode && p === pixels[pixels.length - 1]
            ? junction.get(p)!
            : coord(p);
      pts.push(pts.length ? unwrapNear(pts[pts.length - 1], c) : c);
    }
    for (let k = 1; k < pts.length - 1; k++)
      pts[k] = {
        x: (pts[k - 1].x + 2 * pts[k].x + pts[k + 1].x) / 4,
        y: (pts[k - 1].y + 2 * pts[k].y + pts[k + 1].y) / 4,
      };
    if (closedLoop) pts.push(pts[0]);
    const n = Math.max(1, Math.round((pts.length - 1) / PIECE));
    const len = (pts.length - 1) / n;
    for (let s = 0; s < n; s++) {
      const piece = pts.slice(Math.round(s * len), Math.round((s + 1) * len) + 1);
      // Every other point is plenty for a spline; keep both ends.
      polys.push(piece.filter((_, k) => k % 2 === 0 || k === piece.length - 1));
    }
  };
  const walk = (from: number, first: number) => {
    const path = [from, first];
    let prev = from;
    let cur = first;
    while (!isNode[cur]) {
      used[cur] = 1;
      const options = neighbours(cur).filter(
        (q) => q !== prev && (isNode[q] ? q !== from || path.length > 3 : !used[q]),
      );
      if (!options.length) break;
      // Prefer a side neighbour to a corner one, so a staircase is walked pixel by pixel.
      const next = options[0];
      path.push(next);
      prev = cur;
      cur = next;
    }
    return path;
  };
  const seen = new Set<string>();
  for (let p = 0; p < img.length; p++) {
    if (!isNode[p]) continue;
    for (const q of neighbours(p)) {
      if (isNode[q] || used[q]) continue;
      const path = walk(p, q);
      const key = `${path[0]}:${path[1]}`;
      if (seen.has(key)) continue;
      seen.add(key);
      seen.add(`${path[path.length - 1]}:${path[path.length - 2]}`);
      emit(path, false);
    }
  }
  // What is left is closed loops with no junction on them.
  for (let p = 0; p < img.length; p++) {
    if (!img[p] || isNode[p] || used[p]) continue;
    used[p] = 1;
    const path = [p];
    let prev = -1;
    let cur = p;
    for (;;) {
      const next = neighbours(cur).find((q) => q !== prev && !used[q] && !isNode[q]);
      if (next === undefined) break;
      used[next] = 1;
      path.push(next);
      prev = cur;
      cur = next;
    }
    emit(path, path.length > 6);
  }
  tiles.set(seed, polys);
  return polys;
}

/** `p` moved by whole tiles to the copy nearest `near`. */
function unwrapNear(near: Point, p: Point): Point {
  return {
    x: p.x + TILE_W * Math.round((near.x - p.x) / TILE_W),
    y: p.y + TILE_H * Math.round((near.y - p.y) / TILE_H),
  };
}

interface Edge {
  k: number;
  a: number;
  b: number;
  points: Point[];
  cum: number[];
  len: number;
  x: number;
  y: number;
  patch: number;
  mass: number;
  progress: number;
  from: number;
  version: number;
  temporary: boolean;
  lastCare: number;
  cooldown: number;
  full: string;
}

interface Token {
  target: number;
  node: number;
  from: Point;
  to: Point;
  cx: number;
  cy: number;
  progress: number;
  temporary: boolean;
}

export interface MendModel {
  W: number;
  H: number;
  nodes: (Point & { edges: number[] })[];
  edges: Edge[];
  patches: (Point & { care: number })[];
  reserve: Point[];
  tokens: Token[];
  time: number;
  nextTick: number;
  idle: number;
  anchor: Point | null;
  rng: () => number;
}

export interface MendView {
  paths: SVGElement[];
  tokens: SVGElement[];
}

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function build(W: number, H: number, { seed }: { seed: number }): MendModel {
  const hash = seededHash(seed, DEFAULT_SEED);
  const tile = labyrinth(seed);
  const nodes: MendModel['nodes'] = [];
  const edges: Edge[] = [];
  const key = new Map<string, number>();
  const patches: MendModel['patches'] = [];
  const reserve: Point[] = [];
  const pc = Math.max(2, Math.ceil(W / 230));
  const pr = Math.max(2, Math.ceil(H / 220));
  for (let r = 0; r < pr; r++)
    for (let c = 0; c < pc; c++) patches.push({ x: ((c + 0.5) * W) / pc, y: ((r + 0.5) * H) / pr, care: 0 });
  const nodeAt = (p: Point) => {
    const k = p.x.toFixed(2) + ',' + p.y.toFixed(2);
    let n = key.get(k);
    if (n === undefined) {
      n = nodes.length;
      key.set(k, n);
      nodes.push({ x: p.x, y: p.y, edges: [] });
    }
    return n;
  };
  for (let ty = -1; ty <= Math.ceil(H / TILE_H); ty++)
    for (let tx = -1; tx <= Math.ceil(W / TILE_W); tx++)
      for (const raw of tile) {
        const pts = raw.map((p) => ({ x: p.x + tx * TILE_W, y: p.y + ty * TILE_H }));
        const mid = pts[Math.floor(pts.length / 2)];
        if (mid.x < -18 || mid.y < -18 || mid.x > W + 18 || mid.y > H + 18) continue;
        const k = edges.length;
        const a = nodeAt(pts[0]);
        const b = nodeAt(pts[pts.length - 1]);
        // Holes: a slow interference of two waves, a band across the field, and a few strays.
        const band = 0.37 * H + 48 * Math.sin(0.007 * mid.x);
        const u = (mid.x / W) * 900;
        const v = (mid.y / H) * 750;
        const gap =
          0.5 + 0.2 * Math.sin(u / 92 + Math.sin(v / 180)) + 0.28 * Math.cos(v / 105 + u / 270) > 0.48 ||
          Math.abs(mid.y - band) < Math.min(45, 0.09 * H) ||
          hash(k + 640) < 0.06;
        const mass = gap ? 0 : 1;
        const progress = mass ? (hash(k + 71) < 0.08 ? 0.2 + 0.5 * hash(k) : 1) : 0;
        let len = 0;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
          len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          cum.push(len);
        }
        edges.push({
          k,
          a,
          b,
          points: pts,
          cum,
          len,
          x: mid.x,
          y: mid.y,
          patch: clamp(Math.floor((mid.y / H) * pr), 0, pr - 1) * pc + clamp(Math.floor((mid.x / W) * pc), 0, pc - 1),
          mass,
          progress,
          from: hash(k) > 0.5 ? b : a,
          version: 0,
          temporary: false,
          lastCare: -10,
          cooldown: 0,
          full: spline(pts),
        });
        nodes[a].edges.push(k);
        nodes[b].edges.push(k);
        if (gap) reserve.push({ x: mid.x, y: mid.y });
      }
  return {
    W,
    H,
    nodes,
    edges,
    patches,
    reserve,
    tokens: [],
    time: 0,
    nextTick: 0,
    idle: 0,
    anchor: null,
    rng: lcg(seed),
  };
}

/** A midpoint quadratic spline through a polyline. */
function spline(pts: Point[]): string {
  if (pts.length < 2) return '';
  let s = `M${f1(pts[0].x)} ${f1(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    s += `Q${f1(p.x)} ${f1(p.y)} ${f1((p.x + q.x) / 2)} ${f1((p.y + q.y) / 2)}`;
  }
  const l = pts[pts.length - 1];
  return s + `L${f1(l.x)} ${f1(l.y)}`;
}

/** A segment cut at its progress, measured along it from the end it grows from. */
function partial(e: Edge): string {
  const fwd = e.from === e.a;
  const target = e.progress * e.len;
  const P = fwd ? e.points : [...e.points].reverse();
  const cum = fwd ? e.cum : e.cum.map((c) => e.len - c).reverse();
  const pts = [P[0]];
  for (let i = 1; i < P.length; i++) {
    if (cum[i] <= target) {
      pts.push(P[i]);
      continue;
    }
    const t = (target - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    pts.push({ x: P[i - 1].x + (P[i].x - P[i - 1].x) * t, y: P[i - 1].y + (P[i].y - P[i - 1].y) * t });
    break;
  }
  return spline(pts);
}

function step(m: MendModel, dt: number, pointer: FieldPointer | null): void {
  dt = clamp(dt, 0, 0.07);
  const { edges, nodes, patches, reserve, tokens, rng, W, H } = m;
  m.time += dt;
  const time = m.time;
  for (const p of patches) {
    const t = pointer ? Math.exp(-dist(p, pointer) / 110) : 0;
    p.care += (t - p.care) * (1 - Math.exp(-6 * dt));
  }
  const touch = (e: Edge) => (pointer ? Math.exp(-dist(e, pointer) / 85) : 0);
  const attached = (e: Edge, n: number) =>
    nodes[n].edges.some((o) => o !== e.k && edges[o].mass && edges[o].progress > 0.9);
  for (const e of edges) {
    const t = pointer ? touch(e) : 0;
    if (t > 0.13) e.lastCare = time;
    if (e.temporary && e.mass && time - e.lastCare > 0.55) {
      e.mass = 0;
      e.temporary = false;
      e.cooldown = time + 5;
      reserve.push({ x: e.x, y: e.y });
    }
    if (e.mass ? e.progress < 1 : e.progress > 0)
      e.progress = clamp(e.progress + dt * (e.mass ? 0.85 + 6.5 * t : -1.05), 0, 1);
  }
  if (pointer) {
    if (!m.anchor || dist(pointer, m.anchor) > 12) {
      m.anchor = { x: pointer.x, y: pointer.y };
      m.idle = 0;
    }
    m.idle = edges.some((e) => e.progress > 0.12 && Math.abs(e.x - pointer.x) < 29 && dist(e, pointer) < 29)
      ? 0
      : m.idle + dt;
    if (m.idle > 0.08 && reserve.length) {
      // Resting over a hole: plant a bridge from the nearest spare material.
      const busy = new Set(tokens.map((t) => t.target));
      let best: Edge | null = null;
      let bd = Infinity;
      for (const e of edges)
        if (!e.mass && e.progress < 0.01 && !busy.has(e.k)) {
          const d = dist(e, pointer);
          if (d < bd) {
            bd = d;
            best = e;
          }
        }
      if (best && bd < 70) {
        let ri = 0;
        let rd = Infinity;
        const target = best;
        reserve.forEach((p, j) => {
          const d = dist(p, target);
          if (d < rd) {
            rd = d;
            ri = j;
          }
        });
        reserve.splice(ri, 1);
        Object.assign(best, { mass: 1, progress: 0.04, temporary: true, lastCare: time, from: best.a });
        best.version++;
      }
      m.idle = 0;
    }
  } else {
    m.idle = 0;
    m.anchor = null;
  }
  for (let i = tokens.length - 1; i >= 0; i--) {
    const tk = tokens[i];
    const e = edges[tk.target];
    if (tk.temporary && time - e.lastCare > 0.55) {
      reserve.push(tk.from);
      tokens.splice(i, 1);
      continue;
    }
    tk.progress += dt * (2.8 + 2.2 * touch(e));
    if (tk.progress >= 1) {
      e.mass = 1;
      e.from = tk.node;
      e.version++;
      e.temporary = tk.temporary;
      tokens.splice(i, 1);
    }
  }
  if (time >= m.nextTick) {
    m.nextTick = time + (pointer ? 0.12 : 0.22);
    // Wear: one mature, untouched segment near the drifting centre goes back to the reserve.
    const cx = W * (0.5 + 0.32 * Math.sin(0.055 * time));
    const cy = 0.37 * H + 48 * Math.sin(0.007 * cx);
    const worn = edges.filter(
      (e) => e.mass && !e.temporary && e.progress > 0.99 && Math.hypot(e.x - cx, e.y - cy) < 140 && touch(e) < 0.13,
    );
    if (worn.length) {
      const e = worn[Math.floor(rng() * worn.length)];
      e.mass = 0;
      reserve.push({ x: e.x, y: e.y });
    }
    // Repair: empty segments joined to intact structure get a token from spare material nearby.
    const busy = new Set(tokens.map((t) => t.target));
    const rubbing = !!pointer;
    const cands = edges.filter(
      (e) =>
        !e.mass &&
        e.progress < 0.01 &&
        !busy.has(e.k) &&
        (e.cooldown < time || touch(e) > 0.13) &&
        (!rubbing || touch(e) > 0.13) &&
        (attached(e, e.a) || attached(e, e.b)),
    );
    for (let n = 0; n < (rubbing ? 7 : 2) && cands.length && reserve.length && tokens.length < 28; n++) {
      let pick = Math.floor(rng() * cands.length);
      let best = -Infinity;
      for (let s = 0; s < 35; s++) {
        const j = Math.floor(rng() * cands.length);
        const sc = 1.5 * touch(cands[j]) + rng();
        if (sc > best) {
          best = sc;
          pick = j;
        }
      }
      const [e] = cands.splice(pick, 1);
      const node = attached(e, e.a) ? e.a : e.b;
      const to = nodes[node];
      let src = -1;
      let bestD = Infinity;
      reserve.forEach((p, j) => {
        const d = dist(p, to);
        const off = Math.abs(d - 34);
        if (d < 90 && off < bestD) {
          bestD = off;
          src = j;
        }
      });
      if (src < 0) continue;
      const [from] = reserve.splice(src, 1);
      tokens.push({
        target: e.k,
        node,
        from,
        to,
        cx: (from.x + to.x) / 2 + 9 * Math.sin(e.k),
        cy: (from.y + to.y) / 2 - 9,
        progress: 0,
        temporary: rubbing,
      });
    }
  }
}

function setup(svg: SVGSVGElement, _m: MendModel, kit: FieldKit): MendView {
  const tiers = [kit.paint({ tone: 0.3 }), kit.paint({ tone: 0.47 }), kit.paint({ tone: 1, accent: 1 })];
  const paths = tiers.map((stroke) =>
    kit.el('path', { ...HAIRLINE, 'stroke-width': 0.5, style: `stroke: ${stroke}` }, svg),
  );
  const tokens = Array.from({ length: 28 }, () => kit.el('path', { style: `fill: ${tiers[2]}` }, svg));
  return { paths, tokens };
}

function draw(m: MendModel, v: MendView): void {
  const d = ['', '', ''];
  for (const e of m.edges) {
    if (e.progress < 0.01) continue;
    if (e.progress < 0.98) {
      d[2] += partial(e);
      continue;
    }
    d[e.version > 0 || m.patches[e.patch].care > 0.2 ? 1 : 0] += e.full;
  }
  v.paths.forEach((p, i) => p.setAttribute('d', d[i]));
  v.tokens.forEach((p, i) => {
    const tk = m.tokens[i];
    if (!tk) return p.setAttribute('d', '');
    const t = clamp(tk.progress, 0, 1);
    const u = 1 - t;
    const x = u * u * tk.from.x + 2 * u * t * tk.cx + t * t * tk.to.x;
    const y = u * u * tk.from.y + 2 * u * t * tk.cy + t * t * tk.to.y;
    const l = (2.3 + Math.sin(Math.PI * t)).toFixed(2);
    p.setAttribute('d', `M${f1(x)} ${f1(y - Number(l))}l${l} ${l} -${l} ${l} -${l} -${l}Z`);
  });
}

export const mend: FieldPattern<MendModel, MendView> = {
  label: 'Disturb the pattern and watch it mend',
  defaultSeed: DEFAULT_SEED,
  frameMs: 33,
  warmup: 45,
  build,
  setup,
  step,
  draw,
  click(m, p) {
    let best = m.patches[0];
    let bd = Infinity;
    for (const q of m.patches) {
      const d = dist(q, p);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    best.care = 1;
  },
};
