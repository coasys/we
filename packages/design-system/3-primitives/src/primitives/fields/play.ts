/**
 * `play`: outlined soft bodies that drift, swirl round the pointer, bump, merge on gentle contact and
 * split on hard contact. When the field is interactive a body can be grabbed and thrown; a click on
 * empty space spawns one, and a click on a body kicks everything near it and splits a merged one.
 */
import {
  clamp,
  f1,
  type FieldKit,
  type FieldPattern,
  type FieldPointer,
  HAIRLINE,
  type Point,
  seededHash,
} from './shared';

const DEFAULT_SEED = 1;
const R0 = 19;
const RMIN = 12;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

interface Body {
  id: number;
  type: number;
  x: number;
  y: number;
  hx: number;
  hy: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  r: number;
  area: number;
  mass: number;
  energy: number;
  squash: number;
  parts: number;
  seed: number;
  cooldown: number;
}

interface Drag {
  start: Point;
  last: Point & { t: number };
  lastMove: number;
  moved: boolean;
  vel: Point;
}

export interface PlayModel {
  W: number;
  H: number;
  hash: (n: number) => number;
  bodies: Body[];
  lastBounce: Map<string, number>;
  nextId: number;
  time: number;
  prevPtr: Point | null;
  ptrVel: Point;
  merges: number;
  splits: number;
  spawns: number;
  maxBodies: number;
  held: Body | null;
  grabOff: Point;
  drag: Drag | null;
  suppressClickUntil: number;
}

interface BodyEls {
  outline: SVGElement;
  fold: SVGElement;
}

export interface PlayView {
  kit: FieldKit;
  g: SVGElement;
  els: BodyEls[];
  rest: string;
  lively: string;
  fold: string;
}

const now = () => globalThis.performance?.now() ?? Date.now();

function make(m: PlayModel, x: number, y: number, r: number, seed: number): Body {
  const { hash } = m;
  return {
    id: m.nextId++,
    type: ((seed % 3) + 3) % 3,
    x,
    y,
    hx: x,
    hy: y,
    vx: (hash(seed + 4) - 0.5) * 6,
    vy: (hash(seed + 8) - 0.5) * 6,
    angle: hash(seed) * 2 * Math.PI,
    spin: (hash(seed + 30) - 0.5) * 0.4,
    r,
    area: Math.PI * r * r,
    mass: (r * r) / (R0 * R0),
    energy: 0,
    squash: 0,
    parts: 1,
    seed,
    cooldown: 0,
  };
}

function build(W: number, H: number, { seed }: { seed: number }): PlayModel {
  const hash = seededHash(seed, DEFAULT_SEED);
  const m: PlayModel = {
    W,
    H,
    hash,
    bodies: [],
    lastBounce: new Map(),
    nextId: 0,
    time: 0,
    prevPtr: null,
    ptrVel: { x: 0, y: 0 },
    merges: 0,
    splits: 0,
    spawns: 0,
    maxBodies: 0,
    held: null,
    grabOff: { x: 0, y: 0 },
    drag: null,
    suppressClickUntil: 0,
  };
  const cols = Math.max(2, Math.ceil(W / 320));
  const rows = Math.max(2, Math.ceil(H / 300));
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const c = row * cols + col;
      const cx = ((col + 0.3 + 0.4 * hash(c)) * W) / cols;
      const cy = ((row + 0.3 + 0.4 * hash(c + 71)) * H) / rows;
      const ring = 50 + 27 * hash(c + 51);
      for (let i = 0; i < 3; i++) {
        const k = m.bodies.length;
        const a = (i * 2 * Math.PI) / 3 + hash(c) * 2 * Math.PI;
        m.bodies.push(make(m, cx + Math.cos(a) * ring, cy + Math.sin(a) * ring, R0 + (k % 4) * 2, k));
      }
    }
  m.maxBodies = 2 * m.bodies.length;
  return m;
}

const canSplit = (b: Body) => b.area > Math.PI * RMIN * RMIN * 2.15;
const remove = (m: PlayModel, b: Body) => {
  const i = m.bodies.indexOf(b);
  if (i >= 0) m.bodies.splice(i, 1);
};

