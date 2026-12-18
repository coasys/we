import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** The proportion of a sheet of A-series paper, and of an index card cut from one: 1 : √2. */
export const DIN_RATIO = '1 / 1.4142';

export interface CardFaceOptions {
  /** The middle of the card, face up: a picture, words, a player, a mark. Laid over the whole face. */
  face: SchemaNode;
  /**
   * When the card lies face down: an expression, or `true`. The face is not drawn at all then (not
   * hidden — absent), so what it shows cannot be read out of the page; `back` takes its place.
   */
  faceDown?: SchemaProp;
  /** The middle of a card lying face down. Default: nothing on the back's ground. */
  back?: SchemaNode;

  /** The top corners: each on a square of paper with a rule on its two inner sides, so it reads over a photo. */
  topLeft?: SchemaNode;
  topRight?: SchemaNode;
  /** Draw the top-left corner, square and all, only while this holds: a state worth a mark only when unusual. */
  topLeftWhen?: SchemaProp;
  /** Draw the top-right corner only while this holds. */
  topRightWhen?: SchemaProp;
  /** The bottom corners: set in from the edges, sized in the card's width — a seal, a stamp. */
  bottomLeft?: SchemaNode;
  bottomRight?: SchemaNode;
  /** How wide the bottom-left slot is, in the card's width. Default `12.5cqw`. */
  bottomLeftWidth?: string;
  /** How wide the bottom-right slot is, in the card's width. Default `25cqw`, a quarter: a stamp. */
  bottomRightWidth?: string;
  /** How far the bottom slots sit in from the edges. Default `6.25cqw`. */
  inset?: string;

  /** A rule across the top edge, like an index card's header: an expression, or `true`. */
  unread?: SchemaProp;
  /** The header rule's colour. Default `accent`. */
  unreadColor?: string;
  /** The header rule's thickness. Default `5px`; the corner squares sit below it. */
  unreadWidth?: string;

  /** Width to height. Default {@link DIN_RATIO}. */
  ratio?: string;
  /** The card's ground. Default `surface`. */
  paper?: string;
  /** The ground of a card lying face down. Default `surface-sunken`. */
  backPaper?: string;
  /** The border and the corner rules. Default `text`. */
  ink?: string;
  /** The border's thickness. Default `2px`. */
  borderWidth?: string;
  /**
   * How much colour is left in it, 0–1, as an expression or a number: a card left unkept fades.
   * Unset, the card is drawn as it is.
   */
  saturation?: SchemaProp;
  /**
   * Drawn small inside another card, as a stamp: no top corners and no header rule, and a border
   * that thins with the card. Default `false`.
   */
  mini?: boolean;
  /** How wide the card is. Default `100%` of what it is placed in. */
  width?: string;
  /** What the card is, read out: its title. Unset, the card's contents speak for it. */
  label?: SchemaProp;
}

const when = (condition: SchemaProp | undefined, then: SchemaNode, otherwise?: SchemaNode): SchemaNode =>
  condition === undefined || condition === true
    ? then
    : { type: '$if', props: { condition, then, ...(otherwise ? { else: otherwise } : {}) } };

