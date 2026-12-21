/**
 * The small printed pieces every Field Notes page is made of: the micro kicker, the black bar, the
 * grey panel, the plate, the barcode, the stamp, the discipline mark, the read-link.
 *
 * Fragments, not components: each returns ordinary nodes, so a page written with them is still a
 * plain template a person can open and edit.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * A size that follows the width of the surface it is drawn in, between two bounds: the design's
 * `clamp(min, vw, max)`, measured against the surface (`cqi`) rather than the window, so it holds in
 * a docked panel or an editor preview as it does full screen.
 */
export const fl = (min: number, per: number, max: number) => `clamp(${min}px, ${per}cqi, ${max}px)`;

/**
 * A length that is a share of the surface's width, as the design's bare `vw` lengths are. Written as a
 * clamp between a phone's and the widest page's equivalent, since a spacing prop does not take a bare
 * container unit.
 */
export const cq = (per: number) => fl(+(per * 3.9).toFixed(1), per, +(per * 20.48).toFixed(1));

/** The gutter: every grid gap and stack. */
export const G = fl(12, 1.28, 25);
/** The height of the cover and the lead story beside it. */
export const TOP = fl(245, 21.1, 390);

/** Wide enough for the design's desktop columns. */
export const WIDE = "surface.tier == 'md' || surface.tier == 'lg'";
/** A grid's columns: the desktop's where the surface is wide, one column (or `narrow`) on a phone. */
export const cols = (wide: string, narrow = '1fr') => ({ $: `${WIDE} ? '${wide}' : '${narrow}'` });

/** The mono face, whichever the theme names. */
export const MONO_FACE = 'var(--we-font-mono)';

/** A plate printed in grey or in colour, chosen per record and the same on every render. */
export const tone = (record: string) => ({
  filter: { $: `hash(${record}.id, 2) == 0 ? 'grayscale(1) contrast(1.035)' : 'none'` },
  hoverProps: { filter: 'none' },
});
export const MONO_TONE = { filter: 'grayscale(1) contrast(1.035)', hoverProps: { filter: 'none' } };
export const COLOUR_TONE = { filter: 'none' };

/** Bind one value to a name for the nodes inside: a row of one, or none while it has not arrived. */
export const withValue = (expr: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: `[${expr}].filter(x, x)` }, as },
  children,
});

/** The id of the column every page is drawn in, under the masthead: the top of the page. */
export const TOP_ID = 'fn-top';

/**
 * Go to one of the journal's pages, opened at its top the way a turned page is: the surface keeps
 * its scroll across a navigation, so a link pressed low on the front page would otherwise open the
 * reader as far down. `to` is a path, or an expression `{ $ }` for one; `query` an expression for the
 * page's query, when it takes one; `at` the id of a place on that page to go on to from its top.
 */
export const goTo = (to: string | { $: string }, query?: string, at?: string): SchemaProp[] => [
  { $invoke: 'navigation.navigate', args: query ? [to, { $: `{ query: ${query} }` }] : [to] },
  { $invoke: 'viewState.scrollToId', args: [TOP_ID] },
  ...(at ? [{ $invoke: 'viewState.scrollToId', args: [at] }] : []),
];

/** Open a dispatch in the reader. */
export const openDispatch = (record: string, query = '') =>
  goTo('~/read', `{ id: ${record}.id${query ? `, ${query}` : ''} }`);

/**
 * Somewhere to press that looks like nothing: a whole card, a row. A bare button still sets its
 * contents in the control type style (Cond capitals here), so the page's own text style is put back:
 * reading copy inside a card stays in Georgia, a byline stays in its own case.
 */
export const pressable = (onClick: SchemaProp, child: SchemaNode, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick,
    width: '100%',
    display: 'block',
    alignSelf: 'start',
    textAlign: 'left',
    fontFamily: 'var(--we-font-family)',
    fontWeight: 'regular',
    letterSpacing: 'normal',
    textTransform: 'none',
    ...props,
  },
  children: [child],
});

