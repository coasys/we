import type { DesignSystemProps } from '@we/design-types';
import { colorValueCss } from '@we/design-utils';
import { SIZE_ALIASES } from '@we/tokens';
import { css, html, type PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';

import { DesignSystemElement } from '../shared/design-system-element';
import { sizeLength } from '../shared/sizeStep';
import sharedStyles from '../shared/styles';
import type { IconSize } from '../types';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * One thing a shape draws: a path, a circle or a rectangle, in the shape's own coordinates.
 *
 * Which it is follows from what it carries — `r` makes a circle, `width` and `height` a rectangle,
 * and otherwise `d` is a path. Colours are what every colour prop takes: a role (`text`, `accent`), a
 * scale position (`blue-500`) or CSS. Unset, a mark is filled with the shape's `color`.
 */
export interface ShapeMark {
  /** Path data, as SVG writes it: `M10 10 L90 90 Z`. Only path commands and numbers are kept. */
  d?: string;
  /** A circle's centre and radius. */
  cx?: number;
  cy?: number;
  r?: number;
  /** A rectangle's corner, size and corner radius. */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rx?: number;
  /** The fill: a colour, or `none`. Defaults to the shape's `color` when there is no stroke, else `none`. */
  fill?: string;
  /** The outline's colour. None unless given. */
  stroke?: string;
  /** The outline's width, in the shape's own units. Default 1. */
  strokeWidth?: number;
  /** 0 to 1. */
  opacity?: number;
  /** How a path with holes is filled: `evenodd` punches the inner rings out (a letter's counter). */
  fillRule?: 'nonzero' | 'evenodd';
  /** How open line ends are drawn. */
  cap?: 'butt' | 'round' | 'square';
  /** How line corners are drawn. */
  join?: 'miter' | 'round' | 'bevel';
  /** A dash pattern, as SVG writes it: `4 2`. */
  dash?: string;
}

/** Four numbers: `minX minY width height`. */
const VIEW_BOX = /^\s*-?[\d.]+[\s,]+-?[\d.]+[\s,]+[\d.]+[\s,]+[\d.]+\s*$/;

/** Path data is only commands, numbers and separators: anything else is dropped rather than drawn. */
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+-]*$/;

/** A number a template may have given as a string, or nothing. */
const num = (value: unknown): number | undefined => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/** A colour prop as CSS: `none` kept, anything else resolved the way every DS colour is. */
const paint = (value: string | undefined): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  return value === 'none' ? 'none' : colorValueCss(value, '');
};

/** What kind of SVG element a mark is drawn as, or `null` for one that draws nothing. */
export function markKind(mark: ShapeMark): 'circle' | 'rect' | 'path' | null {
  if (!mark || typeof mark !== 'object') return null;
  if (num(mark.r) !== undefined) return 'circle';
  if (num(mark.width) !== undefined && num(mark.height) !== undefined) return 'rect';
  if (typeof mark.d === 'string' && mark.d.trim() && PATH_DATA.test(mark.d)) return 'path';
  return null;
}

/*
  No colour of its own: the shape's colour is what it inherits unless `color` or a theme gives one, so
  a mark written `currentColor` takes the words around it. A mark with no fill and no stroke is still
  drawn in `text` (UNFILLED), as it always was.
*/
const DEFAULT_PROPS: Partial<DesignSystemProps> = { display: 'block' };

/** An unfilled mark's colour: the shape's `color`, its size's or its theme's, else `text`. */
const UNFILLED = 'var(--we-shape-color, var(--we-shape-sized-text, var(--we-theme-shape-text, var(--we-role-text))))';

/**
 * Whether the shape is given a box, so is a drawing and not a glyph: a width or a height, a
 * proportion, a share of a row that grows, or edges it is stretched between (a layer laid over its parent).
 */
function hasBox(p: Partial<DesignSystemProps>): boolean {
  const set = (v: unknown) => v !== undefined && v !== null && v !== '';
  // `flex: 'none'` (or `0`) only keeps a glyph from shrinking; a share that grows is a box.
  const grows = (v: unknown) => set(v) && !/^(none|0)(\s|$)/.test(String(v).trim());
  return (
    set(p.width) ||
    set(p.height) ||
    set(p.aspectRatio) ||
    grows(p.flex) ||
    (set(p.left) && set(p.right)) ||
    (set(p.top) && set(p.bottom))
  );
}

const styles = css`
  :host {
    line-height: 0;
    --we-shape-size: var(--we-context-icon-size, var(--we-size-md));
  }

  /* Given neither a width nor a height, a shape is a glyph: the size its container publishes for an
     icon, as we-icon is, or its own size. */
  :host([data-unsized]) {
    width: var(--we-shape-size);
    height: var(--we-shape-size);
  }

  svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
  }
`;

