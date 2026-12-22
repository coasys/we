import type { BundleTheme } from '@we/schema-shared';

import { coasysTheme, glowTheme } from '../coasys/themes.ts';

/** Glow's own component looks, which the variant keeps but for the tree's selected row. */
const glowComponents = glowTheme.overrides.components as { tree: Record<string, unknown> } & Record<string, unknown>;
/** Glow's type roles, which the variant sizes to the mock. */
const glowTypeStyles = glowTheme.overrides.typeStyles as Record<string, Record<string, unknown>>;

/**
 * Glow as the redesign wears it, to the signed-off mockup's measures:
 *
 * - Words are 14px (the mock's `--fs-200`), and an overline 13px.
 * - A sidebar row is 34px with 10px rounding and 10px either side, rows touching; its glyph 18px and
 *   faint, and accent on the row you are on.
 * - The row you are on is lifted, with no bar on its leading edge. The redesign's one "selected" look
 *   is a fill (and, on a card, the theme's glow); the 3px mint bar was a second.
 */
export const glowNextTheme: BundleTheme = {
  ...glowTheme,
  id: 'coasys-next-glow',
  overrides: {
    ...glowTheme.overrides,
    typeStyles: {
      ...glowTypeStyles,
      body: { ...glowTypeStyles.body, size: '200', lineHeight: '1.45' },
      heading: { ...glowTypeStyles.heading, lineHeight: '1.45' },
      overline: { ...glowTypeStyles.overline, size: '150', lineHeight: '1.2' },
      // A pill's words at 600, as the mock's are: Glow's 700 is the site's, for its larger badges.
      badge: { ...glowTypeStyles.badge, weight: 600 },
    },
    // A space's tile at the mock's 14px corners; the badge's danger the site's orange.
    tileRadius: '14px',
    // A small face, in a call's row and its card, is 22px.
    scales: { avatarSize: { xs: '22px' } },
    roles: { ...(glowTheme.overrides.roles as Record<string, string>), danger: '#ff7a3d' },
    components: {
      ...glowComponents,
      tree: {
        ...glowComponents.tree,
        height: '34px',
        padding: '0 10px',
        paddingX: '10px',
        gap: '0',
        iconSize: '21px',
        icon: 'textFaint',
        selected: { fill: 'surfaceRaised', text: 'text', icon: 'accent' },
      },
      // 10px between a row's glyph, its words and its count.
      'tree-item': { gap: '10px' },
      // The rail: 6px between tiles, a tool's 42px square at 12px corners with a 23px glyph in the
      // muted text, and the space on screen ringed in the accent a gap off its edge.
      rail: {
        gap: '6px',
        radius: '12px',
        iconSize: '23px',
        text: 'textMuted',
        selected: { shadow: '0 0 0 2px var(--we-role-chrome), 0 0 0 4px var(--we-role-accent)' },
        // The pip beside the space on screen is a 4x20 bar; the other spaces stand at full strength.
        parts: { pip: { width: '4px', height: '20px' }, place: { opacity: '1', saturation: '1' } },
      },
      input: { iconSize: '400', sizes: { md: { height: '36px', padding: '0 10px' } } },
      // A count at a row's end, and the Live tag: a 20px pill with 7px sides, in 11.5px words. A
      // suggestion's kind: a 22px pill at 11.5px.
      badge: {
        sizes: {
          xs: { height: '20px', padding: '0 8px 0 6px', fontSize: '11.5px', gap: '5px', iconSize: '9px' },
          sm: { height: '22px', padding: '0 9px', fontSize: '11.5px', fontWeight: 600 },
        },
      },
      // Faces in a stack tuck 7px under the one before.
      'avatar-stack': { gap: '-7px' },
      /*
        The Feed's cards, at the mock's room: a call's summary in three bands ruled off from each
        other (its head 14px by 18px, its lines 12px, its foot 10px over 14px), the box to write in
        12px by 14px, a card beside the stream 14px by 16px, and a way to begin 16px all round.
      */
      card: {
        variants: {
          'call-summary': { padding: '0', gap: '0' },
          'call-summary-head': { padding: '14px 18px', gap: '12px', radius: '0' },
          'call-summary-lines': { padding: '12px 18px', gap: '0', radius: '0' },
          'call-summary-foot': { padding: '10px 18px 14px', gap: '8px', radius: '0' },
          composer: { padding: '12px 14px', gap: '0' },
          glance: { padding: '14px 16px', gap: '0' },
          start: { padding: '16px', gap: '6px' },
        },
      },
      // The mock's pill: a tag or a state, 22px tall in 11.5px words, 9px either side.
      badge: { sizes: { xs: { height: '22px', padding: '0 9px', fontSize: '11.5px' } } },
      // A tile leading a card is 38px at 12px corners, one leading a row 32px at 10px.
      'icon-tile': {
        sizes: {
          md: { height: '32px', radius: '10px', iconSize: '16px' },
          lg: { height: '38px', radius: '12px', iconSize: '19px' },
        },
      },
      button: {
        ...(glowComponents.button as Record<string, unknown>),
        // A small button — a card's Transcript, a composer's Send — at the mock's 28px and 12.5px.
        sizes: {
          md: { height: '34px', padding: '0 14px', gap: '7px', fontSize: '150', iconSize: '15px' },
          sm: { height: '28px', padding: '0 11px', gap: '7px', fontSize: '12.5px', iconSize: '14px' },
        },
        variants: {
          ...((glowComponents.button as { variants?: Record<string, unknown> }).variants ?? {}),
          scrim: { height: '28px', iconSize: '17px' },
          // The mock's chip: a filter, quiet until it is the one on, which is the words' colour.
          outline: {
            height: '30px',
            padding: '0 13px',
            gap: '6px',
            fontSize: '150',
            fontWeight: 500,
            borderWidth: '1px',
            border: 'border',
            text: 'textMuted',
            selected: { fill: 'text', text: 'page', border: 'text' },
          },
        },
      },
    },
  },
};

/** Josh's theme, offered beside Glow as in the old app, under this bundle's own id. */
export const coasysNextTheme = { ...coasysTheme, id: 'coasys-next-theme' };
