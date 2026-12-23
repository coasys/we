/**
 * Lays out the brain from its links, once, and writes `brain-layout.ts`.
 *
 *   node packages/templates/cartridges/src/coasys-calm/layout-brain.ts
 *
 * WE's `forceLayout` (`@we/graph-layouts`) runs inside a GraphView, which the preview's bare mode
 * does not mount, and it treats nodes as circles unless handed sizes. A small deterministic force
 * simulation does what this screen needs, so it lives here: no randomness (fixed starts), springs
 * along links (shorter for a hub's own items), repulsion, a wider-than-tall pull to the middle, and
 * box collision by each card's real size. Several fixed starts are tried and the one with the
 * shortest, least crossed links is kept. The output is centres in pixels, relative to the top-left of
 * the cluster's bounding box, with each card's size; `graphs.ts` fits them to a box.
 */
import { writeFileSync } from 'node:fs';

import { BRAIN, BRAIN_LINES } from './data.ts';

interface Item {
  id: string;
  kind: 'topic' | 'question' | 'action' | 'space';
  w: number;
  h: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
}

const degree = new Map<string, number>();
for (const l of BRAIN_LINES) {
  degree.set(l.from, (degree.get(l.from) ?? 0) + 1);
  degree.set(l.to, (degree.get(l.to) ?? 0) + 1);
}

/** Topics are hubs and grow with their links; questions are smaller; action items are compact. */
function sizeOf(id: string, kind: string, suggested?: boolean): { w: number; h: number } {
  const extra = Math.min(3, Math.max(0, (degree.get(id) ?? 0) - 3)) * 10;
  if (kind === 'topic') return { w: 210 + extra, h: 84 + extra / 2 };
  if (kind === 'question') return suggested ? { w: 176, h: 104 } : { w: 172, h: 84 };
  return { w: 152, h: 84 };
}

const links = [...BRAIN_LINES.map((l) => [l.from, l.to] as const), ['venue', 'workshop-team'] as const];

/** Rest length of a link: a topic's own items sit close; a link between two items is a bridge and longer. */
const rest = (a: Item, b: Item): number => {
  const hub = a.kind === 'topic' || b.kind === 'topic';
  return ((a.w + b.w) / 2) * (hub ? 0.95 : 1.1) + (hub ? 40 : 60);
};

const MARGIN = 26;
const STEPS = 700;

function run(start: number): { items: Item[]; cost: number } {
  const items: Item[] = BRAIN.map((c, i) => ({
    id: c.id,
    kind: c.kind,
    ...sizeOf(c.id, c.kind, c.suggested),
    x: Math.cos(i * 2.399 + start * 1.3) * (80 + i * 14) * 1.5,
    y: Math.sin(i * 2.399 + start * 1.3) * (80 + i * 14),
    vx: 0,
    vy: 0,
  }));
  items.push({ id: 'workshop-team', kind: 'space', w: 104, h: 104, x: -150, y: 90, vx: 0, vy: 0 });
  const byId = new Map(items.map((i) => [i.id, i]));

  for (let step = 0; step < STEPS; step++) {
    const cool = 1 - step / STEPS;
    for (const a of items) {
      a.vx -= a.x * 0.0012;
      a.vy -= a.y * 0.003;
    }
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const dx = b.x - a.x || 0.01;
        const dy = b.y - a.y || 0.01;
        const d2 = dx * dx + dy * dy;
        const d = Math.sqrt(d2);
        const push = 6000 / d2;
        a.vx -= (dx / d) * push;
        a.vy -= (dy / d) * push;
        b.vx += (dx / d) * push;
        b.vy += (dy / d) * push;
      }
    for (const [from, to] of links) {
      const a = byId.get(from)!;
      const b = byId.get(to)!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const pull = (d - rest(a, b)) * 0.09;
      a.vx += (dx / d) * pull;
      a.vy += (dy / d) * pull;
      b.vx -= (dx / d) * pull;
      b.vy -= (dy / d) * pull;
    }
    for (const a of items) {
      a.x += a.vx * (0.25 + 0.4 * cool);
      a.y += a.vy * (0.25 + 0.4 * cool);
      a.vx *= 0.4;
      a.vy *= 0.4;
    }
    for (let pass = 0; pass < 3; pass++)
      for (let i = 0; i < items.length; i++)
        for (let j = i + 1; j < items.length; j++) {
          const a = items[i];
          const b = items[j];
          const ox = (a.w + b.w) / 2 + MARGIN - Math.abs(b.x - a.x);
          const oy = (a.h + b.h) / 2 + MARGIN - Math.abs(b.y - a.y);
          if (ox <= 0 || oy <= 0) continue;
          if (ox < oy) {
            const s = (b.x >= a.x ? 1 : -1) * ox * 0.5;
            a.x -= s;
            b.x += s;
          } else {
            const s = (b.y >= a.y ? 1 : -1) * oy * 0.5;
            a.y -= s;
            b.y += s;
          }
        }
  }

  // Cost: how far each link is from its rest length, how many links cross, and the overall width.
  let cost = 0;
  for (const [from, to] of links) {
    const a = byId.get(from)!;
    const b = byId.get(to)!;
    const gap = Math.hypot(b.x - a.x, b.y - a.y) - rest(a, b);
    cost += gap * gap + (gap > 0 ? gap * 40 : 0);
  }
  const seg = links.map(([f, t]) => [byId.get(f)!, byId.get(t)!] as const);
  const ccw = (p: Item, q: Item, r: Item) => (r.y - p.y) * (q.x - p.x) > (q.y - p.y) * (r.x - p.x);
  for (let i = 0; i < seg.length; i++)
    for (let j = i + 1; j < seg.length; j++) {
      const [a, b] = seg[i];
      const [c, d] = seg[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d)) cost += 40000;
    }
  return { items, cost };
}

let best = run(0);
for (let s = 1; s < 24; s++) {
  const r = run(s);
  if (r.cost < best.cost) best = r;
}
const items = best.items;

const minX = Math.min(...items.map((i) => i.x - i.w / 2));
const maxX = Math.max(...items.map((i) => i.x + i.w / 2));
const minY = Math.min(...items.map((i) => i.y - i.h / 2));
const maxY = Math.max(...items.map((i) => i.y + i.h / 2));
const round = (n: number) => Math.round(n * 10) / 10;

const body = items
  .map((i) => `  '${i.id}': { x: ${round(i.x - minX)}, y: ${round(i.y - minY)}, w: ${i.w}, h: ${i.h} },`)
  .join('\n');
const out = `// Made by layout-brain.ts from the links in data.ts. Do not edit; run the script again.
// Centres and sizes in pixels, from the top-left of the cluster's bounding box.

export interface Placed {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const BRAIN_WIDTH = ${round(maxX - minX)};
export const BRAIN_HEIGHT = ${round(maxY - minY)};

export const BRAIN_LAYOUT: Record<string, Placed> = {
${body}
};
`;
writeFileSync(new URL('./brain-layout.ts', import.meta.url), out);
console.info(`brain-layout.ts written, cost ${Math.round(best.cost)}`);
