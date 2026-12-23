import type { SchemaNode } from '@we/schema-shared';

import { KIND_COLOURS } from './themes.ts';

export type Mode = 'light' | 'dark';

/**
 * Orbs and ribbons: Glow's language from the dev.coasys.id hero, drawn from `we-shape` marks.
 *
 * A space is an orb: a disc holding a tiny preview of its canvas, ringed in mint and two more
 * colours (pastels in dark; teal and rust in light). A line that means "inside" is a ribbon of three
 * thin stripes in the ring colours, curving like the hero's arch. All marks are placed in window
 * pixels, so one `we-shape` the size of the window draws every orb, glow and ribbon of a screen.
 */

export interface Mark {
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rx?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
  dash?: string;
  cap?: 'round';
}

/** Mint first, then the two ring colours. */
export const RING: Record<Mode, [string, string, string]> = {
  dark: ['#86f3b4', '#d9a8ff', '#93b8ff'],
  light: ['#4fd6a0', '#0f6b8f', '#a0461a'],
};

/** A canvas in miniature: cards in normalised units (about ±40) and which pairs a line joins. */
const PREVIEWS: Record<
  string,
  { cards: Array<[number, number, number, number, 'topic' | 'question' | 'action']>; lines: Array<[number, number]> }
> = {
  coasys: {
    cards: [
      [-26, -22, 24, 14, 'topic'],
      [6, -8, 24, 14, 'question'],
      [-20, 12, 24, 14, 'action'],
    ],
    lines: [
      [0, 1],
      [0, 2],
    ],
  },
  riverside: {
    cards: [
      [-30, -24, 24, 14, 'topic'],
      [4, -26, 24, 14, 'topic'],
      [-24, 4, 24, 14, 'question'],
      [8, 8, 24, 14, 'action'],
    ],
    lines: [
      [0, 2],
      [1, 3],
      [0, 1],
    ],
  },
  october: {
    cards: [
      [-34, -30, 26, 15, 'topic'],
      [2, -34, 28, 15, 'topic'],
      [-32, -6, 26, 15, 'question'],
      [4, -10, 28, 15, 'question'],
      [-30, 18, 28, 15, 'action'],
      [8, 16, 26, 15, 'action'],
    ],
    lines: [
      [0, 2],
      [1, 3],
      [2, 4],
      [3, 5],
      [0, 1],
    ],
  },
  garden: {
    cards: [
      [-26, -20, 24, 14, 'topic'],
      [4, -4, 26, 14, 'action'],
      [-22, 14, 22, 12, 'question'],
    ],
    lines: [
      [0, 1],
      [0, 2],
    ],
  },
  workshop: {
    cards: [
      [-24, -16, 24, 14, 'action'],
      [2, 4, 24, 14, 'topic'],
    ],
    lines: [[0, 1]],
  },
};

export interface OrbOptions {
  cx: number;
  cy: number;
  r: number;
  mode: Mode;
  /** Which miniature the disc holds. */
  preview?: keyof typeof PREVIEWS;
  /** The space asked about: a stronger glow, a clearer preview, a solid ring around it. */
  selected?: boolean;
  /** A subtle dashed outer ring, saying "this opens". */
  openable?: boolean;
  /** A dashed, empty orb: somewhere to add a space. */
  empty?: boolean;
  /** No glow, a fainter orb. */
  faded?: boolean;
  /** Leave the miniature out: the disc is drawn by something else (the opening screen's real canvas). */
  bare?: boolean;
  /** How far the rings stand off the disc, as a multiple of the usual gaps: they widen as an orb grows into its space. */
  ringScale?: number;
}

/** The marks of one orb: glow, disc, preview, rings. Draw later than the ribbons that flow into it. */
export function orbMarks(o: OrbOptions): Mark[] {
  const { cx, cy, r, mode } = o;
  const [mint, ring2, ring3] = RING[mode];
  const marks: Mark[] = [];
  if (o.empty) {
    return [
      { cx, cy, r, fill: 'page', stroke: 'text-muted', strokeWidth: 1.5, dash: '5 5' },
      {
        d: `M${cx - 9} ${cy} H${cx + 9} M${cx} ${cy - 9} V${cy + 9}`,
        stroke: 'text-muted',
        strokeWidth: 2,
        cap: 'round',
      },
    ];
  }
  // The glow: stacked translucent discs, so it falls off softly without a blur.
  const glow = o.selected ? 0.11 : 0.05;
  for (const k of [2.6, 2.2, 1.85, 1.55, 1.3]) {
    marks.push({ cx, cy, r: r * k, fill: mint, opacity: glow * (o.faded ? 0.4 : 1) * (mode === 'light' ? 0.7 : 1) });
  }
  marks.push({ cx, cy, r, fill: 'surface' });

  const preview = o.bare ? undefined : PREVIEWS[o.preview ?? 'riverside'];
  if (preview) {
    const s = r / 60;
    const kind = KIND_COLOURS[mode];
    const at = (x: number, y: number): [number, number] => [cx + x * s, cy + y * s];
    const centreOf = (i: number): [number, number] => {
      const [x, y, w, h] = preview.cards[i];
      return at(x + w / 2, y + h / 2);
    };
    for (const [a, b] of preview.lines) {
      const [ax, ay] = centreOf(a);
      const [bx, by] = centreOf(b);
      marks.push({
        d: `M${ax} ${ay} L${bx} ${by}`,
        stroke: 'border-strong',
        strokeWidth: o.selected ? 1.4 : 1,
        opacity: o.faded ? 0.5 : 1,
      });
    }
    for (const [x, y, w, h, k] of preview.cards) {
      const [px, py] = at(x, y);
      marks.push({
        x: px,
        y: py,
        width: w * s,
        height: h * s,
        rx: 3 * s,
        fill: 'surface-raised',
        stroke: kind[k],
        strokeWidth: o.selected ? 1.6 : 1.1,
        opacity: o.faded ? 0.6 : 1,
      });
      if (o.selected) {
        // The selected canvas reads clearer: a title line in each card.
        marks.push({
          d: `M${px + 4 * s} ${py + (h / 2) * s} h${(w - 10) * s}`,
          stroke: 'text-muted',
          strokeWidth: 1.4,
          cap: 'round',
        });
      }
    }
  }

  const f = o.faded ? 0.55 : 1;
  marks.push({ cx, cy, r, stroke: mint, strokeWidth: o.selected ? 4 : 3, opacity: f });
  const k = o.ringScale ?? 1;
  marks.push({ cx, cy, r: r + 7 * k, stroke: ring2, strokeWidth: o.selected ? 2.4 : 2, opacity: 0.9 * f });
  marks.push({ cx, cy, r: r + 13 * k, stroke: ring3, strokeWidth: o.selected ? 1.8 : 1.4, opacity: 0.75 * f });
  if (o.selected) marks.push({ cx, cy, r: r + 21 * k, stroke: mint, strokeWidth: 2 });
  else if (o.openable)
    marks.push({ cx, cy, r: r + 20, stroke: 'border-strong', strokeWidth: 1, dash: '2 6', opacity: 0.8 * f });
  return marks;
}

