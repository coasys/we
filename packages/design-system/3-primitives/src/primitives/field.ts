import type { DesignSystemProps } from '@we/design-types';
import { FOCUS_OUTLINE, MOTION_ATTRIBUTE, motionIsReduced } from '@we/tokens';
import { css, html, type PropertyValues, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { DesignSystemElement } from '../shared/design-system-element';
import sharedStyles from '../shared/styles';
import { cycles } from './fields/cycles';
import { filings } from './fields/filings';
import { mend } from './fields/mend';
import { network } from './fields/network';
import { play } from './fields/play';
import { clamp01, type FieldKit, type FieldPattern, type FieldPointer, type Ink, SVG_NS } from './fields/shared';

export type FieldPatternName = 'network' | 'mend' | 'play' | 'filings' | 'cycles';

/** Every pattern, by the name a template gives it. */
export const FIELD_PATTERNS: Record<FieldPatternName, FieldPattern<object, object>> = {
  network,
  mend,
  play,
  filings,
  cycles,
};

/** The ink is the field's `color`; the accent is the theme's, so `tone` and themes reach both. */
const INK = 'currentColor';
const ACCENT = 'var(--we-role-accent, currentColor)';
/** What a filled shape is filled with to stand clear of lines it overlaps: the page behind the field. */
const PAPER = 'var(--we-field-paper, var(--we-role-page, transparent))';
/** Where a keyboard press acts: a little above the middle, where the eye lands first. */
const KEY_POINT = { x: 0.5, y: 0.4 };

const DEFAULT_PROPS: Partial<DesignSystemProps> = { color: 'text-muted' };

const pct = (v: number) => `${(clamp01(v) * 100).toFixed(1)}%`;

/** An ink as a CSS colour: the accent mixed into the ink by its share, then faded toward transparent by its tone. */
export function paintFor({ tone, accent = 0 }: Ink): string {
  const colour =
    accent >= 0.999 ? ACCENT : accent <= 0.001 ? INK : `color-mix(in oklab, ${ACCENT} ${pct(accent)}, ${INK})`;
  return tone >= 0.999 ? colour : `color-mix(in oklab, ${colour} ${pct(tone)}, transparent)`;
}

let uid = 0;

const kit: FieldKit = {
  el(name, attrs = {}, parent) {
    const node = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    parent?.append(node);
    return node;
  },
  paint: paintFor,
  paper: PAPER,
  id: (prefix) => `${prefix}-${++uid}`,
};

const styles = css`
  :host {
    pointer-events: none;
    overflow: hidden;
  }

  :host([interactive]) {
    pointer-events: auto;
    cursor: pointer;
    touch-action: pan-y;
  }

  :host(:focus-visible) {
    ${unsafeCSS(FOCUS_OUTLINE)}
    outline-offset: -2px;
  }

  svg {
    display: block;
    overflow: hidden;
  }
`;

/**
 * A generative drawing behind content: hairlines in the field's ink and the theme's accent, moving
 * slowly and answering the pointer.
 *
 * ## Patterns
 *
 * - `network`: clusters of small nodes joined by curved links. Activity spreads from node to node,
 *   links between active nodes darken to the accent, and new nodes bud toward the pointer.
 * - `mend`: a maze of short wiggly lines with holes. Parts wear away and small accent diamonds fly in
 *   from spare material to rebuild them; the pointer speeds the repair and bridges holes it rests on.
 * - `play`: soft outlined shapes that drift, swirl round the pointer, merge when they touch gently and
 *   split when they collide hard. Interactive, they can be grabbed and thrown; a click spawns or kicks.
 * - `filings`: short dashes following a smooth flow, like iron filings. The one nearest the pointer
 *   turns to it; hold still and the new angle spreads outward as a wave.
 * - `cycles`: nine dandelion heads on a nineteen-second life — rise, release seeds that drift to the
 *   next plant, sink. The pointer's position is wind; a click drops seeds that sprout.
 *
 * `seed` changes the layout; the same pattern, size and seed always give the same drawing.
 *
 * ## Colour
 *
 * Every stroke is a share of the field's `color` (the ink) or of the theme's accent, faded toward
 * transparent — so the DS `color` prop, a `tone` and the theme all reach it, and it reads on any
 * background. The ink defaults to `text-muted`. Shapes that must hide what is behind them (the
 * network's nodes) are filled with the page colour, or `--we-field-paper` when set.
 *
 * ## Behind content
 *
 * It is meant to sit behind something: typically `position: absolute; inset: 0` inside a
 * `position: relative` parent, with the content after it. It takes no pointer events, so the content
 * keeps them. It reads the pointer from its nearest `section`, or else its parent, so the drawing
 * answers a hand that is over the text in front of it.
 *
 * ## Interactive
 *
 * With `interactive` set the field takes the pointer itself and becomes a button: a click acts where
 * it lands (`play` also lets a shape be grabbed and thrown), Enter or Space acts near the middle, and
 * it is labelled with what a press does. Use it where the field is the thing, not a backdrop to it.
 *
 * ## Cost and motion
 *
 * SVG, a few paths per colour, stepped at most about thirty times a second, and not at all while it
 * is off-screen or the page is hidden. For somebody who asked for less motion — their system's
 * setting or the app's own — nothing loops: it draws one still frame, and one more per input.
 */
@customElement('we-field')
export default class Field extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** What is drawn: `network`, `mend`, `play`, `filings` or `cycles`. */
  @property({ reflect: true }) pattern: 'network' | 'mend' | 'play' | 'filings' | 'cycles' = 'network';

  /** Changes the layout. Unset, each pattern uses the seed it was tuned with. */
  @property({ type: Number }) seed?: number;

  /** Take the pointer and act on clicks and keys, as a button. Off, the field is a backdrop. */
  @property({ type: Boolean, reflect: true }) interactive = false;

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  #svg?: SVGSVGElement;
  #kind: FieldPattern<object, object> = network;
  #model: object | null = null;
  #view: object | null = null;
  #width = 0;
  #height = 0;
  #visible = typeof IntersectionObserver === 'undefined';
  #frame = 0;
  #last = 0;
  #pointer: FieldPointer | null = null;
  #client: { x: number; y: number } | null = null;
  #surface: Element | null = null;
  #intersection?: IntersectionObserver;
  #resize?: ResizeObserver;
  #motionAttr?: MutationObserver;
  #motionQuery?: MediaQueryList;
  #wasReduced = false;
  #ownLabel = false;
  #ready = false;

  get #reduced(): boolean {
    return motionIsReduced();
  }

  // ── Listeners ──

  #onMove = (event: PointerEvent) => {
    const model = this.#model;
    if (!model) return;
    const dragging = this.#kind.dragging?.(model) ?? false;
    if (event.pointerType === 'touch' && !dragging) return;
    this.#client = { x: event.clientX, y: event.clientY };
    this.#pointer = this.#local(event.clientX, event.clientY);
    const reduced = this.#reduced;
    this.#kind.onPointerMove?.(model, this.#pointer, event, reduced);
    if (reduced && this.#pointer) {
      this.#kind.hover?.(model, this.#pointer);
      this.#redraw();
    }
  };

  #onLeave = () => {
    if (this.#model && this.#kind.dragging?.(this.#model)) return;
    this.#pointer = null;
    this.#client = null;
  };

  #onScroll = () => {
    if (this.#client && this.#kind.scrollTracksPointer !== false) {
      this.#pointer = this.#local(this.#client.x, this.#client.y);
    }
  };

  #onDown = (event: PointerEvent) => {
    const model = this.#model;
    if (!this.interactive || !model || !this.#kind.grab) return;
    const point = this.#local(event.clientX, event.clientY);
    if (point && this.#kind.grab(model, point, event)) {
      try {
        this.setPointerCapture(event.pointerId);
      } catch {
        // A synthetic or already-released pointer cannot be captured; the drag still follows the surface.
      }
      if (event.pointerType !== 'touch') event.preventDefault();
    }
  };

  #onUp = (event: PointerEvent) => {
    if (this.#model) this.#kind.release?.(this.#model, event);
    if (this.#reduced) this.#redraw();
  };

  #onCancel = () => {
    if (this.#model) this.#kind.release?.(this.#model, null);
  };

  #onClick = (event: MouseEvent) => {
    if (!this.interactive || !this.#model) return;
    const point = event.detail === 0 ? this.#keyPoint() : this.#local(event.clientX, event.clientY);
    if (point) this.#act(point);
  };

  #onKey = (event: KeyboardEvent) => {
    if (!this.interactive || !this.#model || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    this.#act(this.#keyPoint());
  };

  #onVisibility = () => {
    if (!document.hidden) {
      this.#last = 0;
      this.#schedule();
    }
  };

  #onMotionChange = () => {
    const reduced = this.#reduced;
    if (reduced === this.#wasReduced) return;
    if (this.#visible || !this.#model) this.#rebuild();
  };

  // ── Lifecycle ──

  connectedCallback(): void {
    super.connectedCallback();
    this.#surface = this.#findSurface();
    this.#surface.addEventListener('pointermove', this.#onMove as EventListener);
    this.#surface.addEventListener('pointerleave', this.#onLeave);
    this.addEventListener('pointerdown', this.#onDown);
    this.addEventListener('click', this.#onClick);
    this.addEventListener('keydown', this.#onKey);
    globalThis.addEventListener?.('pointerup', this.#onUp);
    globalThis.addEventListener?.('pointercancel', this.#onCancel);
    document.addEventListener('scroll', this.#onScroll, { capture: true, passive: true });
    document.addEventListener('visibilitychange', this.#onVisibility);
    this.#motionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.#motionQuery?.addEventListener?.('change', this.#onMotionChange);
    if (typeof MutationObserver !== 'undefined') {
      this.#motionAttr = new MutationObserver(this.#onMotionChange);
      this.#motionAttr.observe(document.documentElement, { attributes: true, attributeFilter: [MOTION_ATTRIBUTE] });
    }
    if (this.#svg) this.#observe();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#surface?.removeEventListener('pointermove', this.#onMove as EventListener);
    this.#surface?.removeEventListener('pointerleave', this.#onLeave);
    this.#surface = null;
    this.removeEventListener('pointerdown', this.#onDown);
    this.removeEventListener('click', this.#onClick);
    this.removeEventListener('keydown', this.#onKey);
    globalThis.removeEventListener?.('pointerup', this.#onUp);
    globalThis.removeEventListener?.('pointercancel', this.#onCancel);
    document.removeEventListener('scroll', this.#onScroll, { capture: true });
    document.removeEventListener('visibilitychange', this.#onVisibility);
    this.#motionQuery?.removeEventListener?.('change', this.#onMotionChange);
    this.#motionAttr?.disconnect();
    this.#intersection?.disconnect();
    this.#resize?.disconnect();
    this.#intersection = undefined;
    this.#resize = undefined;
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
  }

  firstUpdated(): void {
    this.#svg = this.renderRoot.querySelector('svg') ?? undefined;
    this.#observe();
    // Built at once, not when first seen, so a full-page capture or a print shows a drawing too.
    this.#rebuild();
  }

  updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (changed.has('interactive') || changed.has('pattern')) this.#syncRole();
    // The first update follows the first build, which already read both.
    if (this.#ready && (changed.has('pattern') || changed.has('seed'))) this.#rebuild();
    this.#ready = true;
  }

  /**
   * Where the pointer is read: the nearest section, else the parent — anything the field sits behind,
   * so the drawing answers a hand over the content in front of it. Pointer events over that content
   * bubble here; the field itself takes none unless it is interactive.
   */
  #findSurface(): Element {
    const section = this.closest('section');
    if (section) return section;
    if (this.parentElement) return this.parentElement;
    const root = this.getRootNode();
    return root instanceof ShadowRoot ? root.host : this;
  }

  #observe(): void {
    if (typeof IntersectionObserver !== 'undefined' && !this.#intersection) {
      this.#intersection = new IntersectionObserver(([entry]) => {
        this.#visible = entry.isIntersecting;
        this.toggleAttribute('data-paused', !this.#visible);
        if (!this.#visible) {
          cancelAnimationFrame(this.#frame);
          this.#frame = 0;
          this.#pointer = null;
          this.#last = 0;
          return;
        }
        if (!this.#model || this.#sizeChanged()) this.#rebuild();
        else this.#schedule();
      });
      this.#intersection.observe(this);
    }
    if (typeof ResizeObserver !== 'undefined' && !this.#resize) {
      this.#resize = new ResizeObserver(() => {
        if ((this.#visible || !this.#model) && this.#sizeChanged()) this.#rebuild();
      });
      this.#resize.observe(this);
    }
  }

  #syncRole(): void {
    if (this.interactive) {
      this.setAttribute('role', 'button');
      if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0');
      if (!this.hasAttribute('aria-label') || this.#ownLabel) {
        this.setAttribute('aria-label', (FIELD_PATTERNS[this.pattern] ?? network).label);
        this.#ownLabel = true;
      }
    } else {
      if (this.getAttribute('role') === 'button') this.removeAttribute('role');
      if (this.getAttribute('tabindex') === '0') this.removeAttribute('tabindex');
      if (this.#ownLabel) this.removeAttribute('aria-label');
      this.#ownLabel = false;
    }
  }

  // ── Drawing ──

  #sizeChanged(): boolean {
    const box = this.getBoundingClientRect();
    return box.width !== this.#width || box.height !== this.#height;
  }

  /** Lays the pattern out again for the field's size and seed, settles it, and draws it. */
  #rebuild(): void {
    const svg = this.#svg;
    if (!svg) return;
    const box = this.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.#width = box.width;
    this.#height = box.height;
    const reduced = this.#reduced;
    this.#wasReduced = reduced;
    const kind = FIELD_PATTERNS[this.pattern] ?? network;
    this.#kind = kind;
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const model = kind.build(box.width, box.height, { reduced, seed: this.seed ?? kind.defaultSeed });
    if (!reduced || kind.warmupReduced) for (let i = 0; i < kind.warmup; i++) kind.step(model, 1 / 60, null);
    this.#model = model;
    this.#view = kind.setup(svg, model, kit);
    kind.draw(model, this.#view);
    this.#last = 0;
    this.#schedule();
  }

  #redraw(): void {
    if (this.#model && this.#view) this.#kind.draw(this.#model, this.#view);
  }

  #schedule(): void {
    if (this.#reduced || this.#frame || !this.#visible || document.hidden || !this.isConnected) return;
    this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = (now: number) => {
    this.#frame = 0;
    const model = this.#model;
    if (!this.#visible || document.hidden || !model || !this.#view || this.#reduced) return;
    if (this.#last && now - this.#last < this.#kind.frameMs) return this.#schedule();
    const dt = this.#last ? Math.min(0.07, (now - this.#last) / 1000) : 0;
    this.#last = now;
    this.#kind.step(model, dt, this.#pointer);
    this.#kind.draw(model, this.#view);
    this.#schedule();
  };

  /** A point in the field's own pixels, or null when the client point is outside it. */
  #local(cx: number, cy: number): FieldPointer | null {
    const r = this.getBoundingClientRect();
    if (!r.width || !r.height || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
    return { x: ((cx - r.left) * this.#width) / r.width, y: ((cy - r.top) * this.#height) / r.height, strength: 1 };
  }

  #keyPoint(): FieldPointer {
    return { x: KEY_POINT.x * this.#width, y: KEY_POINT.y * this.#height, strength: 1 };
  }

  #act(point: FieldPointer): void {
    if (!this.#model) return;
    if (this.#kind.click(this.#model, point, this.#reduced) === false) return;
    this.#redraw();
  }

  render() {
    return html`<svg part="base" aria-hidden="true" preserveAspectRatio="none"></svg>`;
  }
}