/**
 * A drawing made of paths, circles and rectangles: a mark, a wordmark, a badge, a divider's
 * ornament — drawn rather than imported as a picture, so it takes the theme's colours and scales
 * with its box.
 *
 * ## Coordinates
 *
 * `viewBox` sets the drawing's own coordinates (default `0 0 100 100`), and the drawing scales to
 * whatever box the element is given — `width`, `height` or `aspectRatio` as on any element. Given
 * neither a width nor a height it is a glyph, sized as `we-icon` is: `size` (a name, a step, `text`
 * for the size of the words around it, or a length), else the icon size its container publishes. `fit`
 * says what happens when the box is a different shape: `contain` (default) keeps the drawing whole
 * and centred, `cover` fills the box and crops, `stretch` distorts it to fit.
 *
 * ## Colour
 *
 * Each mark's `fill` and `stroke` take a role, a scale position or CSS. A mark with neither is
 * filled with the element's `color` (default `text`), so `color` and `tone` recolour a one-colour
 * mark the way they recolour text. A mark written `currentColor` takes the shape's `color` where it
 * has one, and otherwise the colour of the words around it.
 *
 * ## Marks from data
 *
 * `marks` is a list a template may build with an expression — a seal chosen by a hash, a gauge's
 * arc picked from a table — but nothing in it computes geometry: the paths are written out, and
 * this draws them. A mark that is not a path, circle or rectangle is left out, and path data
 * carrying anything but commands and numbers is refused.
 *
 * ## Meaning
 *
 * With a `label` the drawing is an image with that name; without one it is decoration and hidden
 * from assistive technology.
 */
@customElement('we-shape')
export default class Shape extends DesignSystemElement {
  static styles = [sharedStyles, styles];

  /** The drawing's own coordinates: `minX minY width height`. Default `0 0 100 100`. */
  @property({ attribute: 'view-box' }) viewBox = '0 0 100 100';

  /** What it draws, in order: later marks paint over earlier ones. See {@link ShapeMark}. */
  @property({ type: Array }) marks: ShapeMark[] = [];

  /** When the box is another shape than the drawing: `contain` (default), `cover` or `stretch`. */
  @property({ reflect: true }) fit: 'contain' | 'cover' | 'stretch' = 'contain';

  /** What the drawing shows, read out to somebody who cannot see it. Unset, it is decoration. */
  @property() label = '';

  /**
   * How big it is where it has neither a width nor a height: a name (`xs`…`xxl`), a step of the size
   * scale (`450`), `text` for the size of the words around it, or a CSS length. Unset, the icon size
   * its container publishes.
   */
  @property({ type: String, reflect: true }) size: IconSize = '';

  static getDefaultProps() {
    return DEFAULT_PROPS;
  }

  #svg?: SVGSVGElement;

  protected firstUpdated(): void {
    this.#svg = this.renderRoot.querySelector('svg') ?? undefined;
    this.#draw();
  }

  protected willUpdate(changed: PropertyValues<this>): void {
    super.willUpdate(changed);
    this.toggleAttribute('data-unsized', !hasBox(this as unknown as Partial<DesignSystemProps>));
    if (changed.has('size')) {
      const named = this.size && this.size in SIZE_ALIASES ? `var(--we-size-${this.size})` : null;
      const length = named ?? sizeLength(this.size, SIZE_ALIASES);
      if (length) this.style.setProperty('--we-shape-size', length);
      else this.style.removeProperty('--we-shape-size');
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    if (changed.has('marks') || changed.has('viewBox') || changed.has('fit') || changed.has('label')) this.#draw();
  }

  #draw(): void {
    const svg = this.#svg;
    if (!svg) return;
    svg.setAttribute('viewBox', VIEW_BOX.test(this.viewBox) ? this.viewBox : '0 0 100 100');
    svg.setAttribute(
      'preserveAspectRatio',
      this.fit === 'stretch' ? 'none' : this.fit === 'cover' ? 'xMidYMid slice' : 'xMidYMid meet',
    );
    if (this.label) {
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', this.label);
      svg.removeAttribute('aria-hidden');
    } else {
      svg.removeAttribute('role');
      svg.removeAttribute('aria-label');
      svg.setAttribute('aria-hidden', 'true');
    }
    svg.replaceChildren(...(Array.isArray(this.marks) ? this.marks : []).flatMap((mark) => this.#element(mark)));
  }

  #element(mark: ShapeMark): SVGElement[] {
    const kind = markKind(mark);
    if (!kind) return [];
    const el = document.createElementNS(SVG_NS, kind);
    const set = (name: string, value: string | number | undefined) => {
      if (value !== undefined) el.setAttribute(name, String(value));
    };
    if (kind === 'circle') {
      set('cx', num(mark.cx) ?? 0);
      set('cy', num(mark.cy) ?? 0);
      set('r', num(mark.r));
    } else if (kind === 'rect') {
      set('x', num(mark.x) ?? 0);
      set('y', num(mark.y) ?? 0);
      set('width', num(mark.width));
      set('height', num(mark.height));
      set('rx', num(mark.rx));
    } else {
      set('d', mark.d);
    }
    const stroke = paint(mark.stroke);
    const fill = paint(mark.fill) ?? (stroke ? 'none' : UNFILLED);
    set('fill', fill);
    if (stroke) {
      set('stroke', stroke);
      set('stroke-width', num(mark.strokeWidth) ?? 1);
      if (mark.cap) set('stroke-linecap', mark.cap);
      if (mark.join) set('stroke-linejoin', mark.join);
      if (typeof mark.dash === 'string' && /^[\d.\s,]+$/.test(mark.dash)) set('stroke-dasharray', mark.dash);
    }
    if (mark.fillRule === 'evenodd' || mark.fillRule === 'nonzero') set('fill-rule', mark.fillRule);
    const opacity = num(mark.opacity);
    if (opacity !== undefined) set('opacity', Math.min(1, Math.max(0, opacity)));
    return [el];
  }

  render() {
    return html`<svg part="base"></svg>`;
  }
}