function split(m: PlayModel, b: Body, nx: number, ny: number): void {
  if (b === m.held || !m.bodies.includes(b) || m.bodies.length >= m.maxBodies || !canSplit(b)) return;
  const f = 0.43 + 0.14 * m.hash(b.seed + m.splits);
  const off = 1.65 * b.r;
  const A = make(
    m,
    b.x + nx * off * (1 - f),
    b.y + ny * off * (1 - f),
    Math.sqrt((b.area * f) / Math.PI),
    b.seed + 17 + 3 * m.splits,
  );
  const B = make(
    m,
    b.x - nx * off * f,
    b.y - ny * off * f,
    Math.sqrt((b.area * (1 - f)) / Math.PI),
    b.seed + 43 + 5 * m.splits,
  );
  for (const [c, share, sgn, other] of [
    [A, f, 1, 1 - f],
    [B, 1 - f, -1, f],
  ] as const)
    Object.assign(c, {
      area: b.area * share,
      mass: b.mass * share,
      vx: b.vx + 85 * nx * sgn * other,
      vy: b.vy + 85 * ny * sgn * other,
      angle: b.angle + 0.65 * sgn,
      spin: b.spin + 0.9 * sgn,
      parts: Math.max(1, Math.round(b.parts * share)),
      energy: 1,
      squash: 0.15,
      cooldown: m.time + 1.5,
      hx: c.x,
      hy: c.y,
    });
  remove(m, b);
  m.bodies.push(A, B);
  m.splits++;
}

function merge(m: PlayModel, a: Body, b: Body): void {
  if (!m.bodies.includes(a) || !m.bodies.includes(b)) return;
  const mass = a.mass + b.mass;
  const area = a.area + b.area;
  const c = make(
    m,
    (a.x * a.mass + b.x * b.mass) / mass,
    (a.y * a.mass + b.y * b.mass) / mass,
    Math.sqrt(area / Math.PI),
    Math.round(0.7 * a.seed + 1.3 * b.seed + 7 * m.merges + 31),
  );
  Object.assign(c, {
    area,
    mass,
    vx: (a.vx * a.mass + b.vx * b.mass) / mass,
    vy: (a.vy * a.mass + b.vy * b.mass) / mass,
    angle: Math.atan2(b.y - a.y, b.x - a.x),
    spin: (a.spin + b.spin) * 0.5 + 0.35,
    parts: a.parts + b.parts,
    energy: 1,
    squash: 0.28,
    cooldown: m.time + 1.1,
    hx: (a.hx + b.hx) / 2,
    hy: (a.hy + b.hy) / 2,
  });
  if (m.held === a || m.held === b) m.held = c;
  remove(m, a);
  remove(m, b);
  m.bodies.push(c);
  m.merges++;
}

function spawn(m: PlayModel, p: Point): void {
  if (m.bodies.length >= m.maxBodies) return;
  const { hash } = m;
  const seed = 7 * m.nextId + 13 * m.spawns + 59;
  const r = R0 * (0.72 + 0.52 * hash(seed));
  const b = make(m, clamp(p.x, 1.4 * r, m.W - 1.4 * r), clamp(p.y, 1.4 * r, m.H - 1.4 * r), r, seed);
  Object.assign(b, {
    vx: (hash(seed + 1) - 0.5) * 45,
    vy: (hash(seed + 2) - 0.5) * 45,
    spin: (hash(seed + 3) - 0.5) * 3,
    energy: 1,
    cooldown: m.time + 0.65,
  });
  m.bodies.push(b);
  m.spawns++;
}

