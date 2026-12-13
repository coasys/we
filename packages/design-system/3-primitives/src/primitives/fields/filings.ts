/**
 * `filings`: short dashes on a jittered hex grid following a smooth flow, like iron filings. The dash
 * nearest the pointer turns to point at it; hold still and the new angle spreads outward hop by hop,
 * darkening and thickening the dashes it passes. With no pointer, a wave starts somewhere now and
 * then on its own.
 */
import {
  clamp,
  f1,
  type FieldKit,
  type FieldPattern,
  type FieldPointer,
  HAIRLINE,
  type Ink,
  lcg,
  type Point,
  seededHash,
} from './shared';

const DEFAULT_SEED = 1173;
/** Grid spacing, in pixels. */
const S = 24;
const BUCKETS = 24;

/** Angles compared mod π: a dash has no direction. */
const axial = (a: number, b: number) => 0.5 * Math.atan2(Math.sin(2 * (a - b)), Math.cos(2 * (a - b)));

interface Cell extends Point {
  k: number;
  r: number;
  c: number;
  base: number;
  theta: number;
  target: number;
  omega: number;
  energy: number;
  charge: number;
  revision: number;
  response: number;
  threshold: number;
  length: number;
  neighbors: number[];
  gains: number[];
  driven: boolean;
  quietFor: number;
  pendingAngle: number;
}

export interface FilingsModel {
  W: number;
  H: number;
  cells: Cell[];
  time: number;
  rev: number;
  nextAmbient: number;
  hovering: boolean;
  selected: Cell | null;
  rng: () => number;
  ambient: boolean;
}

export interface FilingsView {
  paths: SVGElement[];
  selected: SVGElement;
}

/**
 * Bucket n of 24: from the ink at 0.44 toward the accent, 85% of the way at the top. Over paper that
 * is the reference's `mix(mix(paper, ink, .44), accent, .85·n/23)`, written as a tone and an accent
 * share.
 */
export function filingsInk(n: number): Ink {
  const s = (0.85 * n) / (BUCKETS - 1);
  const tone = 1 - 0.56 * (1 - s);
  return { tone, accent: s / tone };
}

function build(W: number, H: number, { reduced, seed }: { reduced: boolean; seed: number }): FilingsModel {
  const hash = seededHash(seed, DEFAULT_SEED);
  const cols = Math.ceil(W / S) + 2;
  const rowH = (S * Math.sqrt(3)) / 2;
  const rows = Math.ceil(H / rowH) + 2;
  const cells: Cell[] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const x = (c - 0.5 + (r % 2) * 0.5) * S + (hash(k) - 0.5) * S * 0.65;
      const y = (r - 0.5) * rowH + (hash(k + 97) - 0.5) * S * 0.65;
      const base = 0.24 * Math.sin(x / 145) + 0.3 * Math.cos(y / 165) + 0.12 * Math.sin((x + y) / 78);
      const response =
        1 + 0.34 * Math.sin(x / (3.7 * S) + Math.sin(y / (5.1 * S))) + 0.3 * Math.cos(y / (3.2 * S) - x / (6.3 * S));
      cells.push({
        k,
        r,
        c,
        x,
        y,
        base,
        theta: base,
        target: base,
        omega: 0,
        energy: 0,
        charge: 0,
        revision: 0,
        response,
        threshold: 0.045 + 0.015 * hash(k + 351),
        length: S * (0.34 + 0.12 * hash(k + 17)),
        neighbors: [],
        gains: [],
        driven: false,
        quietFor: 0,
        pendingAngle: base,
      });
    }
  for (const c of cells) {
    const win: Cell[] = [];
    for (let dr = -2; dr <= 2; dr++)
      for (let dc = -2; dc <= 2; dc++) {
        const rr = c.r + dr;
        const cc = c.c + dc;
        if ((dr || dc) && rr >= 0 && rr < rows && cc >= 0 && cc < cols) win.push(cells[rr * cols + cc]);
      }
    c.neighbors = win
      .sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))
      .slice(0, 7)
      .map((n) => n.k);
  }
  for (const c of cells)
    for (const j of c.neighbors) if (!cells[j].neighbors.includes(c.k)) cells[j].neighbors.push(c.k);
  for (const c of cells) c.gains = c.neighbors.map((j) => 0.7 + 0.6 * hash(131 * Math.min(c.k, j) + Math.max(c.k, j)));
  return {
    W,
    H,
    cells,
    time: 0,
    rev: 0,
    nextAmbient: 1.4,
    hovering: false,
    selected: null,
    rng: lcg(seed),
    ambient: !reduced,
  };
}

