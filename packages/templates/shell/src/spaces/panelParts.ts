/**
 * The pieces every area of the space panel is drawn from: a card with a title and a line under it, a
 * glyph on a tinted tile, a role's pill, and a fold for what most people never need.
 *
 * The panel's own look, not the kit's: the kit's `sectionCard` is what Settings and the Coasys app
 * draw, with a page heading for a title, and the panel's areas are read a card at a time in a
 * narrow column, where a page heading on every card shouted. Colours are the theme's roles; the
 * sizes are the panel's.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

/** A palette hue or a family a tile, a pill or a dot can be drawn in. `''` for the neutral one. */
export type Tone =
  '' | 'accent' | 'teal' | 'purple' | 'orange' | 'success' | 'warning' | 'danger' | 'blue' | 'green' | 'yellow';

/** A tone's tint, as a colour role: the ground a tinted tile or pill sits on. */
export const toneFill = (tone: string): string => (tone ? `${tone}-soft` : 'item-hover');

/** A tone's words and glyphs, as a colour role. */
export const toneText = (tone: string): string => (tone ? `${tone}-text` : 'text-muted');

/** The same, for a tone chosen by an expression: `tone` evaluates to a tone's name or `''`. */
export const toneFillOf = (tone: string): SchemaProp => ({ $: `(${tone}) ? (${tone}) + '-soft' : 'item-hover'` });
export const toneTextOf = (tone: string): SchemaProp => ({ $: `(${tone}) ? (${tone}) + '-text' : 'text-muted'` });

