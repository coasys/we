/**
 * A soft trail behind each peer's cursor: where their pointer has just been, fading.
 *
 * Drawn in the live layer's own space — percentages of the content box, the same coordinates the
 * cursors are placed in — so a trail moves with the page exactly as its cursor does. Only for marks
 * that ease (a cursor); a pin on a record has nowhere it came from.
 *
 * The cursor itself glides to each new position over its ease time, in CSS, so the newest point is
 * held back by that time and the trail meets the cursor where it is drawn rather than running ahead
 * to where it is going. Its own animation loop runs only while some trail has points, and nothing is
 * drawn for somebody who asked for less motion.
 */
import { createEffect, createSignal, For, Index, onCleanup } from 'solid-js';

/** How long a point stays on the trail, after the cursor has passed it. */
const TRAIL_MS = 450;
/** The most points one trail keeps — ~12 a second arrive, so this is well past the fade. */
const MAX_POINTS = 24;

interface Point {
  x: number;
  y: number;
  t: number;
}

export interface TrailMark {
  id: string;
  /** Where the mark is, as the layer places it: `"12.5%"`. */
  left: string;
  top: string;
  easeMs: number;
}

const percent = (value: string): number | undefined => {
  const match = /^(-?[\d.]+)%$/.exec(value.trim());
  return match ? Number(match[1]) : undefined;
};

export function CursorTrails(props: { marks: () => TrailMark[] }) {
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const trails = new Map<string, { points: Point[]; easeMs: number }>();
  const [now, setNow] = createSignal(performance.now());
  let frame = 0;

  const tick = () => {
    const at = performance.now();
    for (const [id, trail] of trails) {
      trail.points = trail.points.filter((p) => p.t > at - trail.easeMs - TRAIL_MS);
      if (trail.points.length === 0) trails.delete(id);
    }
    setNow(at);
    frame = trails.size ? requestAnimationFrame(tick) : 0;
  };

  createEffect(() => {
    if (reduced) return;
    const at = performance.now();
    const present = new Set<string>();
    for (const mark of props.marks()) {
      const x = percent(mark.left);
      const y = percent(mark.top);
      if (x === undefined || y === undefined) continue;
      present.add(mark.id);
      const trail = trails.get(mark.id) ?? { points: [], easeMs: mark.easeMs };
      trail.easeMs = mark.easeMs;
      const last = trail.points[trail.points.length - 1];
      if (!last || last.x !== x || last.y !== y) trail.points.push({ x, y, t: at });
      if (trail.points.length > MAX_POINTS) trail.points.splice(0, trail.points.length - MAX_POINTS);
      trails.set(mark.id, trail);
    }
    // A peer who has gone takes their trail with them.
    for (const id of trails.keys()) if (!present.has(id)) trails.delete(id);
    if (trails.size && !frame) frame = requestAnimationFrame(tick);
  });
  onCleanup(() => cancelAnimationFrame(frame));

  /** One trail's segments as drawn at `at`: each with the opacity of its age. */
  const segments = (id: string, at: number) => {
    const trail = trails.get(id);
    if (!trail) return [];
    const shown = trail.points.filter((p) => p.t <= at - trail.easeMs);
    // Where the cursor is drawn right now: part-way from the last point shown to the next.
    const next = trail.points.find((p) => p.t > at - trail.easeMs);
    const last = shown[shown.length - 1];
    if (last && next && trail.easeMs > 0) {
      const k = Math.min(1, Math.max(0, (at - next.t) / trail.easeMs));
      shown.push({ x: last.x + (next.x - last.x) * k, y: last.y + (next.y - last.y) * k, t: at - trail.easeMs });
    }
    const out: { x1: number; y1: number; x2: number; y2: number; opacity: number }[] = [];
    for (let i = 1; i < shown.length; i++) {
      const age = at - trail.easeMs - shown[i].t;
      const opacity = Math.max(0, 1 - age / TRAIL_MS) * 0.45;
      if (opacity > 0.01) out.push({ x1: shown[i - 1].x, y1: shown[i - 1].y, x2: shown[i].x, y2: shown[i].y, opacity });
    }
    return out;
  };

  return (
    <svg
      data-testid="live-cursor-trails"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'visible' }}
      aria-hidden="true"
    >
      <For each={props.marks().map((m) => m.id)}>
        {(id) => (
          // By position, so a frame updates the lines already drawn rather than making new ones.
          <Index each={segments(id, now())}>
            {(segment) => (
              <line
                x1={segment().x1}
                y1={segment().y1}
                x2={segment().x2}
                y2={segment().y2}
                stroke="var(--we-role-text-muted)"
                stroke-width="3"
                stroke-linecap="round"
                vector-effect="non-scaling-stroke"
                opacity={segment().opacity}
              />
            )}
          </Index>
        )}
      </For>
    </svg>
  );
}