/** Fill the card, behind or in front of what comes after it. */
const LAYER = { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0' } as const;

/**
 * An index card: a fixed proportion (A-series by default), square corners, an inked border, and
 * four corners that each do one job — so a deck of cards reads at a glance, each saying the same
 * thing in the same place.
 *
 * ## Sized in its own width
 *
 * The card is the box container units measure (`containerUnits`), so everything in it can be sized
 * in `cqw`: the bottom slots, the face's type, a stamp's perforation. A copy of a card drawn a
 * quarter the size inside another — a stamp — then lays itself out by the same rule, and so does the
 * stamp inside that one. Give it a width from outside (a grid track, `width`): its width cannot
 * depend on what is inside it.
 *
 * ## Face down
 *
 * A card lying face down draws `back` on `backPaper` instead of its face. The face is left out
 * rather than hidden, so a locked or withdrawn card cannot be read from the page. The top corners
 * stay — what a card holds can show when what it says does not — and the bottom ones are the
 * caller's to keep or drop.
 *
 * ## Corners
 *
 * Top corners sit on a square of the card's paper, ruled on their inner sides; pass the glyph only.
 * Bottom corners are slots of a set width, set in from the edges; pass a seal or a {@link stampFrame}.
 */
export function cardFace(opts: CardFaceOptions): SchemaNode {
  const ink = opts.ink ?? 'text';
  const paper = opts.paper ?? 'surface';
  const backPaper = opts.backPaper ?? 'surface-sunken';
  const inset = opts.inset ?? '6.25cqw';
  const rule = opts.unreadWidth ?? '5px';
  const mini = opts.mini ?? false;

  const square = (corner: 'left' | 'right', child: SchemaNode, top: string, ground: string): SchemaNode => ({
    type: 'Row',
    props: {
      position: 'absolute',
      top,
      [corner]: '0',
      p: '0.3rem',
      bg: ground,
      ax: 'center',
      ay: 'center',
      pointerEvents: 'none',
      zIndex: '1',
      borderBottom: `1.5px solid`,
      [corner === 'left' ? 'borderRight' : 'borderLeft']: `1.5px solid`,
      borderColor: ink,
    },
    children: [child],
  });

  // The squares sit below the header rule when there is one, and take the back's ground face down.
  const squares = (ground: string): SchemaNode[] => {
    if (mini) return [];
    const at = (top: string) =>
      [
        opts.topLeft ? when(opts.topLeftWhen, square('left', opts.topLeft, top, ground)) : null,
        opts.topRight ? when(opts.topRightWhen, square('right', opts.topRight, top, ground)) : null,
      ].filter((n): n is SchemaNode => n !== null);
    if (opts.unread === undefined) return at('0');
    if (opts.unread === true) return at(rule);
    return [
      {
        type: '$if',
        props: {
          condition: opts.unread,
          then: { type: 'Column', props: { display: 'contents' }, children: at(rule) },
          else: { type: 'Column', props: { display: 'contents' }, children: at('0') },
        },
      },
    ];
  };

  const slot = (side: 'left' | 'right', child: SchemaNode, width: string): SchemaNode => ({
    type: 'Column',
    props: { position: 'absolute', bottom: inset, [side]: inset, width, zIndex: '1' },
    children: [child],
  });

  const header: SchemaNode[] =
    mini || opts.unread === undefined
      ? []
      : [
          when(opts.unread, {
            type: 'Column',
            props: {
              position: 'absolute',
              top: '0',
              left: '0',
              right: '0',
              height: rule,
              bg: opts.unreadColor ?? 'accent',
              zIndex: '2',
            },
          }),
        ];

  const faceUp: SchemaNode = {
    type: 'Column',
    props: { ...LAYER, bg: paper },
    children: [opts.face],
  };
  const faceDown: SchemaNode = {
    type: 'Column',
    props: { ...LAYER, bg: backPaper, ax: 'center', ay: 'center' },
    children: opts.back ? [opts.back] : [],
  };

  const middle =
    opts.faceDown === undefined
      ? [faceUp, ...squares(paper)]
      : opts.faceDown === true
        ? [faceDown, ...squares(backPaper)]
        : [
            {
              type: '$if',
              props: {
                condition: opts.faceDown,
                then: { type: 'Column', props: { display: 'contents' }, children: [faceDown, ...squares(backPaper)] },
                else: { type: 'Column', props: { display: 'contents' }, children: [faceUp, ...squares(paper)] },
              },
            } as SchemaNode,
          ];

  return {
    type: 'Column',
    props: {
      position: 'relative',
      width: opts.width ?? '100%',
      aspectRatio: opts.ratio ?? DIN_RATIO,
      containerUnits: true,
      overflow: 'hidden',
      bg: paper,
      border: `${mini ? 'max(0.5px, 0.6cqw)' : (opts.borderWidth ?? '2px')} solid`,
      borderColor: ink,
      ...(opts.saturation !== undefined
        ? {
            filter:
              typeof opts.saturation === 'number'
                ? `saturate(${opts.saturation})`
                : { $: `'saturate(' + ${exprOf(opts.saturation)} + ')'` },
          }
        : {}),
      ...(opts.label !== undefined ? { role: 'img', 'aria-label': opts.label } : {}),
    },
    children: [
      ...middle,
      ...header,
      ...(opts.bottomLeft ? [slot('left', opts.bottomLeft, opts.bottomLeftWidth ?? '12.5cqw')] : []),
      ...(opts.bottomRight ? [slot('right', opts.bottomRight, opts.bottomRightWidth ?? '25cqw')] : []),
    ],
  };
}

/** The text of an expression prop, so it can be wrapped in a larger one. */
function exprOf(prop: SchemaProp): string {
  if (prop && typeof prop === 'object' && '$' in prop && typeof prop.$ === 'string') return `(${prop.$})`;
  return JSON.stringify(prop);
}

/**
 * The outline of a sheet with a perforated edge: a rectangle `w` by `h` whose every edge is notched
 * with half-holes of radius `r`, one every `pitch` or a little less so a hole falls on each corner.
 * Drawn clockwise as one path, each notch an arc bulging inward.
 */
export function perforatedOutline(w: number, h: number, pitch: number, r: number): string {
  const n = (length: number) => Math.max(1, Math.round(length / pitch));
  const f = (v: number) => +v.toFixed(2);
  const across = n(w);
  const down = n(h);
  const notch = (x: number, y: number) => `A${r} ${r} 0 0 0 ${f(x)} ${f(y)}`;
  let d = `M${r} 0`;
  for (let k = 1; k < across; k++) d += ` L${f((k * w) / across - r)} 0 ${notch((k * w) / across + r, 0)}`;
  d += ` L${f(w - r)} 0 ${notch(w, r)}`;
  for (let k = 1; k < down; k++) d += ` L${w} ${f((k * h) / down - r)} ${notch(w, (k * h) / down + r)}`;
  d += ` L${w} ${f(h - r)} ${notch(w - r, h)}`;
  for (let k = across - 1; k > 0; k--) d += ` L${f((k * w) / across + r)} ${h} ${notch((k * w) / across - r, h)}`;
  d += ` L${r} ${h} ${notch(0, h - r)}`;
  for (let k = down - 1; k > 0; k--) d += ` L0 ${f((k * h) / down + r)} ${notch(0, (k * h) / down - r)}`;
  d += ` L0 ${r} ${notch(r, 0)} Z`;
  return d;
}

export interface StampFrameOptions {
  /** The stamp's paper. Default `surface`. */
  paper?: string;
  /** The frame's margin round what it holds, in the host card's width. Default `0.8cqw`. */
  margin?: string;
  /** What it shows, read out. Unset, it is decoration. */
  label?: SchemaProp;
}

// A DIN card a quarter the width of its host, in a frame 0.8 of the host's cqw wide: drawn in tenths
// of the host's cqw, so the holes are 1.6cqw apart and 0.3cqw across, as on a sheet of stamps.
const STAMP_W = 250;
const STAMP_H = Math.round((STAMP_W - 16) * 1.4142 + 16);
const STAMP_EDGE = perforatedOutline(STAMP_W, STAMP_H, 16, 3);

/**
 * A stamp: whatever it holds — usually a card drawn small — in a frame of paper with a perforated
 * edge and a faint shadow, as torn from a sheet.
 *
 * Meant for a card's bottom-right slot, which is a quarter of the card's width: the frame's margin
 * is in the host card's `cqw`, so a stamp within a stamp is framed by the same rule at its own size.
 * The perforation is drawn for a DIN card in that slot; a stamp of another shape still reads as one.
 */
export function stampFrame(child: SchemaNode, opts: StampFrameOptions = {}): SchemaNode {
  return {
    type: 'Column',
    props: {
      position: 'relative',
      width: '100%',
      p: opts.margin ?? '0.8cqw',
      filter: 'drop-shadow(0 0.5px 0.6px rgb(0 0 0 / 0.22))',
      ...(opts.label !== undefined ? { role: 'img', 'aria-label': opts.label } : {}),
    },
    children: [
      {
        type: 'we-shape',
        props: {
          ...LAYER,
          viewBox: `0 0 ${STAMP_W} ${STAMP_H}`,
          fit: 'stretch',
          marks: [{ d: STAMP_EDGE, fill: opts.paper ?? 'surface' }],
        },
      },
      { type: 'Column', props: { position: 'relative' }, children: [child] },
    ],
  };
}
