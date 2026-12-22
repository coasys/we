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
    props: { gap: '250', ay: 'start', width: '100%', mb: '200' },
    children: [
      {
        type: 'Column',
        props: { gap: 'lines', flex: '1', minWidth: '0' },
        children: [
          {
            type: 'Row',
            props: { gap: 'related', ay: 'center', wrap: true },
            children: [words([opts.title], { variant: 'title', tag: 'h3' }), ...(opts.tag ? [opts.tag] : [])],
          },
          ...(opts.sub ? [words([opts.sub], { variant: 'caption', lineHeight: '1.45' })] : []),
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
      r: 'surface',
      p: opts.tight ? '150' : '350',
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

/**
 * A glyph on a rounded tile in a tone: what leads a role, a record type, a module. `size` is the
 * tile's step: `lg` leading a card, `md` in a row of cards, `sm` inside a list. The theme sizes each
 * (`components['icon-tile']`).
 */
export function tileIcon(icon: SchemaProp, tone: SchemaProp = '', size = 'lg'): SchemaNode {
  return {
    type: 'we-icon-tile',
    props: { name: icon, size, ...(tone ? { tone } : {}) },
  };
}

/**
 * A small badge: a role a person holds, a state. A glyph before the words, in the badge's tone. The
 * theme draws it (`components.badge.sizes.xs`).
 */
export function pill(label: Content, opts: { icon?: SchemaProp; tone?: SchemaProp } = {}): SchemaNode {
  return {
    type: 'we-badge',
    props: { size: 'xs', ...(opts.tone ? { tone: opts.tone } : {}) },
    children: [...(opts.icon ? [{ type: 'we-icon', props: { name: opts.icon } } as SchemaNode] : []), label],
  };
}

/**
 * What most people never need, folded to a line inside a card: "› Technical details". `key` is the
 * local field that holds it open; declare it where the fold is drawn.
 */
export function fold(key: string, label: Content, body: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'related', width: '100%' },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'bare',
          gap: 'related',
          ax: 'start',
          ay: 'center',
          px: '150',
          py: '150',
          ml: '-150',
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
        props: {
          condition: { $: `local.${key}` },
          then: { type: 'Column', props: { gap: 'related' }, children: body },
        },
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
    props: {
      border: '1px solid border',
      r: '500',
      /* pinned: no family: fold box inset, not a surface */ px: '300',
      py: '150',
      width: '100%',
    },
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
      gap: 'peers',
      ay: 'center',
      px: '150',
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
    props: { variant, size: 'sm', onClick, gap: '150', flexShrink: '0' },
    children: [{ type: 'we-icon', props: { name: icon, size: 'xs' } }, label],
  };
}

export interface ListRowOptions {
  /** Its glyph, at its start. */
  icon: SchemaProp;
  /** The glyph's colour, as a colour role. Absent, the faint text's. */
  iconColor?: SchemaProp;
  /** Its name, in the theme's title type. */
  name: Content;
  /** The name in the words' own type, as a line of a list that reads as a sentence. */
  plain?: boolean;
  /** What follows the name on its line, quieter: "· Synced", "· Discussions". */
  aside?: Content;
  /** At its end, before the caret: a count, where it is. */
  end?: Content;
  /** What pressing it does. */
  onClick: SchemaProp;
  /** The hairline above it, which every row but a list's first has: an expression in an `$each`. */
  divided?: SchemaProp;
  /** What it is called to a screen reader, where the words say less. */
  label?: SchemaProp;
}

/**
 * A row of a list that opens what it names: its glyph, its name and a quieter word after it on one
 * line (which wraps, as a sentence does), a count at its end, and a caret saying it opens. What the
 * hub's last card and How it works' lists are drawn in.
 */
export function listRow(opts: ListRowOptions): SchemaNode {
  const divided = opts.divided ?? true;
  return {
    type: 'Row',
    props: {
      role: 'button',
      tabindex: 0,
      cursor: 'pointer',
      gap: '250',
      ay: 'center',
      /* pinned: no family: a list row's inset */ px: '300',
      py: '250',
      /* pinned: no family: a list row's height, its glyph set above its words' middle */ minHeight: '46px',
      width: '100%',
      minWidth: '0',
      borderTop:
        typeof divided === 'boolean'
          ? divided
            ? '1px solid border'
            : '0'
          : { $: `(${String((divided as { $: string }).$)}) ? '1px solid border' : '0'` },
      hoverProps: { bg: 'item-hover' },
      transition: 'background-color 150',
      onClick: opts.onClick,
      ...(opts.label ? { 'aria-label': opts.label } : {}),
    },
    children: [
      // Set a little above the words' middle, at their cap height, as the glyph leads the name.
      {
        type: 'we-icon',
        props: { name: opts.icon, size: '500', color: opts.iconColor ?? 'text-faint', flexShrink: '0', mt: '-150' },
      },
      words(
        [
          opts.plain
            ? words([opts.name], { inline: true })
            : words([opts.name], { variant: 'title', fontSize: '150', inline: true }),
          ...(opts.aside !== undefined
            ? [words([' '], { inline: true }), words([opts.aside], { inline: true, color: 'text-faint' })]
            : []),
        ],
        { fontSize: '150', flex: '1', minWidth: '0' },
      ),
      ...(opts.end !== undefined
        ? [words([opts.end], { fontSize: '100', color: 'text-faint', flexShrink: '0', whiteSpace: 'nowrap' })]
        : []),
      { type: 'we-icon', props: { name: 'caret-right', size: '375', flexShrink: '0' } },
    ],
  };
}

/** A card of `listRow`s, touching, on the surface and its corners. */
export function listCard(children: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: {
      bg: 'surface',
      border: '1px solid border',
      r: 'surface',
      overflow: 'hidden',
      width: '100%',
      minWidth: '0',
    },
    children,
  };
}