function nearest(m: FilingsModel, p: Point): Cell {
  let best = m.cells[0];
  let bd = Infinity;
  for (const c of m.cells) {
    const d = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

function fire(m: FilingsModel, c: Cell, angle: number, r = ++m.rev): void {
  c.energy = 1;
  c.target = c.theta + axial(angle, c.theta);
  c.revision = r;
  c.charge = 0;
}

function step(m: FilingsModel, dt: number, ptr: FieldPointer | null): void {
  if (!(dt = clamp(dt, 0, 0.07))) return;
  const { cells, W, H } = m;
  m.hovering = !!ptr;
  if (ptr) {
    if (!m.selected || Math.hypot(m.selected.x - ptr.x, m.selected.y - ptr.y) > 1.6 * S) m.selected = nearest(m, ptr);
  } else m.selected = null;
  const sel = m.selected;
  const n = Math.max(1, Math.ceil(dt / 0.016));
  const h = dt / n;
  for (let s = 0; s < n; s++) {
    m.time += h;
    for (const c of cells) {
      const driven = c === sel;
      if (driven && ptr) {
        const want = Math.hypot(ptr.x - c.x, ptr.y - c.y) > 2 ? Math.atan2(ptr.y - c.y, ptr.x - c.x) : c.theta;
        if (!c.driven || Math.abs(axial(want, c.pendingAngle)) > 0.01) {
          c.pendingAngle = want;
          c.quietFor = 0;
        } else c.quietFor += h;
        // Held steady long enough: the new angle goes out as a wave.
        if (c.quietFor >= 0.28 && (c.revision === 0 || Math.abs(axial(want, c.target)) > 0.02)) fire(m, c, want);
        const d = axial(want, c.theta) * (1 - Math.exp(-25 * h));
        c.theta += d;
        c.omega = d / h;
        c.energy = 1;
        c.charge = 0;
      } else if (c.driven && Math.abs(axial(c.theta, c.target)) > 0.02) fire(m, c, c.theta);
      c.driven = driven;
    }
    if (m.hovering) m.nextAmbient = m.time + 8;
    if (m.ambient && !m.hovering && m.time >= m.nextAmbient) {
      const c = nearest(m, { x: W * (0.15 + 0.7 * m.rng()), y: H * (0.15 + 0.6 * m.rng()) });
      fire(m, c, c.theta + 0.8);
      m.nextAmbient = m.time + 5 + 3 * m.rng();
    }
    // Each cell charges from its neighbour with the newest revision, and fires that angle at its threshold.
    const fires: { c: Cell; angle: number; rev: number }[] = [];
    for (const c of cells) {
      if (c.driven) continue;
      let src = c;
      let g = 0;
      c.neighbors.forEach((j, i) => {
        const nb = cells[j];
        const gi = c.gains[i];
        if (nb.revision > src.revision || (nb.revision > c.revision && nb.revision === src.revision && gi > g)) {
          src = nb;
          g = gi;
        }
      });
      if (src !== c) {
        c.charge += h * c.response * g * 0.75;
        if (c.charge >= c.threshold) fires.push({ c, angle: src.target, rev: src.revision });
      } else c.charge = 0;
    }
    const selNbrs = sel ? new Set(sel.neighbors) : null;
    for (const c of cells) {
      if (c.driven) continue;
      c.energy *= Math.exp(-3.1 * h);
      const tgt = sel && selNbrs?.has(c.k) ? sel.theta : c.target;
      c.omega += 95 * axial(tgt, c.theta) * h;
      c.omega *= Math.exp(-14 * h);
      c.theta += c.omega * h;
    }
    for (const f of fires) fire(m, f.c, f.angle, f.rev);
  }
}

function setup(svg: SVGSVGElement, _m: FilingsModel, kit: FieldKit): FilingsView {
  const paths = Array.from({ length: BUCKETS }, (_, n) =>
    kit.el(
      'path',
      {
        ...HAIRLINE,
        'stroke-width': (0.5 + 1.1 * (n / (BUCKETS - 1)) ** 2.5).toFixed(3),
        style: `stroke: ${kit.paint(filingsInk(n))}`,
      },
      svg,
    ),
  );
  const selected = kit.el(
    'path',
    {
      ...HAIRLINE,
      'stroke-width': 1.6,
      'pointer-events': 'none',
      style: `stroke: ${kit.paint({ tone: 1, accent: 1 })}`,
    },
    svg,
  );
  return { paths, selected };
}

function draw(m: FilingsModel, v: FilingsView): void {
  const d: string[] = Array.from({ length: BUCKETS }, () => '');
  const seg = (c: Cell, len: number) => {
    const dx = (Math.cos(c.theta) * len) / 2;
    const dy = (Math.sin(c.theta) * len) / 2;
    return `M${f1(c.x - dx)} ${f1(c.y - dy)}L${f1(c.x + dx)} ${f1(c.y + dy)}`;
  };
  for (const c of m.cells) {
    if (c === m.selected) continue;
    const n = Math.min(
      BUCKETS - 1,
      Math.round((BUCKETS - 1) * Math.max(c.energy, Math.min(1, 0.15 * Math.abs(c.omega)))),
    );
    d[n] += seg(c, c.length);
  }
  v.paths.forEach((p, i) => p.setAttribute('d', d[i]));
  v.selected.setAttribute('d', m.selected ? seg(m.selected, 2 * m.selected.length) : '');
}

export const filings: FieldPattern<FilingsModel, FilingsView> = {
  label: 'Send a local signal',
  defaultSeed: DEFAULT_SEED,
  frameMs: 33,
  warmup: 0,
  build,
  setup,
  step,
  draw,
  click(m, p, reduced) {
    const c = nearest(m, p);
    fire(m, c, c.base + 1.05);
    if (reduced) for (let i = 0; i < 80; i++) step(m, 0.01, null);
  },
};
