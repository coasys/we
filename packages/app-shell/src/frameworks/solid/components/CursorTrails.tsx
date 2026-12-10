/**
 * The trail behind each cursor: a small network of nodes where the pointer has just been, linking,
 * drifting apart and fading, over a soft glow. What it is and how it moves is `trailNetwork.ts`; this
 * draws it.
 *
 * Drawn on one canvas over the live layer's content box — the space the cursors are placed in, as
 * percentages of it — so a trail moves with the page exactly as its cursor does. Only for marks that
 * ease (a cursor); a pin on a record has nowhere it came from.
 *
 * Coloured like the logo: the theme's accent gradient, ±25° around the accent hue, for this agent's
 * own pointer; the same sweep around a peer's own hue for theirs, so a trail says whose it is the way
 * their cursor and avatar do. Its animation loop runs only while some trail shows, and nothing is
 * drawn for somebody who asked for less motion.
 */
import { seededHue } from '@we/primitives/seeded-color';
import { createEffect, onCleanup, onMount } from 'solid-js';

import { advance, aim, createTrail, GLOW_MS, gradientAt, LINK_PX, linksOf, nodesAt, type Trail } from './trailNetwork';

export interface TrailMark {
  id: string;
  /** Where the mark is, as the layer places it: `"12.5%"`. */
  left: string;
  top: string;
  easeMs: number;
  /**
   * Whose colour the trail takes: the id a cursor seeds its hue from. Absent for this agent's own
   * pointer, which takes the theme's accent, as the logo does.
   */
  person?: string;
}

/** How many colours along the gradient each trail is drawn with. */
const STOPS = 9;

const percent = (value: string): number | undefined => {
  const match = /^(-?[\d.]+)%$/.exec(value.trim());
  return match ? Number(match[1]) : undefined;
};

/**
 * The gradient's colour at each of `STOPS`, resolved by the browser from the theme's own variables,
 * since a canvas cannot read `var()`. The logo's stops are these, at lightness 500
 * (`--we-gradient-accent`).
 */
function resolveStops(probe: HTMLElement, person: string | undefined): string[] {
  const hue = person === undefined ? 'var(--we-color-accent-hue)' : String(seededHue(person));
  const chroma = 'calc(min(var(--we-color-saturation) * 0.0035, 0.18) * 0.8)';
  return Array.from({ length: STOPS }, (_, i) => {
    probe.style.color = `oklch(var(--we-color-lightness-500) ${chroma} calc(${hue} - 25 + ${(50 * i) / (STOPS - 1)}))`;
    return getComputedStyle(probe).color;
  });
}

interface Entry {
  trail: Trail;
  stops: string[];
  person?: string;
}

export function CursorTrails(props: { marks: () => TrailMark[] }) {
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const trails = new Map<string, Entry>();
  let canvas!: HTMLCanvasElement;
  let probe!: HTMLSpanElement;
  let width = 0;
  let height = 0;
  let frame = 0;

  const stopFor = (stops: string[], fresh: number) => stops[Math.round(gradientAt(fresh) * (STOPS - 1))];

  function draw(now: number): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = globalThis.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    for (const { trail, stops } of trails.values()) {
      // The glow, under everything: the last moment of the path, blurred.
      ctx.save();
      ctx.filter = 'blur(5px)';
      for (let i = 1; i < trail.path.length; i++) {
        const fresh = 1 - (now - trail.path[i].t) / GLOW_MS;
        ctx.globalAlpha = 0.22 * fresh;
        ctx.strokeStyle = stopFor(stops, fresh);
        ctx.lineWidth = 3 + 9 * fresh;
        ctx.beginPath();
        ctx.moveTo(trail.path[i - 1].x, trail.path[i - 1].y);
        ctx.lineTo(trail.path[i].x, trail.path[i].y);
        ctx.stroke();
      }
      ctx.restore();

      const nodes = nodesAt(trail, now);
      ctx.lineWidth = 0.8;
      for (const [a, b, d] of linksOf(nodes)) {
        const fresh = Math.min(a.fresh, b.fresh);
        ctx.globalAlpha = fresh * (0.1 + 0.75 * (1 - d / LINK_PX));
        ctx.strokeStyle = stopFor(stops, fresh);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      for (const node of nodes) {
        ctx.globalAlpha = Math.min(1, 0.2 + node.fresh);
        ctx.fillStyle = stopFor(stops, node.fresh);
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.size * (0.6 + 1.4 * node.fresh), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  const tick = () => {
    const now = performance.now();
    let showing = false;
    for (const { trail } of trails.values()) if (advance(trail, now)) showing = true;
    draw(now);
    frame = showing ? requestAnimationFrame(tick) : 0;
  };

  /** The canvas's size, in the layer's pixels, which a mark's percentages are turned into. */
  const fit = () => {
    const box = canvas.getBoundingClientRect();
    const ratio = globalThis.devicePixelRatio || 1;
    width = box.width;
    height = box.height;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  };

  createEffect(() => {
    const marks = props.marks();
    if (reduced) return;
    /*
      Measured before the first aim, not only on mount. The layer is mounted when the first cursor
      appears — the pointer coming into the space — and this effect runs before `onMount`, so a
      width still 0 put that first point at the top left and drew a dash from there to the pointer.
    */
    if (!width || !height) fit();
    const now = performance.now();
    const present = new Set<string>();
    for (const mark of marks) {
      const x = percent(mark.left);
      const y = percent(mark.top);
      if (x === undefined || y === undefined) continue;
      present.add(mark.id);
      let entry = trails.get(mark.id);
      if (!entry || entry.person !== mark.person) {
        entry = {
          trail: createTrail(mark.id, mark.easeMs),
          stops: resolveStops(probe, mark.person),
          person: mark.person,
        };
        trails.set(mark.id, entry);
      }
      entry.trail.easeMs = mark.easeMs;
      aim(entry.trail, (x / 100) * width, (y / 100) * height, now);
    }
    // Somebody who has gone takes their trail with them.
    for (const id of trails.keys()) if (!present.has(id)) trails.delete(id);
    if (!frame) frame = requestAnimationFrame(tick);
  });

  onMount(() => {
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    onCleanup(() => observer.disconnect());
  });
  onCleanup(() => cancelAnimationFrame(frame));

  return (
    <>
      <canvas
        ref={canvas}
        data-testid="live-cursor-trails"
        style={{ position: 'absolute', inset: '0', width: '100%', height: '100%' }}
        aria-hidden="true"
      />
      {/* Where the theme's colours are resolved for the canvas; never seen. */}
      <span ref={probe} style={{ display: 'none' }} aria-hidden="true" />
    </>
  );
}
