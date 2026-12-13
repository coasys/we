/**
 * `network`: clusters of paper-filled nodes on golden-angle spirals, joined by curved hairlines.
 * Activity lights nodes and spreads to their neighbours; links between active nodes tighten and
 * darken to the accent; new nodes bud toward the pointer, or toward a slow wanderer when there is
 * none. Small dots flow along some of the links. Model units are `min(W, H)`.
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

interface NetNode {
  k: number;
  cluster: number;
  hx: number;
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  warm: number;
  birth: number;
  grown?: boolean;
  mature?: number;
}

interface NetEdge {
  i: number;
  j: number;
  c: number;
  rest: number;
  grown?: boolean;
  age?: number;
}

interface Target extends Point {
  strength: number;
}

export interface NetworkModel {
  W: number;
  H: number;
  unit: number;
  nodes: NetNode[];
  edges: NetEdge[];
  nbrs: number[][];
  time: number;
  nextPulse: [number, number];
  rng: () => number;
  hash: (n: number) => number;
  nextGrow: number;
  wander: Target | null;
  nextWander: number;
  cap: number;
}

interface NodeEls {
  g: SVGElement;
  halo: SVGElement;
  body: SVGElement;
  core: SVGElement;
}

export interface NetworkView {
  kit: FieldKit;
  /** Strokes: faint, pale, and the ink-to-accent gradient for active links (twice, for the two busy tiers). */
  paths: SVGElement[];
  dots: (SVGElement | null)[];
  nodesG: SVGElement;
  nodeEls: NodeEls[];
  inks: { ink: string; accent: string; pale: string; faint: string; grad: string; paper: string };
}

const DEFAULT_SEED = 7919;

