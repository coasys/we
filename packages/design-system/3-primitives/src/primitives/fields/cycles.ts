/**
 * `cycles`: nine dandelion-like plants on a nineteen-second life. Each head rises on its stem,
 * breathes, lets its seeds go — they float in arcs to the next plant and fade — and sinks. The
 * pointer's x is wind. A click drops three seeds that sprout small branching shoots.
 */
import {
  clamp,
  clamp01,
  f1,
  type FieldKit,
  type FieldPattern,
  type FieldPointer,
  HAIRLINE,
  type Point,
  seededHash,
  smoothstep,
} from './shared';

const DEFAULT_SEED = 1;
const PERIOD = 19;

interface Segment {
  x: number;
  y: number;
  ex: number;
  ey: number;
  start: number;
  length: number;
}

/** The shoot a dropped seed grows: `F → F[+F]F[−F]F`, twice, normalised to a height of 1. */
function lsystem(): { segments: Segment[]; extent: number } {
  let str = 'F';
  for (let i = 0; i < 2; i++) str = [...str].map((c) => (c === 'F' ? 'F[+F]F[-F]F' : c)).join('');
  let x = 0;
  let y = 0;
  let a = -Math.PI / 2;
  let scale = 1;
  let dist = 0;
  const stack: { x: number; y: number; a: number; scale: number; dist: number }[] = [];
  const segs: Segment[] = [];
  for (const c of str) {
    if (c === 'F') {
      const ex = x + Math.cos(a) * scale;
      const ey = y + Math.sin(a) * scale;
      segs.push({ x, y, ex, ey, start: dist, length: scale });
      x = ex;
      y = ey;
      dist += scale;
    } else if (c === '[') {
      stack.push({ x, y, a, scale, dist });
      scale *= 0.66;
    } else if (c === ']') ({ x, y, a, scale, dist } = stack.pop()!);
    else if (c === '+') a += 0.58;
    else if (c === '-') a -= 0.66;
  }
  const h = -Math.min(...segs.map((s) => s.ey));
  const extent = Math.max(...segs.map((s) => s.start + s.length));
  return {
    segments: segs.map((s) => ({
      x: s.x / h,
      y: s.y / h,
      ex: s.ex / h,
      ey: s.ey / h,
      start: s.start / h,
      length: s.length / h,
    })),
    extent: extent / h,
  };
}
const TREE = lsystem();

interface Plant extends Point {
  k: number;
  r: number;
  stem: number;
  age: number;
}

interface Shoot extends Point {
  id: number;
  fromX: number;
  fromY: number;
  born: number;
  height: number;
}

export interface CyclesModel {
  W: number;
  H: number;
  hash: (n: number) => number;
  plants: Plant[];
  shoots: Shoot[];
  time: number;
  wind: number;
  nextId: number;
}

export interface CyclesView {
  paths: SVGElement[];
}

function build(W: number, H: number, { seed }: { seed: number }): CyclesModel {
  const hash = seededHash(seed, DEFAULT_SEED);
  const plants = Array.from({ length: 9 }, (_, k) => ({
    k,
    x: (((k % 3) + 0.12 + 0.65 * hash(k + 4)) / 3) * W,
    y: ((Math.floor(k / 3) + 0.12 + 0.52 * hash(k + 28)) / 3) * H,
    r: 44 + 29 * hash(k + 7),
    stem: 100 + 65 * hash(k + 16),
    age: 4 + 9 * hash(k + 31),
  }));
  return { W, H, hash, plants, shoots: [], time: 0, wind: 0, nextId: 0 };
}

function step(m: CyclesModel, dt: number, ptr: FieldPointer | null): void {
  m.time += dt = clamp(dt, 0, 0.07);
  m.wind += ((ptr ? (ptr.x / m.W) * 2 - 1 : 0) - m.wind) * (1 - Math.exp(-3 * dt));
  for (const p of m.plants) {
    p.age += dt;
    if (p.age >= PERIOD) p.age -= PERIOD;
  }
  for (let i = m.shoots.length - 1; i >= 0; i--) if (m.time - m.shoots[i].born > PERIOD) m.shoots.splice(i, 1);
}

function drop(m: CyclesModel, p: Point): void {
  for (let i = 0; i < 3; i++) {
    const id = m.nextId++;
    m.shoots.push({
      id,
      x: clamp(p.x + (i - 1) * 22, 12, m.W - 12),
      y: clamp(p.y + 70 + 45 * m.hash(id + 8), 30, m.H - 12),
      fromX: p.x,
      fromY: p.y,
      born: m.time,
      height: 70 + 35 * m.hash(id),
    });
  }
  if (m.shoots.length > 15) m.shoots.splice(0, m.shoots.length - 15);
}

type SeedState = 'attached' | 'airborne' | 'landed';

