import type { BundleTheme } from '@we/schema-shared';

import { coasysTheme, glowTheme } from '../coasys/themes.ts';

/** Glow's own component looks, which the variant keeps but for the tree's selected row. */
const glowComponents = glowTheme.overrides.components as { tree: Record<string, unknown> } & Record<string, unknown>;
/** Glow's type roles, which the variant sizes to the mock. */
const glowTypeStyles = glowTheme.overrides.typeStyles as Record<string, Record<string, unknown>>;

/** A half of a two-way switch, in either theme: quiet words, and the raised surface on the one chosen. */
const SEGMENT = {
  height: '26px',
  padding: '0 11px',
  gap: '6px',
  fontSize: '12.5px',
  fontWeight: 600,
  fill: 'transparent',
  text: 'textMuted',
  hover: { fill: 'surfaceHover', text: 'text' },
  selected: { fill: 'surfaceRaised', text: 'text' },
};

/** An action with an edge and no fill, in either theme. */
const BORDERED = {
  height: '28px',
  padding: '0 11px',
  gap: '7px',
  fontSize: '12.5px',
  fontWeight: 600,
  fill: 'transparent',
  text: 'text',
  border: 'borderStrong',
  borderWidth: '1px',
  hover: { fill: 'surfaceHover' },
};

/**
 * A card on a canvas, as the redesign draws one: 13px words on the surface, rounded to seven tenths of
 * a surface's corner, its kind small, bold and upper case over a bold title, lines 6px apart, no shadow,
 * and a 1px ring (with the theme's glow) round the one selected.
 */