/** A text node. */
export const words = (children: Content[], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

export interface CardHeadOptions {
  title: Content;
  /** The line under it, saying what the card holds. */
  sub?: Content;
  /** Beside the title: a pill saying the card's state ("Not enforced yet"). */
  tag?: SchemaNode;
  /** At the right of the title: the card's one action. */
  action?: SchemaNode;
}

/** A card's title, the line under it, and its action at the right. */
export function cardHead(opts: CardHeadOptions): SchemaNode {
  return {
    type: 'Row',
    props: { gap: '0.625rem', ay: 'start', width: '100%', mb: '200' },
    children: [
      {
        type: 'Column',
        props: { gap: '2px', flex: '1', minWidth: '0' },
        children: [
          {
            type: 'Row',
            props: { gap: '200', ay: 'center', wrap: true },
            children: [
              words([opts.title], { fontSize: '300', fontWeight: 'semibold', tag: 'h3' }),
              ...(opts.tag ? [opts.tag] : []),
            ],
          },
          ...(opts.sub ? [words([opts.sub], { fontSize: '100', color: 'text-muted', lineHeight: '1.45' })] : []),
        ],
      },
      ...(opts.action ? [opts.action] : []),
    ],
  };
}

export interface PanelCardOptions extends Partial<CardHeadOptions> {
  children: SchemaNode[];
  /** Rows that run to the card's edge, as a tree's or a list's do: less padding, no gap. */
  tight?: boolean;
  /** Extra props for the card's own box: a dashed border, a pattern for something not working yet. */
  props?: Record<string, SchemaProp>;
}

/** One card of an area: on the surface, bordered, with its head when it has a title. */
export function panelCard(opts: PanelCardOptions): SchemaNode {
  return {
    type: 'Column',
    props: {
      bg: 'surface',
      border: '1px solid border',
      r: '14px',
      p: opts.tight ? '0.375rem' : '0.875rem',
      gap: opts.tight ? '0' : '100',
      width: '100%',
      minWidth: '0',
      ...opts.props,
    },
    children: [
      ...(opts.title !== undefined
        ? [cardHead({ title: opts.title, sub: opts.sub, tag: opts.tag, action: opts.action })]
        : []),
      ...opts.children,
    ],
  };
}

/** The glyph on each size of tile `tileIcon` draws. */
const GLYPH: Record<string, string> = { '2.125rem': '1.125rem', '1.75rem': '1rem', '1.5rem': '0.875rem' };

/**
 * A glyph on a rounded tile in a tone: what leads a role, a record type, a module. `size` is the
 * tile's: 34px by default, 28px in a row of cards, 24px inside a list.
 */
export function tileIcon(icon: SchemaProp, tone: SchemaProp = '', size = '2.125rem'): SchemaNode {
  const toneExpr = (fn: (t: string) => string, of: (t: string) => SchemaProp): SchemaProp =>
    typeof tone === 'string' ? fn(tone) : of(String((tone as { $: string }).$));
  return {
    type: 'Column',
    props: {
      width: size,
      height: size,
      r: '30%',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
      bg: toneExpr(toneFill, toneFillOf),
      color: toneExpr(toneText, toneTextOf),
    },
    // About half the tile, as the designs draw it: 18px on the 34px tile, 14px on the 24px one.
    children: [{ type: 'we-icon', props: { name: icon, size: GLYPH[size] ?? `calc(${size} * 0.53)` } }],
  };
}

/** A small rounded pill: a role a person holds, a state. A glyph before the words, in the pill's tone. */
export function pill(label: Content, opts: { icon?: SchemaProp; tone?: SchemaProp } = {}): SchemaNode {
  const tone = opts.tone ?? '';
  const fill = typeof tone === 'string' ? toneFill(tone) : toneFillOf(String((tone as { $: string }).$));
  const text = typeof tone === 'string' ? toneText(tone) : toneTextOf(String((tone as { $: string }).$));
  return {
    type: 'Row',
    props: {
      gap: '100',
      ay: 'center',
      pl: '0.375rem',
      pr: '200',
      py: '2px',
      r: 'pill',
      bg: fill,
      color: text,
      flexShrink: '0',
    },
    children: [
      ...(opts.icon ? [{ type: 'we-icon', props: { name: opts.icon, size: '0.6875rem' } } as SchemaNode] : []),
      words([label], { fontSize: '0.6875rem', fontWeight: 'semibold', color: text, whiteSpace: 'nowrap' }),
    ],
  };
}

/**
 * What most people never need, folded to a line inside a card: "› Technical details". `key` is the
 * local field that holds it open; declare it where the fold is drawn.
 */
export function fold(key: string, label: Content, body: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { gap: '200', width: '100%' },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'bare',
          gap: '200',
          ax: 'start',
          ay: 'center',
          px: '0.375rem',
          py: '0.375rem',
          ml: '-0.375rem',
          color: 'text-muted',
          fontSize: '100',
          'aria-expanded': { $: `local.${key}` },
          onClick: { $setLocal: key, value: { $: `!local.${key}` } },
        },
        children: [
          { type: 'we-icon', props: { name: { $: `local.${key} ? 'caret-down' : 'caret-right'` }, size: 'xs' } },
          label,
        ],
      },
      {
        type: '$if',
        props: { condition: { $: `local.${key}` }, then: { type: 'Column', props: { gap: '200' }, children: body } },
      },
    ],
  };
}

/**
 * A fold standing on its own between cards, bordered as a card is: "› App slots", "› Sync engine".
 */
export function foldCard(key: string, label: Content, body: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { border: '1px solid border', r: '12px', px: '300', py: '0.375rem', width: '100%' },
    children: [fold(key, label, body)],
  };
}

/**
 * A row of a card: what leads it, its words, and what ends it. `divided` draws the hairline above it,
 * which every row but a card's first has: an expression where the row is one of an `$each`.
 */
export function cardRow(
  children: SchemaNode[],
  props: Record<string, SchemaProp> = {},
  divided: SchemaProp = true,
): SchemaNode {
  return {
    type: 'Row',
    props: {
      gap: '300',
      ay: 'center',
      px: '0.375rem',
      py: '0.5625rem',
      width: '100%',
      minWidth: '0',
      borderTop:
        typeof divided === 'boolean'
          ? divided
            ? '1px solid border'
            : '0'
          : { $: `(${String((divided as { $: string }).$)}) ? '1px solid border' : '0'` },
      ...props,
    },
    children,
  };
}

/** A primary action at a card's head: solid, small, with its glyph. */
export function headButton(label: string, icon: string, onClick: SchemaProp, variant = 'solid'): SchemaNode {
  return {
    type: 'we-button',
    props: { variant, size: 'sm', onClick, gap: '0.375rem', flexShrink: '0' },
    children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, label],
  };
}
