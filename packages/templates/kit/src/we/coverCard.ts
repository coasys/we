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

export function coverCard(opts: {
  /** The cover: an image, or a gradient drawn from an id. */
  cover: SchemaProp;
  /** The picture, already sized `COVER_CARD_PICTURE` and ringed with `COVER_CARD_RING`. */
  picture: SchemaNode;
  /** What is said under the picture. */
  body: SchemaNode[];
  /** Buttons on the cover, at its top right: a sidebar's way to the space's settings and to fold itself. */
  tools?: SchemaNode[];
}): SchemaNode {
  return {
    type: 'Column',
    props: { bg: 'surface', border: '1px solid border', r: '600', overflow: 'hidden' },
    children: [
      {
        type: 'Column',
        props: { height: '74px', bgImage: opts.cover, bgFit: 'cover', flexShrink: '0' },
        children: opts.tools?.length
          ? [{ type: 'Row', props: { ax: 'end', gap: 'tight', p: '150' }, children: opts.tools }]
          : [],
      },
      {
        type: 'Column',
        // Pulled up by half the picture, so it stands half over the cover's lower edge at any size a theme gives it.
        props: {
          gap: '250',
          px: 'gutter',
          pb: '400',
          mt: `calc(var(--we-size-${COVER_CARD_PICTURE}) / -2)`,
          ax: 'start',
        },
        children: [opts.picture, ...opts.body],
      },
    ],
  };
}