/** The micro kicker: mono capitals, tight. */
export const micro = (children: unknown[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'overline', ...props },
  children: children as SchemaNode['children'],
});

/** A date, printed the way the journal prints one: `09 DEC 2026`, or `09 DEC` short. */
export const date = (value: string, short = false): SchemaNode => ({
  type: 'we-timestamp',
  props: {
    value: { $: value },
    locale: 'en-GB',
    day: '2-digit',
    month: 'short',
    ...(short ? {} : { year: 'numeric' }),
    timeZone: 'UTC',
  },
});

/** A headline in Press. */
export const headline = (
  children: unknown[],
  fontSize: string,
  props: Record<string, unknown> = {},
  tag = 'h2',
): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'heading-md', tag, fontSize, ...props },
  children: children as SchemaNode['children'],
});

/** Reading copy, in the body face (Georgia). */
export const copy = (children: unknown[], fontSize: string, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'body', tag: 'p', fontSize, ...props },
  children: children as SchemaNode['children'],
});

/** A read-link: Cond capitals and an arrow, underlined under the pointer. */
export const readLink = (label: string, onClick: SchemaProp, props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', onClick, alignSelf: 'start' },
  children: [
    {
      type: 'we-text',
      props: {
        variant: 'label',
        fontSize: fl(14, 1.18, 22),
        lineHeight: '1.2',
        hoverProps: { textDecoration: 'underline' },
        ...props,
      },
      children: [`${label} ↗`],
    },
  ],
});

/** The ink button: Cond capitals reversed out of a black slab, lighter under the pointer. */
export const inkButton = (label: string, onClick?: SchemaProp, size = '13px'): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', ...(onClick ? { onClick } : {}), alignSelf: 'start' },
  children: [
    {
      type: 'Row',
      props: {
        px: '200',
        py: '3px',
        r: '150',
        bg: 'surface-inverse',
        color: 'on-inverse',
        hoverProps: { bg: 'accent-hover' },
      },
      children: [
        { type: 'we-text', props: { variant: 'label', fontSize: size, lineHeight: '1.2' }, children: [label] },
      ],
    },
  ],
});

/** The black title bar on a panel, with something small at its end. */
export const blackbar = (
  title: unknown[],
  end: SchemaNode[] = [],
  props: Record<string, unknown> = {},
): SchemaNode => ({
  type: 'Row',
  props: {
    bg: 'surface-inverse',
    color: 'on-inverse',
    ax: 'between',
    ay: 'center',
    gap: '200',
    px: fl(10, 0.9, 18),
    py: fl(6, 0.64, 12),
    ...props,
  },
  children: [
    {
      type: 'we-text',
      props: {
        variant: 'heading-md',
        tag: 'h2',
        fontSize: fl(20, 1.8, 33),
        lineHeight: '1.1',
        letterSpacing: '-0.018em',
      },
      children: title as SchemaNode['children'],
    },
    ...end,
  ],
});

/** A grey panel with an ink edge. */
export const panel = (children: SchemaNode[], props: Record<string, unknown> = {}): SchemaNode => ({
  type: 'Column',
  props: { bg: 'surface', border: '1.4px solid border-strong', r: '300', overflow: 'hidden', ...props },
  children,
});

/** A plate: an image in a plate-grey box, cropped to fill it, with an optional stamp on it. */
export const photo = (
  src: string,
  props: Record<string, unknown> = {},
  image: Record<string, unknown> = {},
  stamp?: SchemaNode,
): SchemaNode => ({
  type: 'Column',
  props: { position: 'relative', overflow: 'hidden', bg: 'surface-sunken', width: '100%', ...props },
  children: [
    {
      type: 'we-image',
      props: {
        src: { $: src },
        alt: '',
        fit: 'cover',
        width: '100%',
        height: '100%',
        transition: 'filter 400 ease',
        ...image,
      },
    },
    ...(stamp ? [stamp] : []),
  ],
});

