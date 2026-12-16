/**
 * What every `we-field` pattern shares: the hash and the generator that fix its layout, the shape of a
 * pattern, and the kit the host hands it to draw with.
 *
 * A pattern is a little simulation in the field's own pixels. The host owns everything around it —
 * sizing, the frame loop, pausing, the pointer, reduced motion — and a pattern only says how to lay
 * itself out for a size (`build`), what elements it draws with (`setup`), how it moves (`step`) and
 * how it looks now (`draw`).
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const smoothstep = (t: number) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};

/** `fract(43758.5453 · sin(127.1·n + 31))`: the hash every pattern takes its fixed layout from. */
export const hash = (n: number) => {
  const t = 43758.5453 * Math.sin(127.1 * n + 31);
  return t - Math.floor(t);
};

/** A linear congruential generator: the same seed gives the same run every time. */
export const lcg = (seed: number) => {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
};

/**
 * The hash, moved by a seed. At a pattern's own default seed it is the plain hash, so the default
 * drawing is the one the pattern was tuned with; any other seed slides every lookup by an irrational
 * step, so neighbouring seeds do not share values.
 */
export const seededHash = (seed: number, defaultSeed: number) => {
  const offset = (seed - defaultSeed) * 61.803398875;
  return offset ? (n: number) => hash(n + offset) : hash;
};

export interface Point {
  x: number;
  y: number;
}

export interface FieldPointer extends Point {
  strength: number;
}

/**
 * How dark a stroke is, and how much of the theme's accent is in it. `tone` is the share of ink over
 * whatever is behind the field (0 is invisible, 1 is the full colour); `accent` is how much of that
 * colour is the accent rather than the ink.
 */
export interface Ink {
  tone: number;
  accent?: number;
}

/** What the host hands a pattern to make its elements with. */
export interface FieldKit {
  /** An SVG element with these attributes, appended to `parent` when one is given. */
  el(name: string, attrs?: Record<string, string | number>, parent?: Element): SVGElement;
  /** A CSS colour for an ink: the field's `color`, or the theme's accent, faded toward transparent. */
  paint(ink: Ink): string;
  /** The colour a shape is filled with to stand clear of what it overlaps. */
  paper: string;
  /** A document-unique id, for a gradient a pattern defines. */
  id(prefix: string): string;
}

export interface BuildContext {
  reduced: boolean;
  seed: number;
}

/**
 * One kind of field. Method syntax on purpose: it lets each pattern keep its own model and view types
 * and still sit in one registry.
 */
export interface FieldPattern<M, V> {
  /** What a click or a press does, said to somebody who cannot see it — the field's label when interactive. */
  label: string;
  /** The seed the pattern was tuned with; the drawing at this seed is the reference one. */
  defaultSeed: number;
  /** Steps at most this often. */
  frameMs: number;
  /** Steps run before the first frame, so the field opens settled rather than starting from nothing. */
  warmup: number;
  /** Warm up under reduced motion too: the one still frame should look like the moving one. */
  warmupReduced?: boolean;
  /** Recompute the pointer from its last position on scroll (the field moves under a resting hand). */
  scrollTracksPointer?: boolean;
  build(W: number, H: number, ctx: BuildContext): M;
  setup(svg: SVGSVGElement, model: M, kit: FieldKit): V;
  step(model: M, dt: number, pointer: FieldPointer | null): void;
  draw(model: M, view: V): void;
  /** Returns false when the click did nothing, so there is nothing to redraw. */
  click(model: M, point: FieldPointer, reduced: boolean): boolean | void;
  /** Under reduced motion there is no loop: a pointer move answers with this and one frame. */
  hover?(model: M, pointer: FieldPointer): void;
  /** Pointer down on the field; true to take the pointer for a drag. */
  grab?(model: M, point: FieldPointer, event: PointerEvent): boolean;
  /** Every move while the field has the pointer, before the next step reads it. */
  onPointerMove?(model: M, point: FieldPointer | null, event: PointerEvent, reduced: boolean): void;
  release?(model: M, event: PointerEvent | null): void;
  /** True while something is held, so the pointer is kept when it leaves and followed on touch. */
  dragging?(model: M): boolean;
}

/** Path data numbers, rounded to a tenth of a pixel. */
export const f1 = (n: number) => n.toFixed(1);

/** The attributes a hairline stroke shares: no fill, and the same width at any scale. */
export const HAIRLINE = {
  fill: 'none',
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
  'vector-effect': 'non-scaling-stroke',
} as const;

/** Sets a paint as a style, which unlike a presentation attribute may hold `var()` and `color-mix()`. */
export function setPaint(node: Element, property: 'stroke' | 'fill' | 'stop-color', paint: string): void {
  const style = node.getAttribute('style') ?? '';
  const rest = style
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith(`${property}:`));
  rest.push(`${property}: ${paint}`);
  node.setAttribute('style', rest.join('; '));
}
