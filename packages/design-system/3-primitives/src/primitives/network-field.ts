import type { DesignSystemProps } from '@we/design-types';
import { MOTION_ATTRIBUTE } from '@we/tokens';
import { css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';

const DEFAULT_PROPS: Partial<DesignSystemProps> = {};

/** Roughly how far apart the nodes sit, in pixels. */
const CELL_PX = 46;
/** Each node links to this many of its nearest neighbours. */
const NEAREST = 3;
/**
 * How far the pointer reaches, in pixels, and how far it moves what it reaches. Local and slight:
 * a steep falloff, so only the nodes around the hand respond, and they lean rather than gather.
 */
const REACH_PX = 130;
const LEAN = 0.1;
/** Redraws at most this often: the motion is slow, and half the frames cost half as much. */
const FRAME_MS = 32;
/** While pulsing, a wave leaves the centre this often. */
const WAVE_EVERY_MS = 1100;
/** A wave crosses one link in this long, and fades over this long. */
const HOP_MS = 90;
const WAVE_LIFE_MS = 2400;
/** How many colours along the gradient the field is drawn with. */
const STOPS = 9;

interface FieldNode {
  hx: number;
  hy: number;
  phase: number;
  speed: number;
  r: number;
  /** Links from the node nearest the centre, for a wave to travel by. */
  hops: number;
}

/**
 * A faint network behind a page: nodes and hairline links in the theme's accent gradient — the logo's
 * — drifting slowly, leaning slightly towards the pointer where it passes, and carrying waves outward
 * from the centre while `pulse` is set.
 *
 * ## Felt more than seen
 *
 * It sits behind content, so everything about it is quiet: hairlines, low opacity at rest, and only
 * the part near the hand responds. A field that drew the eye would compete with whatever is in front
 * of it. It takes no pointer events; it listens to the window's pointer instead, so it responds
 * through whatever covers it.
 *
 * ## Pulse
 *
 * Something in front of the field is working — an assistant thinking, a space being built. While
 * `pulse` is set, a wave leaves the centre every second or so and runs out along the links. Unset, the
 * waves already travelling finish and no more start.
 *
 * ## Cost
 *
 * A canvas, redrawn at most about thirty times a second, and not at all while the page is hidden. For
 * somebody who asked for less motion — the system's setting or the app's own — it is drawn once and
 * holds still: no drift, no lean, no waves.
 */
const styles = css`
  :host {
    display: block;
    position: relative;
    pointer-events: none;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  .probe {
    display: none;
  }
`;

@customElement('we-network-field')
export default class NetworkField extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** Send waves out from the centre while something in front of the field is working. */
  @property({ type: Boolean }) pulse = false;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  #canvas?: HTMLCanvasElement;
  #probe?: HTMLElement;
  #nodes: FieldNode[] = [];
  #links: [number, number][] = [];
  #stops: string[] = [];
  #width = 0;
  #height = 0;
  #frame = 0;
  #lastDraw = 0;
  #start = 0;
  #pointer = { x: 0, y: 0, active: 0 };
  #eased = { x: 0, y: 0, active: 0 };
  #waves: number[] = [];
  #nextWave = 0;
  #resize?: ResizeObserver;

  #onPointer = (event: PointerEvent) => {
    const box = this.getBoundingClientRect();
    this.#pointer = { x: event.clientX - box.left, y: event.clientY - box.top, active: 1 };
    this.#wake();
  };
  #onLeave = () => {
    this.#pointer.active = 0;
  };
  #onVisible = () => this.#wake();

  connectedCallback(): void {
    super.connectedCallback();
    globalThis.addEventListener?.('pointermove', this.#onPointer, { passive: true });
    document.documentElement.addEventListener('pointerleave', this.#onLeave);
    document.addEventListener('visibilitychange', this.#onVisible);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    globalThis.removeEventListener?.('pointermove', this.#onPointer);
    document.documentElement.removeEventListener('pointerleave', this.#onLeave);
    document.removeEventListener('visibilitychange', this.#onVisible);
    this.#resize?.disconnect();
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  firstUpdated(): void {
    this.#canvas = this.renderRoot.querySelector('canvas') ?? undefined;
    this.#probe = this.renderRoot.querySelector<HTMLElement>('.probe') ?? undefined;
    this.#fit();
    if (typeof ResizeObserver !== 'undefined') {
      this.#resize = new ResizeObserver(() => this.#fit());
      this.#resize.observe(this);
    }
  }

  updated(changed: Map<string, unknown>): void {
    super.updated(changed);
    if (changed.has('pulse') && this.pulse) {
      this.#nextWave = 0;
      this.#wake();
    }
  }

  get #still(): boolean {
    return (
      (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false) ||
      document.documentElement.getAttribute(MOTION_ATTRIBUTE) === 'reduced'
    );
  }

  /** Lays the nodes out again for the field's size, and its colours for the theme it is in now. */
  #fit(): void {
    const canvas = this.#canvas;
    if (!canvas) return;
    const box = this.getBoundingClientRect();
    const ratio = globalThis.devicePixelRatio || 1;
    this.#width = box.width;
    this.#height = box.height;
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    this.#layout();
    this.#stops = this.#resolveStops();
    this.#draw(performance.now());
    this.#wake();
  }

  /**
   * Nodes on a loose grid, each linked to its nearest few, and how many links each is from the
   * centre. Seeded, so the same size gives the same field every time.
   */
  #layout(): void {
    let seed = 11;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const nodes: FieldNode[] = [];
    for (let gy = 0; gy <= Math.ceil(this.#height / CELL_PX); gy++) {
      for (let gx = 0; gx <= Math.ceil(this.#width / CELL_PX); gx++) {
        if (rand() < 0.18) continue;
        nodes.push({
          hx: (gx + 0.15 + 0.7 * rand()) * CELL_PX - 10,
          hy: (gy + 0.15 + 0.7 * rand()) * CELL_PX - 10,
          phase: rand() * Math.PI * 2,
          speed: 0.4 + rand() * 0.5,
          r: 0.9 + rand() * 0.9,
          hops: Infinity,
        });
      }
    }
    const seen = new Set<string>();
    const links: [number, number][] = [];
    const near: number[][] = nodes.map(() => []);
    nodes.forEach((a, i) => {
      nodes
        .map((b, j) => [j, Math.hypot(a.hx - b.hx, a.hy - b.hy)] as const)
        .filter(([j, d]) => j !== i && d < CELL_PX * 1.75)
        .sort((p, q) => p[1] - q[1])
        .slice(0, NEAREST)
        .forEach(([j]) => {
          const key = i < j ? `${i}-${j}` : `${j}-${i}`;
          if (seen.has(key)) return;
          seen.add(key);
          links.push([i, j]);
          near[i].push(j);
          near[j].push(i);
        });
    });
    let centre = 0;
    let best = Infinity;
    nodes.forEach((node, i) => {
      const d = Math.hypot(node.hx - this.#width / 2, node.hy - this.#height / 2);
      if (d < best) [best, centre] = [d, i];
    });
    if (nodes[centre]) {
      nodes[centre].hops = 0;
      const queue = [centre];
      while (queue.length) {
        const i = queue.shift()!;
        for (const j of near[i]) {
          if (nodes[j].hops !== Infinity) continue;
          nodes[j].hops = nodes[i].hops + 1;
          queue.push(j);
        }
      }
    }
    this.#nodes = nodes;
    this.#links = links;
  }

  /** The logo's gradient, `--we-gradient-accent`, resolved by the browser: a canvas cannot read `var()`. */
  #resolveStops(): string[] {
    const probe = this.#probe;
    if (!probe) return [];
    const chroma = 'calc(min(var(--we-color-saturation) * 0.0035, 0.18) * 0.8)';
    return Array.from({ length: STOPS }, (_, i) => {
      const offset = -25 + (50 * i) / (STOPS - 1);
      probe.style.color = `oklch(var(--we-color-lightness-500) ${chroma} calc(var(--we-color-accent-hue) + ${offset}))`;
      return getComputedStyle(probe).color;
    });
  }

  #wake(): void {
    if (this.#frame || this.#still || document.hidden || !this.isConnected) return;
    this.#frame = requestAnimationFrame((t) => this.#tick(t));
  }

  #tick(now: number): void {
    this.#frame = 0;
    if (document.hidden || this.#still) return;
    if (!this.#start) this.#start = now;
    if (now - this.#lastDraw >= FRAME_MS) {
      const dt = this.#lastDraw ? Math.min(0.07, (now - this.#lastDraw) / 1000) : 0;
      this.#lastDraw = now;
      // Eased: the field drifts after the hand rather than snapping to it.
      const k = 1 - Math.exp(-6 * dt);
      this.#eased.x += (this.#pointer.x - this.#eased.x) * k;
      this.#eased.y += (this.#pointer.y - this.#eased.y) * k;
      this.#eased.active += (this.#pointer.active - this.#eased.active) * k;
      if (this.pulse && now >= this.#nextWave) {
        this.#waves.push(now);
        this.#nextWave = now + WAVE_EVERY_MS;
      }
      this.#waves = this.#waves.filter((start) => now - start < WAVE_LIFE_MS);
      this.#draw(now);
    }
    this.#wake();
  }

  #draw(now: number): void {
    const ctx = this.#canvas?.getContext('2d');
    if (!ctx || !this.#stops.length) return;
    const still = this.#still;
    const t = still ? 0 : (now - this.#start) / 1000;
    const ratio = globalThis.devicePixelRatio || 1;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.#width, this.#height);
    const eased = still ? { x: 0, y: 0, active: 0 } : this.#eased;

    const placed = this.#nodes.map((node) => {
      const x = node.hx + 6 * Math.sin(t * node.speed + node.phase);
      const y = node.hy + 6 * Math.cos(t * node.speed * 0.8 + node.phase);
      const near = eased.active * Math.exp(-((Math.hypot(eased.x - x, eased.y - y) / REACH_PX) ** 2));
      const signal = still
        ? 0
        : this.#waves.reduce((most, start) => {
            const front = (now - start) / HOP_MS;
            const strength =
              Math.exp(-(((node.hops - front) / 1.4) ** 2)) * Math.max(0, 1 - (now - start) / WAVE_LIFE_MS);
            return Math.max(most, strength);
          }, 0);
      return { x: x + (eased.x - x) * near * LEAN, y: y + (eased.y - y) * near * LEAN, near, signal };
    });
    // The logo's 135° sweep: top-left is one end of the gradient, bottom-right the other.
    const stop = (x: number, y: number) => {
      const k = Math.min(1, Math.max(0, (x / this.#width + y / this.#height) / 2));
      return this.#stops[Math.round(k * (STOPS - 1))];
    };

    ctx.lineWidth = 0.6;
    for (const [a, b] of this.#links) {
      const A = placed[a];
      const B = placed[b];
      ctx.globalAlpha = Math.min(1, 0.13 + Math.min(A.signal, B.signal) * 0.7);
      ctx.strokeStyle = stop((A.x + B.x) / 2, (A.y + B.y) / 2);
      ctx.beginPath();
      ctx.moveTo(A.x, A.y);
      ctx.lineTo(B.x, B.y);
      ctx.stroke();
    }
    this.#nodes.forEach((node, i) => {
      const P = placed[i];
      // Only a wave lights a node. The pointer moves the field and does not colour it: lit as well, the
      // part under the hand drew more attention than anything behind a page should.
      const lit = P.signal * 0.8;
      ctx.globalAlpha = Math.min(1, 0.33 + lit);
      ctx.fillStyle = stop(P.x, P.y);
      ctx.beginPath();
      ctx.arc(P.x, P.y, node.r * (1 + 0.6 * lit), 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  render() {
    return html`<canvas part="base" aria-hidden="true"></canvas><span class="probe"></span>`;
  }
}