/** The small mono chip on a plate's corner. */
export const photoStamp = (children: unknown[], dark = false): SchemaNode => ({
  type: 'Row',
  props: {
    position: 'absolute',
    left: '10px',
    bottom: '10px',
    px: '5px',
    py: '3px',
    bg: dark ? 'rgba(24, 24, 24, 0.79)' : 'rgba(231, 231, 231, 0.85)',
    color: dark ? 'page' : 'text',
    pointerEvents: 'none',
  },
  children: [
    {
      type: 'we-text',
      props: { fontFamily: MONO_FACE, fontSize: '9px', lineHeight: '1.2', letterSpacing: '-0.03em' },
      children: children as SchemaNode['children'],
    },
  ],
});

/** A barcode, drawn from one repeating gradient: a 17px period of bars. */
export const barcode = (props: Record<string, unknown> = {}, ink = '#161616'): SchemaNode => ({
  type: 'Row',
  props: {
    width: '86px',
    height: '26px',
    flexShrink: '0',
    bgImage: `repeating-linear-gradient(90deg, ${ink} 0 2px, transparent 2px 4px, ${ink} 4px 5px, transparent 5px 9px, ${ink} 9px 12px, transparent 12px 13px, ${ink} 13px 14px, transparent 14px 17px)`,
    bgFit: 'contain',
    ...props,
  },
});

const STAMPS = [
  [
    [5, 2],
    [12, 2],
    [2, 5],
    [8, 5],
    [14, 5],
    [4, 8],
    [11, 8],
    [16, 8],
    [6, 11],
    [13, 11],
    [2, 14],
    [9, 14],
  ],
  [
    [1, 3],
    [4, 3],
    [7, 3],
    [10, 3],
    [13, 3],
    [4, 6],
    [7, 9],
    [10, 12],
    [13, 15],
    [1, 15],
    [4, 15],
    [7, 15],
  ],
  [
    [8, 1],
    [5, 4],
    [11, 4],
    [2, 7],
    [8, 7],
    [14, 7],
    [5, 10],
    [11, 10],
    [8, 13],
    [8, 16],
  ],
];

/** One of the three registration stamps: a 3×3-square mark, as a picture of a mark. */
export const stamp = (variant: 0 | 1 | 2, ink = '#161616', size = '24px'): SchemaNode => {
  const rects = STAMPS[variant].map(([x, y]) => `<rect x='${x}' y='${y}' width='3' height='3'/>`).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='${ink}'>${rects}</svg>`;
  return {
    type: 'we-image',
    props: {
      src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
      alt: '',
      width: size,
      height: size,
      flexShrink: '0',
    },
  };
};

/**
 * A discipline's mark: a small square shaped per discipline — a disc, a diamond, bars, an outline,
 * a triangle — drawn with box props alone.
 */
/** `ink` is an expression naming the colour role it is printed in. */
export const glyph = (discipline: string, ink = "'text'"): SchemaNode => {
  const g = `${discipline}.glyph`;
  return {
    type: 'Row',
    props: {
      width: '0.82em',
      height: '0.82em',
      flexShrink: '0',
      bg: { $: `${g} == 'outline' || ${g} == 'bars' ? 'transparent' : ${ink}` },
      border: { $: `${g} == 'outline' ? '1.4px solid currentColor' : 'none'` },
      bgImage: {
        $: `${g} == 'bars' ? 'repeating-linear-gradient(90deg, currentColor 0 19%, transparent 19% 39%)' : 'none'`,
      },
      // A lookup rather than a comparison, so the only radii written here are radii.
      r: { $: `{ circle: 'full', square: '0', bars: '0', outline: '0', diamond: '0', triangle: '0' }[${g}]` },
      rotate: { $: `${g} == 'diamond' ? 45 : 0` },
      transform: { $: `${g} == 'diamond' ? 'scale(0.8)' : 'none'` },
      clip: { $: `${g} == 'triangle' ? 'polygon(50% 0, 100% 100%, 0 100%)' : 'none'` },
    },
  };
};

/** A rule across: one pixel of the page-level hairline. */
export const rule = (color = 'text-faint', width = '1px'): SchemaNode => ({
  type: 'Row',
  props: { width: '100%', height: '0', borderTop: `${width} solid ${color}` },
});