function step(m: PlayModel, dt: number, ptr: FieldPointer | null): void {
  if (!(dt = clamp(dt, 0, 0.07))) return;
  const { W, H } = m;
  m.ptrVel =
    ptr && m.prevPtr
      ? { x: clamp((ptr.x - m.prevPtr.x) / dt, -900, 900), y: clamp((ptr.y - m.prevPtr.y) / dt, -900, 900) }
      : { x: 0, y: 0 };
  m.prevPtr = ptr ? { x: ptr.x, y: ptr.y } : null;
  const n = Math.max(1, Math.ceil(120 * dt));
  const h = dt / n;
  const pv = m.ptrVel;
  for (let s = 0; s < n; s++) {
    m.time += h;
    const bodies = m.bodies;
    const F = bodies.map((b) => ({ x: (b.hx - b.x) * 0.025, y: (b.hy - b.y) * 0.025 }));
    const events: (() => void)[] = [];
    const touched = new Set<Body>();
    bodies.forEach((b, i) => {
      b.energy *= Math.exp(-0.85 * h);
      b.squash *= Math.exp(-4 * h);
      F[i].x += 3 * Math.cos(0.4 * m.time + 1.7 * b.id);
      F[i].y += 3 * Math.sin(0.47 * m.time + 2.1 * b.id);
      if (ptr) {
        // Pulled toward a ring round the pointer, dragged along with it, and swirled: types 0 and 2
        // circle in opposite directions.
        const rx = ptr.x - b.x;
        const ry = ptr.y - b.y;
        const d = Math.hypot(rx, ry) || 1;
        const w = Math.max(0, 1 - d / 195) ** 2;
        if (!w) return;
        const k = (12 * (d - 17)) / d;
        F[i].x += rx * k * w + 3 * pv.x * w - (ry / d) * (b.type - 1) * 26 * w;
        F[i].y += ry * k * w + 3 * pv.y * w + (rx / d) * (b.type - 1) * 26 * w;
        const inertia = Math.max(0.65, 0.65 * b.mass);
        const curl = (pv.x * ry - pv.y * rx) / (d * d + 400);
        const face = wrap(Math.atan2(ry, rx) - b.angle);
        b.spin = clamp(b.spin + ((7 * curl + (d > b.r ? 6 * face : 0)) * w * h) / inertia, -8, 8);
        b.energy = Math.max(b.energy, w);
      }
    });
    for (let i = 0; i < bodies.length; i++)
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const contact = (a.r + b.r) * 0.95;
        if (Math.abs(dx) > contact + 8 || Math.abs(dy) > contact + 8) continue;
        const d = Math.hypot(dx, dy) || 0.001;
        if (d > contact + 8) continue;
        const nx = d > 0.01 ? dx / d : Math.cos(i + j);
        const ny = d > 0.01 ? dy / d : Math.sin(i + j);
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (
          a.cooldown < m.time &&
          b.cooldown < m.time &&
          !touched.has(a) &&
          !touched.has(b) &&
          vn < -3 &&
          d < contact + 3
        ) {
          if (-vn > 135) {
            const big = a.area > b.area ? a : b;
            if (canSplit(big) && bodies.length + events.length < m.maxBodies) {
              events.push(() => split(m, big, -ny, nx));
              touched.add(big);
            }
          } else if (a.parts + b.parts <= 6 && a.area + b.area < Math.PI * 65 * 65) {
            events.push(() => merge(m, a, b));
            touched.add(a);
            touched.add(b);
          }
        }
        if (d < contact) {
          const push = (contact - d) * 95;
          F[i].x -= nx * push;
          F[i].y -= ny * push;
          F[j].x += nx * push;
          F[j].y += ny * push;
          const key = a.id + ':' + b.id;
          if (vn < -8 && m.time - (m.lastBounce.get(key) ?? -10) > 0.22) {
            const J = (-1.65 * vn) / (1 / a.mass + 1 / b.mass);
            a.vx -= (J * nx) / a.mass;
            a.vy -= (J * ny) / a.mass;
            b.vx += (J * nx) / b.mass;
            b.vy += (J * ny) / b.mass;
            const t = ((b.vx - a.vx) * ny - (b.vy - a.vy) * nx) * 0.015;
            a.spin -= t;
            b.spin += t;
            a.squash = b.squash = 0.22;
            a.energy = b.energy = 1;
            m.lastBounce.set(key, m.time);
          }
        }
      }
    bodies.forEach((b, i) => {
      b.vx = (b.vx + (F[i].x / b.mass) * h) * Math.exp(-1.1 * h);
      b.vy = (b.vy + (F[i].y / b.mass) * h) * Math.exp(-1.1 * h);
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > 420) {
        b.vx *= 420 / sp;
        b.vy *= 420 / sp;
      }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.angle += b.spin * h;
      b.spin *= Math.exp(-0.7 * h);
      if (b === m.held && ptr) {
        b.x = clamp(ptr.x + m.grabOff.x, b.r, W - b.r);
        b.y = clamp(ptr.y + m.grabOff.y, b.r, H - b.r);
        b.vx = pv.x;
        b.vy = pv.y;
        b.energy = 1;
      }
      const mg = 1.3 * b.r + 2;
      if (b.x < mg) {
        b.x = mg;
        b.vx = 0.7 * Math.abs(b.vx);
      }
      if (b.x > W - mg) {
        b.x = W - mg;
        b.vx = -0.7 * Math.abs(b.vx);
      }
      if (b.y < mg) {
        b.y = mg;
        b.vy = 0.7 * Math.abs(b.vy);
      }
      if (b.y > H - mg) {
        b.y = H - mg;
        b.vy = -0.7 * Math.abs(b.vy);
      }
    });
    for (const ev of events) ev();
    if (m.lastBounce.size > 300) for (const [k, t] of m.lastBounce) if (m.time - t > 3) m.lastBounce.delete(k);
  }
}

