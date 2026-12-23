/**
 * A card beside a page's main column that answers one question at a glance — what needs you, which
 * topics are open, who is here now — as a heading and a short list of rows, each ruled off from the
 * one above.
 *
 * Its look is the theme's: the card is the `glance` card variant (`components.card.variants.glance`)
 * and a row's tile is a `we-icon-tile`. One that asks for attention is lit, in the accent's border and
 * glow, as a chosen card is.
 */
import type { Content } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface GlanceCardOptions {
  /** The question it answers: "Needs you", "Open topics", "Here now". */
  title: Content;
  /** What sits at the heading's end: a count, or a link to the whole list. */
  end?: SchemaNode;
  /** The rows: `glanceRow`s, or an `$each` drawing them. */
  rows: SchemaNode[];
  /** Lit, to ask for attention: a condition, so it lights only while there is something in it. */
  lit?: string;
}

/** The accent's border and glow, the look of a card that asks for attention. */
const LIT_BORDER = '1px solid accent-border';

export function glanceCard(opts: GlanceCardOptions): SchemaNode {
  const { lit } = opts;
  return {
    type: 'Card',
    props: {
      variant: 'glance',
      bg: 'surface',
      border: lit ? { $: `(${lit}) ? '${LIT_BORDER}' : '1px solid border'` } : '1px solid border',
      ...(lit ? { shadow: { $: `(${lit}) ? 'glow' : 'none'` } } : {}),
    },
    children: [
      {
        type: 'Row',
        props: { ay: 'center', gap: 'related', pb: '250' },
        children: [
          {
            type: 'we-text',
            props: { tag: 'h3', variant: 'heading', fontSize: '300', flex: '1', minWidth: '0', truncate: true },
            children: [opts.title],
          },
          ...(opts.end ? [opts.end] : []),
        ],
      },
      ...opts.rows,
    ],
  };
}

export interface GlanceRowOptions {
  /** What leads the row: a `we-icon-tile`, a face. */
  lead?: SchemaNode;
  /** What the row is. */
  title: Content;
  /** A quieter line under it: where it came from, whose it is. */
  detail?: Content;
  /** What sits at the row's end: a button, a state, a time. */
  end?: SchemaNode;
}

/** One row of a glance card, ruled off from what is above it. */
export function glanceRow(opts: GlanceRowOptions): SchemaNode {
  return {
    type: 'Row',
    props: { ay: 'center', gap: '250', /* pinned: a glance row's height */ py: '200', borderTop: '1px solid border' },
    children: [
      ...(opts.lead ? [opts.lead] : []),
      {
        type: 'Column',
        props: { flex: '1', minWidth: '0' },
        children: [
          { type: 'we-text', props: { truncate: true }, children: [opts.title] },
          ...(opts.detail
            ? [
                {
                  type: 'we-text',
                  props: { fontSize: '100', color: 'text-faint', truncate: true },
                  children: [opts.detail],
                } as SchemaNode,
              ]
            : []),
        ],
      },
      ...(opts.end ? [opts.end] : []),
    ],
  };
}

export interface StartCardOptions {
  /** A glyph, in the accent, above the words. */
  icon: string;
  /** What pressing it does: "Start a call". */
  title: string;
  /** What comes of it, in a sentence. */
  body: Content;
  /** What pressing it does. Without it the card is one to read, and nothing lights. */
  onClick?: SchemaProp;
  /** Lit, as the first thing to do: the accent's border and glow at rest. */
  lit?: boolean;
}

/**
 * One way to begin, in a new place: a glyph, what it does and what comes of it, as a card the whole of
 * which is the button. The `start` card variant (`components.card.variants.start`) gives it its room.
 */
export function startCard(opts: StartCardOptions): SchemaNode {
  const card: SchemaNode = {
    type: 'Card',
    props: {
      variant: 'start',
      bg: 'surface',
      width: '100%',
      height: '100%',
      ax: 'start',
      border: opts.lit ? LIT_BORDER : '1px solid border',
      ...(opts.lit ? { shadow: 'glow' } : {}),
      ...(opts.onClick ? { hoverProps: { border: LIT_BORDER, shadow: 'glow' } } : {}),
    },
    children: [
      {
        type: 'Row',
        // The mark sits in a line of its own height, a touch taller than the glyph, as an icon font's does.
        props: { /* pinned: that line's leading */ py: '50' },
        children: [
          {
            type: 'we-icon',
            props: { name: opts.icon, color: 'accent-text', /* pinned: a way to begin's mark */ size: '550' },
          },
        ],
      },
      { type: 'we-text', props: { fontSize: '200', fontWeight: 'bold' }, children: [opts.title] },
      {
        type: 'we-text',
        props: { fontSize: '150', fontWeight: 'regular', color: 'text-muted' },
        children: [opts.body],
      },
    ],
  };
  if (!opts.onClick) return { type: 'Column', props: { minWidth: '0' }, children: [card] };
  return {
    type: 'we-button',
    props: { variant: 'bare', label: opts.title, minWidth: '0', height: 'auto', onClick: opts.onClick },
    children: [card],
  };
}
