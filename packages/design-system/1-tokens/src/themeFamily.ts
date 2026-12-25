/**
 * THEME FAMILIES — the shape and density groups, and the names a call site knows them by.
 *
 * ## What a family is, and why there are only five
 *
 * A colour **role** is a value somebody picks per element: this text is muted, that panel is
 * sunken. There are 42 of them and any element may name any one, which is why `ROLE_NAMES` is
 * derived from the whole `role` object and a template can say `bg="surface-sunken"` the day a role
 * is added.
 *
 * Shape and density are not like that. They are decisions about *kinds of component* — buttons are
 * rounded like this, sheets like that — so the theme holds four of them, and a primitive inherits
 * its family automatically through `COMPONENT_CASCADE`: `we-button` reads
 * `--we-theme-control-radius` because it is registered as a control, and nobody ever names it.
 * That path covers every primitive and needs no vocabulary at all.
 *
 * This table is for what the cascade cannot reach. A layer-4 Solid component (`Card`,
 * `EditableImage`) and a raw element have no cascade entry, so the **caller** is the only thing
 * that knows which family the box belongs to and has to say so.
 *
 * ## Why it is a table rather than three hand-written maps
 *
 * Because the hand-written version drifted, exactly once per axis. `avatar` and `media` were added
 * when `EditableImage` needed them and `surface` when a cover image did; `control` and `input` were
 * never named at all, and padding and gap were never nameable, so `Card` sat there spelling all
 * three of its group values out as raw `var()` strings — the same string the radius name replaced,
 * twice more. A name that does not exist fails silently: `r: 'surface'` resolved to
 * `var(--we-radius-surface)`, a variable nothing declares, so it painted nothing and said nothing.
 *
 * One table, and the resolver maps, the value types and the generated docs all derive from it. A
 * family added here is nameable everywhere in the same commit, and `themeFamily.test.ts` fails if a
 * theme grows a radius or gap group this does not cover.
 *
 * ## Why the matrix is sparse
 *
 * Every gap below is a constraint, not an omission — see `axes` on each entry:
 *
 * - **No `control` padding.** `--we-theme-control-padding-x` is horizontal only, and a control's
 *   vertical size comes from its height, per size. `p: 'control'` would put a horizontal value on
 *   all four sides, and there is no size in the question to answer it with.
 * - **No `input` padding.** `--we-theme-input-padding` is deliberately a full shorthand (textarea
 *   is in that family and has no fixed height to supply the vertical). Padding is assembled here
 *   as four values joined into one declaration, so a shorthand landing in one slot invalidates the
 *   whole thing.
 * - **No `input`, `avatar` or `media` gap.** Those families have no gap variable to read.
 *
 * The rule the first two share: a family earns a padding name only if its theme value is a single
 * length. That is a real constraint on the theme key, not a preference — `surfacePadding` has been
 * single-valued since `Card` first read it as `p`.
 */

/** The axes a family may carry: a radius, a gap, a padding on every side, or one across or down. */
export type FamilyAxis = 'radius' | 'padding' | 'paddingX' | 'paddingY' | 'gap';

/** One axis of one family: the theme variable, and what it resolves to when no theme sets it. */
export interface ThemeFamilyAxis {
  /** The theme's own variable — what a theme writes, and what `COMPONENT_CASCADE` reads. */
  var: string;
  /**
   * The value when no theme has spoken.
   *
   * Taken from what the family's own components already fall back to, so a raw element named into a
   * family matches the real thing in a theme that sets nothing: `control` is `we-button` at `md`,
   * `surface` is `Card`, `input` is the wrapper defaults the pickers share.
   */
  fallback: string;
}