/** A body's outline: lobed by how many bodies merged into it, stretched by speed and squash. */
function outline(b: Body, N = 64): Point[] {
  const asp =
    (b.type === 0 ? 1.5 : b.type === 1 ? 0.78 : 1.1) * (1 + Math.min(0.14, 4e-4 * Math.hypot(b.vx, b.vy)) + b.squash);
  const lobes = 2 + (b.parts % 3);
  const pts: Point[] = [];
  for (let i = 0; i < N; i++) {
    const t = (i * 2 * Math.PI) / N;
    const s =
      1 +
      0.13 * Math.cos(lobes * t + 0.71 * b.seed) +
      0.07 * Math.sin(3 * t + 0.37 * b.seed) +
      Math.min(0.17, 0.035 * b.parts) * Math.cos(2 * t + 0.5);
    pts.push({ x: Math.cos(t) * s * asp, y: (Math.sin(t) * s) / asp });
  }
  let area = 0;
  for (let i = 0; i < N; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % N];
    area += p.x * q.y - q.x * p.y;
  }
  const k = Math.sqrt(b.area / Math.abs(area / 2));
  const c = Math.cos(b.angle);
  const s = Math.sin(b.angle);
  return pts.map((p) => ({ x: b.x + (p.x * c - p.y * s) * k, y: b.y + (p.x * s + p.y * c) * k }));
}

function closed(pts: Point[]): string {
  const N = pts.length;
  const mid = (i: number) => {
    const p = pts[i % N];
    const q = pts[(i + 1) % N];
    return `${f1((p.x + q.x) / 2)} ${f1((p.y + q.y) / 2)}`;
  };
  let s = `M${mid(0)}`;
  for (let i = 1; i <= N; i++) s += `Q${f1(pts[i % N].x)} ${f1(pts[i % N].y)} ${mid(i)}`;
  return s + 'Z';
}

function setup(svg: SVGSVGElement, _m: PlayModel, kit: FieldKit): PlayView {
  return {
    kit,
    g: kit.el('g', {}, svg),
    els: [],
    rest: kit.paint({ tone: 1 }),
    lively: kit.paint({ tone: 1, accent: 1 }),
    fold: kit.paint({ tone: 0.3 }),
  };
}