/** A vertical-tangent curve, like the arch: out of `a` downward and into `b` from above. */
export const arch = (ax: number, ay: number, bx: number, by: number): string => {
  const mid = (ay + by) / 2;
  return `M${ax} ${ay} C${ax} ${mid} ${bx} ${mid} ${bx} ${by}`;
};

/** A ribbon: three thin parallel stripes in the ring colours along one curve. */
export interface Node {
  x: number;
  y: number;
  r: number;
}

/**
 * A link between two orbs, leaving and entering along the line between their centres and bowed to
 * one side, so a network's lines curve in every direction. "Inside" is a ribbon of three stripes in
 * the ring colours; "joined" is two thin ones.
 */
export function link(mode: Mode, a: Node, b: Node, bow: number, kind: 'inside' | 'joined' = 'inside'): Mark[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const sx = a.x + ux * (a.r + 18);
  const sy = a.y + uy * (a.r + 18);
  const ex = b.x - ux * (b.r + 18);
  const ey = b.y - uy * (b.r + 18);
  const span = Math.hypot(ex - sx, ey - sy);
  const stripes: Array<[string, number, number]> =
    kind === 'inside'
      ? RING[mode].map((c, i): [string, number, number] => [c, (i - 1) * 6, 2])
      : [
          [RING[mode][1], -2.5, 1.4],
          [RING[mode][2], 2.5, 1.4],
        ];
  return stripes.map(([colour, o, width], i) => {
    const x1 = sx + nx * o;
    const y1 = sy + ny * o;
    const x2 = ex + nx * o;
    const y2 = ey + ny * o;
    const k = bow * span;
    const c1x = x1 + ux * span * 0.33 + nx * k;
    const c1y = y1 + uy * span * 0.33 + ny * k;
    const c2x = x2 - ux * span * 0.33 + nx * k;
    const c2y = y2 - uy * span * 0.33 + ny * k;
    return {
      d: `M${x1} ${y1} C${c1x} ${c1y} ${c2x} ${c2y} ${x2} ${y2}`,
      stroke: colour,
      strokeWidth: width,
      opacity: i === 0 || kind === 'joined' ? 1 : 0.85,
      cap: 'round' as const,
    };
  });
}

/** A `we-shape` the size of the window, holding every mark, as the layer under a screen's labels. */
export const drawing = (marks: Mark[], width = 1440, height = 900): SchemaNode => ({
  type: 'we-shape',
  props: {
    position: 'absolute',
    top: '0',
    left: '0',
    width: `${width}px`,
    height: `${height}px`,
    viewBox: `0 0 ${width} ${height}`,
    fit: 'stretch',
    marks: marks.map((m) => ({ fill: 'none', ...m })) as never,
  },
});

/** The small ringed orb for the app bar, 34px: the space this screen came out of. */
export function barOrb(mode: Mode, opacity = 1): SchemaNode {
  const [mint, ring2, ring3] = RING[mode];
  const kind = KIND_COLOURS[mode];
  return {
    type: 'we-shape',
    props: {
      width: '34px',
      height: '34px',
      flexShrink: 0,
      ...(opacity < 1 ? { styles: { opacity } } : {}),
      viewBox: '0 0 34 34',
      fit: 'stretch',
      marks: [
        { cx: 17, cy: 17, r: 8.5, fill: 'surface' },
        { x: 11.5, y: 12, width: 5.5, height: 4, rx: 1, fill: 'none', stroke: kind.topic, strokeWidth: 0.9 },
        { x: 17.5, y: 13.5, width: 5.5, height: 4, rx: 1, fill: 'none', stroke: kind.action, strokeWidth: 0.9 },
        { cx: 17, cy: 17, r: 8.5, fill: 'none', stroke: mint, strokeWidth: 2 },
        { cx: 17, cy: 17, r: 12, fill: 'none', stroke: ring2, strokeWidth: 1.2, opacity: 0.9 },
        { cx: 17, cy: 17, r: 15.5, fill: 'none', stroke: ring3, strokeWidth: 0.9, opacity: 0.75 },
      ] as never,
    },
  };
}
