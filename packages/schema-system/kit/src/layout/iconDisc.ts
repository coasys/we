import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface IconDiscOptions {
  /** The glyph's name. */
  icon: SchemaProp;
  /** The glyph's colour — a kind's colour, where it has one. Defaults to the ordinary text colour. */
  color?: SchemaProp;
  /**
   * The disc's ground, as a role. Pick the one a step off whatever it sits on: a card on a sunken
   * ground takes `surface-raised`, a modal's header on `surface` takes `surface-sunken`. Or a kind's
   * own tint, as an expression, where the glyph is in its colour.
   */
  bg?: SchemaProp;
  /** Diameter. Defaults to 48px: room around a glyph at its ordinary size, so it reads as a mark. */
  size?: string;
  /**
   * How round it is, as a radius: `full` (the default) for the disc a kind is chosen by, or a
   * rounded square (`30%`) where it leads a row of records and a circle would read as a person.
   */
  r?: string;
  /** The glyph's size, a token or a length. Defaults to the icon's own, which suits the 48px disc. */
  iconSize?: string;
}

/**
 * A glyph in a round disc — how a *kind* of thing is marked wherever one is chosen or made.
 *
 * One fragment, so the card that offers a type and the form that creates one draw it the same way:
 * seeing the same disc on both sides of the click is what says "this is the thing you picked".
 */
export function iconDisc(opts: IconDiscOptions): SchemaNode {
  const size = opts.size ?? '48px';
  return {
    type: 'Column',
    props: {
      width: size,
      height: size,
      flexShrink: '0',
      r: opts.r ?? 'full',
      ax: 'center',
      ay: 'center',
      bg: opts.bg ?? 'surface-sunken',
    },
    children: [
      {
        type: 'we-icon',
        props: { name: opts.icon, color: opts.color ?? 'text', ...(opts.iconSize ? { size: opts.iconSize } : {}) },
      },
    ],
  };
}