function build(W: number, H: number, { seed }: { seed: number }): NetworkModel {
  const hash = seededHash(seed, DEFAULT_SEED);
  const unit = Math.min(W, H);
  const cols = Math.max(2, Math.ceil(W / 330));
  const rows = Math.max(2, Math.ceil(H / 300));
  const nodes: NetNode[] = [];
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const cluster = row * cols + col;
      const cx = ((col + 0.42 + (hash(cluster) - 0.5) * 0.2) * W) / cols;
      const cy = ((row + 0.46 + (hash(cluster + 87) - 0.5) * 0.18) * H) / rows;
      for (let i = 0; i < 13; i++) {
        const ang = 2.399963 * i + 6.28 * hash(cluster);
        const rad = i === 0 ? 0 : Math.sqrt(i / 12) * (66 + 18 * hash(cluster + 31));
        const hx = (cx + Math.cos(ang) * rad) / unit;
        const hy = (cy + Math.sin(ang) * rad) / unit;
        nodes.push({ k: nodes.length, cluster, hx, hy, x: hx, y: hy, vx: 0, vy: 0, a: 0.065, warm: 0, birth: 0.9 });
      }
    }
  const edges: NetEdge[] = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const p = nodes[i];
      const q = nodes[j];
      if (p.cluster !== q.cluster) continue;
      const d = Math.hypot(p.hx - q.hx, p.hy - q.hy);
      if (d * unit <= 76) edges.push({ i, j, c: 0, rest: 0.83 * d });
    }
  // Activity spreads along a separate graph: each node's three nearest in its cluster, both ways.
  const nbrs: number[][] = nodes.map(() => []);
  nodes.forEach((n, i) => {
    nodes
      .filter((m, j) => j !== i && m.cluster === n.cluster)
      .map((m) => ({ j: m.k, d: Math.hypot(m.hx - n.hx, m.hy - n.hy) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .forEach(({ j }) => {
        if (!nbrs[i].includes(j)) nbrs[i].push(j);
        if (!nbrs[j].includes(i)) nbrs[j].push(i);
      });
  });
  return {
    W,
    H,
    unit,
    nodes,
    edges,
    nbrs,
    time: 0,
    nextPulse: [0.18, 1.41],
    rng: lcg(seed),
    hash,
    nextGrow: 0,
    wander: null,
    nextWander: 0,
    cap: nodes.length + Math.min(100, 3 * nodes.length),
  };
}

function link(m: NetworkModel, p: number, q: number): void {
  if (p === q || m.edges.some((e) => (e.i === p && e.j === q) || (e.i === q && e.j === p))) return;
  const a = m.nodes[p];
  const b = m.nodes[q];
  m.edges.push({
    i: Math.min(p, q),
    j: Math.max(p, q),
    c: 0.15,
    rest: 0.94 * Math.hypot(a.hx - b.hx, a.hy - b.hy),
    age: 0,
    grown: true,
  });
  m.nbrs[p].push(q);
  m.nbrs[q].push(p);
}

function inject(m: NetworkModel, pt: Point, s = 1): void {
  for (const n of m.nodes) {
    const d = Math.hypot(n.x - pt.x, n.y - pt.y);
    if (d < 0.11) n.a = Math.max(n.a, s * Math.exp((-d * d) / 0.00814088));
  }
}

/** One of the three nodes nearest the target buds toward it, or links to a node already there. */
function growToward(m: NetworkModel, target: Point): void {
  const { nodes, rng, W, H, unit } = m;
  if (nodes.length >= m.cap) return;
  const cands = nodes
    .map((n, i) => ({ n, i, d: Math.hypot(n.x - target.x, n.y - target.y) }))
    .filter((c) => c.n.birth > 0.35 && (!c.n.grown || (c.n.mature ?? 0) > 0.8))
    .sort((a, b) => a.d - b.d);
  if (!cands.length) return;
  const { n: parent, i: pi } = cands[Math.floor(rng() * Math.min(3, cands.length))];
  const dx = target.x - parent.x;
  const dy = target.y - parent.y;
  let dir = Math.atan2(dy, dx) + (rng() - 0.5) * 1.2;
  if (Math.hypot(dx, dy) < 0.04) dir = rng() * 2 * Math.PI;
  const len = 0.035 + 0.04 * rng();
  const hx = clamp(parent.x + Math.cos(dir) * len, -0.12, W / unit + 0.12);
  const hy = clamp(parent.y + Math.sin(dir) * len, -0.12, H / unit + 0.12);
  let near: { j: number; d: number } | null = null;
  nodes.forEach((n, j) => {
    if (j === pi) return;
    const d = Math.hypot(n.hx - hx, n.hy - hy);
    if (!near || d < near.d) near = { j, d };
  });
  const found = near as { j: number; d: number } | null;
  if (found && found.d < 0.025) return link(m, pi, found.j);
  const k = nodes.length;
  nodes.push({
    k,
    hx,
    hy,
    x: parent.x,
    y: parent.y,
    vx: 0,
    vy: 0,
    a: 0.9,
    warm: 0,
    birth: 0,
    cluster: parent.cluster,
    grown: true,
    mature: 0,
  });
  m.nbrs.push([]);
  link(m, pi, k);
  if (found && found.d < 0.07) link(m, k, found.j);
}

function step(m: NetworkModel, dt: number, ptr: FieldPointer | null): void {
  const pointer = ptr ? { x: ptr.x / m.unit, y: ptr.y / m.unit, strength: 1 } : null;
  const { nodes, edges, nbrs, rng, W, H, unit } = m;
  const sub = Math.max(1, Math.min(4, Math.round(60 * clamp(dt, 0, 1 / 15))));
  for (let s = 0; s < sub; s++) {
    m.time += 1 / 60;
    for (const n of nodes)
      if (n.grown) {
        n.mature = Math.min(1, (n.mature ?? 0) + 1 / 18);
        n.birth = n.mature;
      }
    if (!pointer && m.time > m.nextWander) {
      const ok = nodes.filter((n) => n.birth > 0.4);
      const p = ok[Math.floor(rng() * ok.length)];
      const q = ok[Math.floor(rng() * ok.length)];
      m.wander =
        p && q
          ? { x: (p.hx + q.hx) / 2 + (rng() - 0.5) * 0.16, y: (p.hy + q.hy) / 2 + (rng() - 0.5) * 0.16, strength: 0.85 }
          : null;
      m.nextWander = m.time + 2 + 2 * rng();
    }
    const src = pointer ?? m.wander;
    if (src) {
      inject(m, src, src.strength);
      if (m.time >= m.nextGrow) {
        growToward(m, src);
        m.nextGrow = m.time + (pointer ? 0.08 + 0.07 * rng() : 0.32 + 0.3 * rng());
      }
    }
    for (let e = 0; e < 2; e++)
      if (m.time >= m.nextPulse[e]) {
        const ok = nodes.filter((n) => n.birth > 0.3);
        if (ok.length) ok[Math.floor(rng() * ok.length)].a = 0.9;
        m.nextPulse[e] = m.time + 0.8 + 1.8 * rng();
      }
    const next = nodes.map((n) => 0.065 + (n.a - 0.065) * 0.966);
    nodes.forEach((n, i) => {
      if (n.a > 0.38) for (const j of nbrs[i]) next[j] = Math.max(next[j], 0.72 * n.a);
    });
    nodes.forEach((n, i) => {
      n.a = clamp(next[i], 0.065, 1);
      n.warm = 0;
      n.vx += 0.0028 * (n.hx - n.x);
      n.vy += 0.0028 * (n.hy - n.y);
    });
    for (const e of edges) {
      const p = nodes[e.i];
      const q = nodes[e.j];
      const co = (p.a - 0.065) * (q.a - 0.065);
      if (e.grown) e.age = Math.min(1, (e.age ?? 0) + 1 / 40);
      e.c = clamp(0.986 * e.c + 0.032 * co, 0, 1);
      p.warm += e.c;
      q.warm += e.c;
      if (e.c < 0.07) continue;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const d = Math.hypot(dx, dy) || 1e-5;
      const f = 0.075 * e.c * (d - e.rest);
      p.vx += (f * dx) / d;
      p.vy += (f * dy) / d;
      q.vx -= (f * dx) / d;
      q.vy -= (f * dy) / d;
    }
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const p = nodes[i];
        const q = nodes[j];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (Math.abs(dx) > 0.023 || Math.abs(dy) > 0.023) continue;
        const d = Math.hypot(dx, dy);
        if (d > 0 && d < 0.023) {
          const f = 0.0035 * (1 - d / 0.023);
          p.vx -= (f * dx) / d;
          p.vy -= (f * dy) / d;
          q.vx += (f * dx) / d;
          q.vy += (f * dy) / d;
        }
      }
    for (const n of nodes) {
      n.vx *= 0.83;
      n.vy *= 0.83;
      n.x = clamp(clamp(n.x + n.vx, n.hx - 0.18, n.hx + 0.18), -0.15, W / unit + 0.15);
      n.y = clamp(clamp(n.y + n.vy, n.hy - 0.18, n.hy + 0.18), -0.15, H / unit + 0.15);
    }
  }
}

function setup(svg: SVGSVGElement, m: NetworkModel, kit: FieldKit): NetworkView {
  const id = kit.id('we-field-coupling');
  const defs = kit.el('defs', {}, svg);
  const g = kit.el('linearGradient', { id, x1: '0%', y1: '0%', x2: '100%', y2: '100%' }, defs);
  const ink = kit.paint({ tone: 1 });
  const accent = kit.paint({ tone: 1, accent: 1 });
  kit.el('stop', { offset: '0', style: `stop-color: ${ink}` }, g);
  kit.el('stop', { offset: '1', style: `stop-color: ${accent}` }, g);
  const grad = `url(#${id})`;
  const faint = kit.paint({ tone: 0.26 });
  const pale = kit.paint({ tone: 0.5 });
  const paths = [faint, pale, grad, grad].map((stroke) =>
    kit.el('path', { ...HAIRLINE, 'stroke-width': 0.5, style: `stroke: ${stroke}` }, svg),
  );
  const dotsG = kit.el('g', {}, svg);
  const nodesG = kit.el('g', {}, svg);
  const dots = m.edges.map((_, i) => (i % 4 === 0 ? kit.el('circle', { r: 1.2 }, dotsG) : null));
  return { kit, paths, dots, nodesG, nodeEls: [], inks: { ink, accent, pale, faint, grad, paper: kit.paper } };
}

function draw(m: NetworkModel, v: NetworkView): void {
  const U = m.unit;
  const { nodes, edges } = m;
  const { inks, kit } = v;
  const vis = (n: NetNode) => (n.grown ? (n.mature ?? 0) : Math.max(n.birth, Math.max(0, (n.a - 0.065) * 0.95)));
  const d = ['', '', '', ''];
  edges.forEach((e, idx) => {
    const p = nodes[e.i];
    const q = nodes[e.j];
    const vp = vis(p);
    const vq = vis(q);
    const dot = v.dots[idx];
    if (Math.min(vp, vq) < 0.02) {
      if (dot) dot.setAttribute('r', '0');
      return;
    }
    const ext = e.grown ? (e.age ?? 0) : Math.min(1, 1.8 * Math.min(vp, vq));
    const x0 = p.x * U;
    const y0 = p.y * U;
    const x1 = (p.x + (q.x - p.x) * ext) * U;
    const y1 = (p.y + (q.y - p.y) * ext) * U;
    // Links sway: the control point leans off the chord, slowly.
    const bend = 0.16 * Math.sin(p.k + q.k + 0.25 * m.time);
    const cx = (x0 + x1) / 2 - (y1 - y0) * bend;
    const cy = (y0 + y1) / 2 + (x1 - x0) * bend;
    const amax = Math.max(p.a, q.a);
    const tier = e.c > 0.3 || amax > 0.78 ? 3 : e.c > 0.1 || amax > 0.4 ? 2 : (p.k + q.k) % 4 === 0 ? 1 : 0;
    d[tier] += `M${f1(x0)} ${f1(y0)}Q${f1(cx)} ${f1(cy)} ${f1(x1)} ${f1(y1)}`;
    if (dot) {
      const t = (0.15 * m.time + m.hash(p.k + q.k)) % 1;
      const u = 1 - t;
      dot.setAttribute('cx', f1(u * u * x0 + 2 * u * t * cx + t * t * x1));
      dot.setAttribute('cy', f1(u * u * y0 + 2 * u * t * cy + t * t * y1));
      dot.setAttribute('r', (0.5 + 0.8 * amax).toFixed(2));
      dot.setAttribute('style', `fill: ${amax > 0.4 ? inks.accent : inks.pale}`);
    }
  });
  v.paths.forEach((p, i) => p.setAttribute('d', d[i]));
  while (v.nodeEls.length < nodes.length) {
    const g = kit.el('g', {}, v.nodesG);
    const halo = kit.el(
      'circle',
      { fill: 'none', 'stroke-width': 0.4, 'stroke-dasharray': '1 4', 'vector-effect': 'non-scaling-stroke' },
      g,
    );
    const body = kit.el('circle', { 'stroke-width': 0.5, 'vector-effect': 'non-scaling-stroke' }, g);
    const core = kit.el('circle', {}, g);
    v.nodeEls.push({ g, halo, body, core });
  }
  nodes.forEach((n, i) => {
    const e = v.nodeEls[i];
    const vv = vis(n);
    const warm = Math.min(1, n.warm);
    const R = (2.2 + 3.2 * m.hash(n.k) + 2 * n.a + warm) * vv;
    e.g.setAttribute('transform', `translate(${f1(n.x * U)} ${f1(n.y * U)})`);
    e.body.setAttribute('r', R.toFixed(2));
    e.body.setAttribute('style', `fill: ${inks.paper}; stroke: ${n.a > 0.4 ? inks.grad : inks.ink}`);
    e.core.setAttribute('r', ((0.65 + 0.9 * n.a) * vv).toFixed(2));
    e.core.setAttribute('style', `fill: ${n.a > 0.35 ? inks.accent : inks.ink}`);
    e.halo.setAttribute('r', i % 3 === 0 ? ((R + 3.5) * vv).toFixed(2) : '0');
    e.halo.setAttribute('style', `stroke: ${n.a > 0.4 ? inks.ink : inks.faint}`);
  });
}

export const network: FieldPattern<NetworkModel, NetworkView> = {
  label: 'Send a signal through the network',
  defaultSeed: DEFAULT_SEED,
  frameMs: 30,
  warmup: 180,
  warmupReduced: true,
  build,
  setup,
  step,
  draw,
  hover(m, p) {
    inject(m, { x: p.x / m.unit, y: p.y / m.unit }, 1);
  },
  click(m, p, reduced) {
    inject(m, { x: p.x / m.unit, y: p.y / m.unit }, 1);
    if (reduced) for (let i = 0; i < 12; i++) step(m, 1 / 60, null);
  },
};