const GRAPH_CARD = {
  'graph-card': {
    radius: '15px',
    padding: '11px 13px',
    fontSize: '13px',
    gap: '6px',
    shadow: 'none',
    selected: { borderWidth: '1px' },
  },
  'graph-card-kind': { fontSize: '11px', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase' },
  'graph-card-title': { fontWeight: 700 },
};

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
      // The name of a card, tile or row in bold, as the mock's <b> is.
      title: { ...glowTypeStyles.title, weight: 700 },
    },
    // A face beside a name — on a card, in a filter, on a call — is 22px, as the mock's small avatar.
    scales: { ...(glowTheme.overrides.scales as Record<string, unknown>), avatarSize: { xs: '22px' } },
    // A space's tile at the mock's 14px corners; the badge's danger the site's orange.
    tileRadius: '14px',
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
      // The mock's sheets: on the page's own ground at the surface's corners, 20px by 22px in, over a
      // darker scrim.
      modal: {
        fill: 'page',
        radius: '22px',
        padding: '20px 22px',
        // The mock's .modal: its title, its rows and its footer 16px apart.
        gap: '16px',
        borderWidth: '1px',
        border: 'border',
        shadow: '0 24px 60px rgb(0 0 0 / 0.5)',
        parts: { backdrop: { fill: 'rgb(5 6 20 / 0.55)' } },
      },
      input: { iconSize: '400', sizes: { md: { height: '36px', padding: '0 10px' } } },
      /*
        Badges at the mock's two sizes. Extra small, 20px: a count at a row's or column's end, and the
        Live tag, 8px in on the right and 6px on the left beside its dot. Small, 22px: a pill naming a
        kind or a state, 9px either side. Both in 11.5px words.
      */
      badge: {
        ...((glowComponents as { badge?: Record<string, unknown> }).badge ?? {}),
        sizes: {
          xs: {
            height: '20px',
            minWidth: '20px',
            padding: '0 8px 0 6px',
            fontSize: '11.5px',
            gap: '5px',
            iconSize: '9px',
          },
          sm: { height: '22px', padding: '0 9px', fontSize: '11.5px', fontWeight: 600 },
        },
        /*
          A suggestion that changes a record already there, beside its kind's pill: an outline in
          dashes, quieter than the kind, so it reads as a note on the card rather than a second kind.
        */
        variants: {
          'suggested-change': {
            fill: 'transparent',
            text: 'textMuted',
            border: 'borderStrong',
            borderWidth: '1px',
            borderStyle: 'dashed',
          },
        },
      },
      // A view's bar, 60px tall, its parts 10px apart, its glyph 22px in the faint words' colour.
      'view-bar': { height: '60px', gap: '10px', iconSize: '22px', icon: 'textFaint' },
      // A call's controls at the mock's size: 46px rounds, glyphs drawn as large as its 20px type, Leave 64px wide.
      'call-bar': { height: '46px', iconSize: '24px', variants: { leave: { minWidth: '64px' } } },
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
      // A tile leading a card is 38px at 12px corners, one leading a row 32px at 10px.
      'icon-tile': {
        sizes: {
          md: { height: '32px', radius: '10px', iconSize: '16px' },
          lg: { height: '38px', radius: '12px', iconSize: '19px' },
        },
      },
      /*
        Work's board: columns 14px apart, inset 18px by 20px from the page; a column a trough of the
        sunken colour at 70% with the card's corners and 10px in, and a lane only a dashed edge; a card
        at three-fifths of those corners, 10px by 12px in, lit with the theme's glow when chosen.
      */
      board: { gap: '14px', padding: '18px', paddingX: '20px' },
      'board-column': {
        fill: 'color-mix(in oklab, #0d0f26 70%, transparent)',
        radius: 'var(--we-theme-surface-radius)',
        padding: '10px',
        gap: '8px',
        variants: { lane: { fill: 'transparent', borderStyle: 'dashed' } },
      },
      // Rows by person: a band per person, the bands and their cells a little closer than the columns.
      'board-band': { fill: 'color-mix(in oklab, #0d0f26 60%, transparent)', padding: '10px', gap: '8px' },
      'board-rows': { gap: '12px', padding: '14px' },
      'board-card': {
        radius: 'calc(var(--we-theme-surface-radius) * 0.6)',
        padding: '10px',
        paddingX: '12px',
        gap: '8px',
        selected: {
          border: 'accentBorder',
          shadow:
            '0 0 0 1px var(--we-role-accent), 0 0 28px color-mix(in oklab, var(--we-role-accent) 35%, transparent)',
        },
      },
      // A segmented choice — Board | List | Flow, Dim | Hide: a sunken pill track 3px (2px small) in, its
      // choices pills of the control words at 600, the chosen one lifted with no shadow.
      segmented: { fill: 'surfaceSunken', radius: '999px', gap: '2px', sizes: { xs: { padding: '2px' } } },
      segment: {
        radius: '999px',
        fontSize: '12.5px',
        fontWeight: '600',
        sizes: {
          sm: { height: '26px', paddingX: '11px' },
          xs: { height: '22px', paddingX: '8px', fontSize: '11.5px' },
        },
        selected: { fill: 'surfaceRaised', text: 'text', shadow: 'none' },
      },
      ...GRAPH_CARD,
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
          // A half of a two-way switch (Freeform | Tree): quiet words, and the raised surface on the one chosen.
          segment: SEGMENT,
          // An action with an edge and no fill: the canvas's From a call.
          bordered: BORDERED,
          // A quiet action beside a heading ("+ New shape"): the muted words until it is pressed.
          ghost: { text: 'textMuted' },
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

const coasysComponents = (coasysTheme.overrides.components ?? {}) as Record<string, Record<string, unknown>>;

/**
 * Josh's theme, offered beside Glow as in the old app, under this bundle's own id — with the canvas's
 * switch and its bordered action, which the redesign's canvas names and the old app never drew.
 */
export const coasysNextTheme: BundleTheme = {
  ...coasysTheme,
  id: 'coasys-next-theme',
  overrides: {
    ...coasysTheme.overrides,
    components: {
      ...coasysComponents,
      button: {
        ...coasysComponents.button,
        variants: {
          ...((coasysComponents.button as { variants?: Record<string, unknown> } | undefined)?.variants ?? {}),
          segment: { ...SEGMENT, height: undefined, padding: undefined, fontSize: undefined },
          bordered: { ...BORDERED, height: undefined, padding: undefined, fontSize: undefined },
        },
      },
    },
  },
};
