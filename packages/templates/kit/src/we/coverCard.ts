/**
 * The card at the top of a settings panel: a cover, a picture standing on its lower edge, and what
 * is said under it.
 *
 * One part for the space panel's card, the app settings panel's card and a space template's
 * sidebar that opens on the space (Coasys's), so they read as the same thing side by side: the same cover height, corners, picture size, ring
 * and overlap. They were drawn separately and had drifted — an 84px cover against 74px, a smaller
 * picture with no ring, pinned lower.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** The size the picture is drawn at. */
export const COVER_CARD_PICTURE = '1600';

/**
 * The ring round the picture: the card's own colour, so it reads as cut out of the cover. On the
 * picture (`ring`), not the card.
 */
export const COVER_CARD_RING = '0 0 0 4px var(--we-role-surface)';

/** The compact card's picture: a sidebar's, where the card sits above rows rather than heads a panel. */
export const COVER_CARD_COMPACT_PICTURE = '1100';
/** Its ring, a step thinner for the smaller picture. */
export const COVER_CARD_COMPACT_RING = '0 0 0 3px var(--we-role-surface)';

export function coverCard(opts: {
  /** The cover: an image, or a gradient drawn from an id. */
  cover: SchemaProp;
  /**
   * The picture, already sized and ringed: `COVER_CARD_PICTURE` and `COVER_CARD_RING`, or the compact
   * ones for a compact card.
   */
  picture: SchemaNode;
  /** What is said under the picture. */
  body: SchemaNode[];
  /** Buttons on the cover, at its top right: a sidebar's way to the space's settings and to fold itself. */
  tools?: SchemaNode[];
  /**
   * A sidebar's card, smaller all through: a 52px cover, a 44px picture, the surface's own corners and
   * the row inset, and the words closer under the picture.
   */
  compact?: boolean;
}): SchemaNode {
  const compact = !!opts.compact;
  const picture = compact ? COVER_CARD_COMPACT_PICTURE : COVER_CARD_PICTURE;
  return {
    type: 'Column',
    props: { bg: 'surface', border: '1px solid border', r: compact ? 'surface' : '600', overflow: 'hidden' },
    children: [
      {
        type: 'Column',
        props: { height: compact ? '52px' : '74px', bgImage: opts.cover, bgFit: 'cover', flexShrink: '0' },
        children: opts.tools?.length
          ? [
              {
                type: 'Row',
                props: { ax: 'end', gap: compact ? '50' : 'tight', p: compact ? '200' : '150' },
                children: opts.tools,
              },
            ]
          : [],
      },
      {
        type: 'Column',
        // Pulled up by half the picture, so it stands half over the cover's lower edge at any size a theme gives it.
        props: {
          gap: compact ? 'related' : '250',
          px: compact ? 'item' : 'gutter',
          pb: compact ? 'bar' : '400',
          mt: `calc(var(--we-size-${picture}) / -2)`,
          ax: 'start',
        },
        children: [opts.picture, ...opts.body],
      },
    ],
  };
}