function sample(m: CyclesModel, p: Plant) {
  const { hash } = m;
  const grow = smoothstep(p.age / 3);
  const up = grow * (1 - smoothstep((p.age - 15) / 4));
  const breath = 1 + 0.055 * Math.sin(((p.age - 4) * 2 * Math.PI) / 5);
  const cx = p.x + Math.sin(0.55 * m.time + p.k) * p.r * 0.035 + m.wind * p.r * 0.12;
  const cy = p.y + p.stem * (1 - up);
  const R = p.r * grow * breath;
  const next = m.plants[(p.k + 1) % m.plants.length];
  const seeds: { x: number; y: number; angle: number; state: SeedState; size: number; opacity: number }[] = [];
  for (let i = 0; i < 30; i++) {
    const a = 2.399963 * i + 0.8 * p.k;
    const rr = R * Math.sqrt((i + 0.5) / 30);
    const sx = cx + Math.cos(a) * rr;
    const sy = cy + Math.sin(a) * rr * 0.92;
    const release = 9 + (i / 30) * 1.7 + 0.6 * hash(71 * p.k + i);
    const flight = 4.4 + 1.3 * hash(i + 13);
    const f = clamp01((p.age - release) / flight);
    let x = sx;
    let y = sy;
    let state: SeedState = 'attached';
    let angle = a;
    if (p.age >= release) {
      // An arc to the next plant's root line, bent by the wind, fluttering on the way.
      state = f < 1 ? 'airborne' : 'landed';
      const tx = next.x + (hash(i + 53 * p.k) - 0.5) * next.r * 1.3;
      const ty = next.y + next.stem;
      const qx = (sx + tx) / 2 + 60 * Math.sin(p.k + 0.43 * i) + 100 * m.wind;
      const qy = Math.min(sy, ty) - 2.5 * p.r - 40;
      x =
        (1 - f) ** 2 * sx + 2 * (1 - f) * f * qx + f * f * tx + 8 * Math.sin(1.1 * m.time + i) * Math.sin(Math.PI * f);
      y = (1 - f) ** 2 * sy + 2 * (1 - f) * f * qy + f * f * ty;
      angle = a + 1.7 * f;
    }
    seeds.push({
      x,
      y,
      angle,
      state,
      size: 6.5 * grow,
      opacity: state === 'landed' ? 1 - smoothstep((p.age - release - flight) / 1.3) : 1,
    });
  }
  return { cx, cy, rootX: p.x - 0.4 * p.r, rootY: p.y + p.stem, seeds, r: p.r, stem: p.stem };
}

function sampleShoot(m: CyclesModel, s: Shoot) {
  const age = m.time - s.born;
  const fall = clamp01(age / 0.55);
  const grow = smoothstep((age - 0.55) / 2.2);
  const fade = 1 - smoothstep((age - 16) / 3);
  const reach = grow * TREE.extent;
  const branches = TREE.segments
    .filter((g) => reach > g.start)
    .map((g) => {
      const t = Math.min(1, (reach - g.start) / g.length);
      return {
        x: s.x + g.x * s.height,
        y: s.y + g.y * s.height,
        ex: s.x + (g.x + (g.ex - g.x) * t) * s.height,
        ey: s.y + (g.y + (g.ey - g.y) * t) * s.height,
      };
    });
  return { x: s.fromX + (s.x - s.fromX) * fall, y: s.fromY + (s.y - s.fromY) * fall * fall, fall, fade, branches };
}

function setup(svg: SVGSVGElement, _m: CyclesModel, kit: FieldKit): CyclesView {
  // Tethers and landed seeds, stems and shoots, attached seeds, seeds in the air.
  return {
    paths: [0.25, 0.78, 0.59, 0.85].map((tone) =>
      kit.el('path', { ...HAIRLINE, 'stroke-width': 0.5, style: `stroke: ${kit.paint({ tone })}` }, svg),
    ),
  };
}

function draw(m: CyclesModel, v: CyclesView): void {
  const d = ['', '', '', ''];
  const line = (b: number, x0: number, y0: number, x1: number, y1: number) => {
    d[b] += `M${f1(x0)} ${f1(y0)}L${f1(x1)} ${f1(y1)}`;
  };
  const glyph = (b: number, x: number, y: number, s: number, a: number) => {
    const c = Math.cos(a);
    const si = Math.sin(a);
    const px = -si;
    const py = c;
    line(b, x - c * s, y - si * s, x, y);
    for (let i = -2; i <= 2; i++) {
      const l = i / 2;
      line(b, x, y, x + c * s * 0.7 + px * l * s, y + si * s * 0.7 + py * l * s);
    }
  };
  for (const p of m.plants) {
    const s = sample(m, p);
    d[1] += `M${f1(s.rootX)} ${f1(s.rootY)}Q${f1(s.cx - 0.24 * s.r)} ${f1(s.cy + 0.48 * s.stem)} ${f1(s.cx)} ${f1(s.cy)}`;
    for (const seed of s.seeds) {
      if (seed.opacity < 0.05 || seed.size < 0.3) continue;
      const b = seed.state === 'attached' ? 2 : seed.state === 'landed' ? 0 : 3;
      if (seed.state === 'attached') line(0, s.cx, s.cy, seed.x, seed.y);
      glyph(b, seed.x, seed.y, seed.size, seed.angle);
    }
  }
  for (const sh of m.shoots) {
    const s = sampleShoot(m, sh);
    if (s.fade < 0.05) continue;
    if (s.fall < 1) glyph(3, s.x, s.y, 4, -Math.PI / 2);
    else for (const br of s.branches) line(s.fade < 0.5 ? 0 : 1, br.x, br.y, br.ex, br.ey);
  }
  v.paths.forEach((p, i) => p.setAttribute('d', d[i]));
}

export const cycles: FieldPattern<CyclesModel, CyclesView> = {
  label: 'Release the seeds',
  defaultSeed: DEFAULT_SEED,
  frameMs: 33,
  warmup: 0,
  scrollTracksPointer: false,
  build,
  setup,
  step,
  draw,
  click(m, p, reduced) {
    drop(m, p);
    if (reduced) for (let i = 0; i < 70; i++) step(m, 0.05, null);
  },
};