export const themeFamily = {
  /** Buttons, badges, tags — anything that is pressed. */
  control: {
    radius: { var: '--we-theme-control-radius', fallback: 'var(--we-radius-400)' },
    gap: { var: '--we-theme-control-gap', fallback: 'var(--we-space-300)' },
  },

  /** Cards, modals, drawers, alerts — anything that is a sheet, and anything inset inside one. */
  surface: {
    radius: { var: '--we-theme-surface-radius', fallback: 'var(--we-radius-400)' },
    padding: { var: '--we-theme-surface-padding', fallback: 'var(--we-space-500)' },
    gap: { var: '--we-theme-surface-gap', fallback: 'var(--we-space-400)' },
  },

  /** Inputs, selects, textareas, and the pickers built on them. */
  input: {
    radius: { var: '--we-theme-input-radius', fallback: 'var(--we-radius-300)' },
  },

  /**
   * Avatars, and anything else square by construction.
   *
   * Its own family rather than a corner of `surface` because it is the only box here guaranteed
   * square, which is what makes a *percentage* radius safe — `50%` resolves per axis, so it is a
   * circle on a square box and an ellipse on anything else. Sharing with `surface` would mean a
   * theme that rounds its avatars turns every 16:9 video into an ellipse.
   */
  avatar: {
    radius: { var: '--we-theme-avatar-radius', fallback: '50%' },
  },

  /**
   * A tile: a space's picture, the rail's icon tiles and the button that adds a space. Square, like
   * an avatar, so its corner is a *proportion* (30%) and an 18px chip and a 42px rail tile are the
   * same shape at two sizes.
   *
   * Its own family rather than `avatar`'s, because a theme's people and its places are different
   * shapes on purpose: Glow's avatars are circles, and its tiles following them would turn every
   * space into one. Nor `control`'s, which is a length, not a proportion.
   */
  tile: {
    radius: { var: '--we-theme-tile-radius', fallback: '30%' },
  },

  /**
   * A full-bleed banner: the space header's cover, the profile page's.
   *
   * The `surface` family's variable with a **square** fallback, which is the entire difference
   * between the two names and the reason both exist. A banner spanning an edge is square until a
   * theme rounds it; a box *inset inside* a sheet takes the sheet's own rounding, because square
   * corners inside a rounded container read as a mistake rather than as a choice. A theme setting
   * `surfaceRadius` moves both together, which is right — they are one family, seen twice.
   */
  media: {
    radius: { var: '--we-theme-surface-radius', fallback: '0px' },
  },

  /*
    The spacing relationships a layout keeps restating, named for what they separate rather than how
    far apart they are, so a theme can make a design roomier or tighter without every template's
    `gap: '300'` having been written for one design. Each is a step up in how loosely things
    belong, in either direction. Gap only: each names the room *between* things,
    and padding has its own family (`surface`).

    Fallbacks are what the templates used for the same relationship before the names existed, so a
    template moved onto them looks the same in a theme that sets none.
  */

  /** The lines of one block of text: a title and the line under it, a name and its handle. */
  lines: {
    gap: { var: '--we-theme-lines-gap', fallback: 'var(--we-space-50)' },
  },

  /** The parts of one thing: an icon and its words, a dot and its label, a label and its value. */
  tight: {
    gap: { var: '--we-theme-tight-gap', fallback: 'var(--we-space-100)' },
  },

  /** Things read together: a row's avatar, name and time; a field's label and input; a set of chips. */
  related: {
    gap: { var: '--we-theme-related-gap', fallback: 'var(--we-space-200)' },
  },

  /**
   * The members of a set: a list's rows, a form's fields, a toolbar's buttons, a header's actions.
   * In a row or a column alike: the ladder from `lines` to `region` is how closely things belong,
   * never which way they run, since templates use every step both ways.
   */
  peers: {
    gap: { var: '--we-theme-peers-gap', fallback: 'var(--we-space-300)' },
  },

  /** The sections inside a card, cards in a grid, the blocks of a column: groups of things. */
  group: {
    gap: { var: '--we-theme-group-gap', fallback: 'var(--we-space-400)' },
  },

  /** A page's or panel's major blocks: the space between one card and the next, or a header and its body. */
  region: {
    gap: { var: '--we-theme-region-gap', fallback: 'var(--we-space-500)' },
  },

  /*
    Insets that are two lengths, across and down, and so a family each per axis: `p: 'item'` is the
    across length on the left and right and the down length on the top and bottom, `px: 'item'` the
    across one alone. Each axis is still one length, which is what lets four sides join into one
    declaration (see the note on padding above).
  */

  /**
   * A row in a list, an entry in a menu or a feed: the inset around its contents, and its corners.
   *
   * The corners are the item's own rather than `control`'s because a row is not pressed the way a
   * button is: a theme with pill-shaped buttons would otherwise make every nav row a capsule. A
   * design whose rows match its buttons sets `itemRadius` to the same length.
   */
  item: {
    radius: { var: '--we-theme-item-radius', fallback: 'var(--we-radius-300)' },
    paddingX: { var: '--we-theme-item-padding-x', fallback: 'var(--we-space-300)' },
    paddingY: { var: '--we-theme-item-padding-y', fallback: 'var(--we-space-200)' },
  },

  /** A header, footer or toolbar running along an edge: the inset around what it holds. */
  bar: {
    paddingX: { var: '--we-theme-bar-padding-x', fallback: 'var(--we-space-400)' },
    paddingY: { var: '--we-theme-bar-padding-y', fallback: 'var(--we-space-300)' },
  },

  /** A page's own inset from the sides of the window, across only: `px: 'gutter'`. */
  gutter: {
    paddingX: { var: '--we-theme-gutter', fallback: 'var(--we-space-400)' },
  },
} as const satisfies Record<string, Partial<Record<FamilyAxis, ThemeFamilyAxis>>>;

export type ThemeFamily = keyof typeof themeFamily;

/** The families offering a given axis — what makes the sparse matrix above a compile-time fact. */
type FamiliesWith<Axis extends string> = {
  [K in ThemeFamily]: Axis extends keyof (typeof themeFamily)[K] ? K : never;
}[ThemeFamily];

/** Names valid on `r` / `rt` / `rtl` / … */
export type SemanticRadius = FamiliesWith<'radius'>;

/** Names valid on `p` / `px` / `pt` / … — NOT on `m` or an offset, which read no family. */
export type SemanticPadding = FamiliesWith<'padding'> | FamiliesWith<'paddingX'> | FamiliesWith<'paddingY'>;

/** Names valid on `gap`. */
export type SemanticGap = FamiliesWith<'gap'>;

/** Every family name that is valid on some spacing prop. */
export type SemanticSpace = SemanticPadding | SemanticGap;

/**
 * `{ name: 'var(--theme-var, fallback)' }` for one axis — the form a resolver substitutes.
 *
 * Built here rather than in the resolver so the chain is written once and the two cannot disagree
 * about what a family means.
 */
export function semanticValues(axis: FamilyAxis): Record<string, string> {
  return Object.fromEntries(
    Object.entries(themeFamily).flatMap(([name, axes]) => {
      // Across or down, a family with one padding for every side answers too.
      const spec =
        (axes as Partial<Record<FamilyAxis, ThemeFamilyAxis>>)[axis] ??
        (axis === 'paddingX' || axis === 'paddingY'
          ? (axes as Partial<Record<FamilyAxis, ThemeFamilyAxis>>).padding
          : undefined);
      return spec ? [[name, `var(${spec.var}, ${spec.fallback})`]] : [];
    }),
  );
}