function draw(m: PlayModel, v: PlayView): void {
  const order = [...m.bodies].sort((a, b) => b.area - a.area);
  while (v.els.length < order.length) {
    const g = v.kit.el('g', {}, v.g);
    v.els.push({
      outline: v.kit.el('path', { ...HAIRLINE, 'stroke-width': 0.5 }, g),
      fold: v.kit.el('path', { ...HAIRLINE, 'stroke-width': 0.35, style: `stroke: ${v.fold}` }, g),
    });
  }
  v.els.forEach((e, i) => {
    const b = order[i];
    if (!b) {
      e.outline.setAttribute('d', '');
      e.fold.setAttribute('d', '');
      return;
    }
    const pts = outline(b);
    e.outline.setAttribute('d', closed(pts));
    e.outline.setAttribute('style', `stroke: ${b.energy > 0.2 ? v.lively : v.rest}`);
    if (b.parts > 1) {
      // A merged body carries a fold: part of its outline drawn again, pulled in toward its centre.
      const f = pts.slice(5, 27).map((p) => ({ x: b.x + (p.x - b.x) * 0.69, y: b.y + (p.y - b.y) * 0.69 }));
      e.fold.setAttribute('d', 'M' + f.map((p) => `${f1(p.x)} ${f1(p.y)}`).join('L'));
    } else e.fold.setAttribute('d', '');
  });
}

export const play: FieldPattern<PlayModel, PlayView> = {
  label: 'Remix the shapes',
  defaultSeed: DEFAULT_SEED,
  frameMs: 33,
  warmup: 45,
  warmupReduced: true,
  build,
  setup,
  step,
  draw,
  dragging: (m) => !!m.held,
  grab(m, p, e) {
    let best: Body | null = null;
    let bd = Infinity;
    for (const b of m.bodies) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < 1.45 * b.r + 10 && d < bd) {
        bd = d;
        best = b;
      }
    }
    m.held = best;
    if (best) {
      m.grabOff = { x: best.x - p.x, y: best.y - p.y };
      best.energy = 1;
      m.drag = {
        start: { x: e.clientX, y: e.clientY },
        last: { x: e.clientX, y: e.clientY, t: now() },
        lastMove: 0,
        moved: false,
        vel: { x: 0, y: 0 },
      };
    }
    return !!best;
  },
  onPointerMove(m, p, e, reduced) {
    const drag = m.drag;
    if (!m.held || !drag) return;
    const t = now();
    const dtm = clamp(t - drag.last.t, 8, 100) / 1000;
    // Smoothed, so a throw takes the hand's speed over the last few moves rather than the last one.
    drag.vel = {
      x: 0.45 * drag.vel.x + (0.55 * (e.clientX - drag.last.x)) / dtm,
      y: 0.45 * drag.vel.y + (0.55 * (e.clientY - drag.last.y)) / dtm,
    };
    drag.last = { x: e.clientX, y: e.clientY, t };
    drag.lastMove = t;
    if (Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) > 5) drag.moved = true;
    if (reduced && p) {
      m.held.x = p.x + m.grabOff.x;
      m.held.y = p.y + m.grabOff.y;
    }
  },
  release(m, e) {
    if (!m.held) return;
    const b = m.held;
    const drag = m.drag;
    m.held = null;
    m.drag = null;
    const moved = !!drag?.moved;
    const v = e && drag && moved && now() - drag.lastMove < 120 ? drag.vel : { x: 0, y: 0 };
    b.vx = clamp(v.x, -600, 600);
    b.vy = clamp(v.y, -600, 600);
    b.energy = 1;
    b.spin = clamp(b.spin + ((m.grabOff.x * v.y - m.grabOff.y * v.x) / (b.r * b.r + 100)) * 0.18, -9, 9);
    if (moved) m.suppressClickUntil = now() + 250;
  },
  click(m, p, reduced) {
    if (now() < m.suppressClickUntil) return false;
    if (!m.bodies.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < 1.55 * b.r + 5)) spawn(m, p);
    else {
      const t = m.bodies
        .filter((b) => b.parts > 1 && Math.hypot(b.x - p.x, b.y - p.y) < 1.7 * b.r)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (t) split(m, t, Math.cos(t.angle + 1.57), Math.sin(t.angle + 1.57));
      for (const b of m.bodies) {
        const dx = b.x - p.x;
        const dy = b.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const o = Math.max(0, 1 - d / 190);
        b.vx += (dx / d) * 180 * o;
        b.vy += (dy / d) * 180 * o;
        b.spin += 2 * (b.type - 1 || 1) * o;
        b.energy = Math.max(b.energy, o);
      }
    }
    if (reduced) for (let i = 0; i < 150; i++) step(m, 1 / 60, null);
  },
};
