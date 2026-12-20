import type {
  ColorValue,
  FontFamilyValue,
  FontSizeValue,
  FontWeightToken,
  GapValue,
  LetterSpacingValue,
  LineHeightValue,
  PaddingValue,
  RadiusValue,
  ShadowValue,
  SpaceValue,
  ToneName,
  ZIndexValue,
} from '@we/tokens';

/**
 * The conditions a state bag applies under: the element's own pointer, focus, press and disabled,
 * its hover group's (`groupHover`, see `hoverGroup`) and its being the current one (`current`).
 */
export type ElementState = 'groupHover' | 'hover' | 'current' | 'focus' | 'active' | 'disabled';
export type Display =
  | 'block'
  | 'inline'
  | 'inline-block'
  | 'flex'
  | 'inline-flex'
  | 'grid'
  | 'inline-grid'
  | 'flow-root'
  | 'contents'
  | 'table'
  | 'table-row'
  | 'table-cell'
  | 'list-item'
  | 'none';
/** How an element may mix with what is behind it: `mix-blend-mode`'s keywords. */
export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';
export type FlexDirection = 'row' | 'row-reverse' | 'column' | 'column-reverse';
export type FlexMainAxis = 'start' | 'center' | 'end' | 'between' | 'around' | 'even';
export type FlexCrossAxis = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export type Position = 'static' | 'relative' | 'absolute' | 'fixed' | 'sticky';
export type Overflow = 'visible' | 'hidden' | 'clip' | 'scroll' | 'auto' | 'overlay';
/** `start` and `end` follow the writing direction: the left and right of a left-to-right page. */
export type TextAlign = 'start' | 'end' | 'left' | 'center' | 'right' | 'justify';
export type FontWeight = FontWeightToken | 'light' | 'normal' | 'bolder';
/**
 * The CSS cursor keywords. Unlike spacing or colour, this isn't a design decision with a
 * curated token set — it's a closed list defined by the spec, so the type carries all of
 * it. The previous four values meant drag handles (`ew-resize`, `row-resize`, `grab`) had
 * to reach for the `styles` escape hatch to say something the DS prop should express.
 */
export type Cursor =
  | 'auto'
  | 'default'
  | 'none'
  | 'context-menu'
  | 'help'
  | 'pointer'
  | 'progress'
  | 'wait'
  | 'cell'
  | 'crosshair'
  | 'text'
  | 'vertical-text'
  | 'alias'
  | 'copy'
  | 'move'
  | 'no-drop'
  | 'not-allowed'
  | 'grab'
  | 'grabbing'
  | 'all-scroll'
  | 'col-resize'
  | 'row-resize'
  | 'n-resize'
  | 'e-resize'
  | 's-resize'
  | 'w-resize'
  | 'ne-resize'
  | 'nw-resize'
  | 'se-resize'
  | 'sw-resize'
  | 'ew-resize'
  | 'ns-resize'
  | 'nesw-resize'
  | 'nwse-resize'
  | 'zoom-in'
  | 'zoom-out';
/** A step of the opacity scale, in thousandths: `'500'` is half. See `opacity` in @we/tokens. */
export type OpacityStep =
  | '50'
  | '100'
  | '150'
  | '200'
  | '250'
  | '300'
  | '350'
  | '400'
  | '450'
  | '500'
  | '550'
  | '600'
  | '650'
  | '700'
  | '750'
  | '800'
  | '850'
  | '900'
  | '950';
export type TextDecoration = 'underline' | 'line-through' | 'overline' | 'none';
export type TextTransform = 'uppercase' | 'lowercase' | 'capitalize' | 'none';
export type WhiteSpace = 'normal' | 'nowrap' | 'pre' | 'pre-wrap' | 'pre-line' | 'break-spaces';
/**
 * Where a line may break inside a word that does not fit.
 *
 * `anywhere` is the design system's default, and the distinction from `break-word` is the whole
 * reason this prop exists rather than being left to the raw `styles` escape hatch. Both break in the
 * same *places*; only `anywhere` also reduces the element's min-content width. A flex item and a
 * `1fr` grid track are both sized by min-content, so under `break-word` an unbreakable string still
 * pushes its container — and everything above it — wider than the viewport, which is precisely the
 * failure the default is here to prevent.
 *
 * `word-break: break-all` — break every word at the line edge, including ones that would have fit —
 * is deliberately not offered here. It is a different statement, right for a dense column of hashes
 * and wrong for prose, and on a bare identifier (which is what every site reaching for it in this
 * repo held) it renders identically to `anywhere`. The raw `styles` escape hatch remains for the
 * case that genuinely wants it.
 */
export type OverflowWrap = 'normal' | 'break-word' | 'anywhere';
export type PointerEvents = 'none' | 'auto';
export type Visibility = 'hidden' | 'visible' | 'collapse';
export type ScrollbarWidth = 'auto' | 'thin' | 'none';
export type ScrollbarGutter = 'auto' | 'stable' | 'stable both-edges';
export type Placement =
  | 'top'
  | 'bottom'
  | 'left'
  | 'right'
  | 'top-start'
  | 'top-end'
  | 'bottom-start'
  | 'bottom-end'
  | 'left-start'
  | 'left-end'
  | 'right-start'
  | 'right-end';

export interface DesignSystemProps {
  /**
   * The colour family this element and everything in it draws with — a semantic family (`accent`,
   * `success`, `warning`, `danger`, `neutral`) or a palette hue (`red` … `pink`). It re-points the
   * accent's roles inside the element, so a component drawing with `accent` draws with the tone, its
   * label, tint, text, border, states, focus ring and glow included. Status uses the semantic
   * families; categories use the palette.
   */
  tone?: ToneName;
  bg?: ColorValue;
  /**
   * A picture or a gradient over the fill. It replaces the image a theme lays on the fill's surface
   * role (`surfaceImages`), so `'none'` is the way to have a surface's colour without its image —
   * a page drawing light of its own over part of itself, and plain page below.
   */
  bgImage?: string;
  bgFit?: 'cover' | 'contain';
  bgPosition?: string;
  /** 0–1, matches `opacity`'s convention. Fades bgImage only, via a translucent tint overlay — leaves bg/content untouched. */
  bgImageOpacity?: number;
  /** Tint color the image fades toward as bgImageOpacity decreases. Defaults to the element's own `bg` if set. */
  bgImageTint?: ColorValue;
  color?: ColorValue;

  // Visual Effects
  /**
   * A step of the opacity scale (`'500'` is half; thousandths, every 0.05), which a theme restates
   * (`scales.opacity`); else 0–1, or a `var()` so a theme can own the value — which is how the
   * disabled fade is themeable without inventing a colour role that could not serve a ghost button
   * and a danger one at once. A template names a step: a number is a fade no theme can reach.
   */
  opacity?: number | OpacityStep | `var(${string})`;
  /**
   * `width style colour`. The width may be a step of the border-width scale (`'200 solid accent'` is
   * 2px, which a theme restates; `'100'` is the hairline), or a length (`1px` is the hairline too).
   */
  border?: string;
  borderColor?: ColorValue;
  borderTop?: string;
  borderRight?: string;
  borderBottom?: string;
  borderLeft?: string;
  /** A step of the border-width scale (`'200'` is 2px), or CSS (`'2px 0'`). */
  borderWidth?: string;
  shadow?: ShadowValue;
  ring?: string;
  transform?: string;
  /**
   * Where this sits in the coordinate space it was placed in, and how far it is turned.
   *
   * `x` and `y` are offsets from where the element would otherwise be; `rotate` is degrees
   * clockwise about its own centre. A bare number is px for the offsets and degrees for the
   * rotation; a string is passed through verbatim and must carry its own unit (`'2rem'`,
   * `'0.25turn'`).
   *
   * ### Why these are props rather than a `transform` string
   *
   * The three compose into `transform` and could always have been written as one — `transform:
   * 'translate(40px, 120px) rotate(-3deg)'` works today. What that spelling costs is everything
   * downstream of it: a raw transform is opaque to the inspector, which cannot offer a rotation
   * handle without parsing CSS; opaque to an LLM editing one component of it; and composed by hand
   * against whatever scale the surface is already applying, which is where the shears come from.
   * Numbers are the form every one of those consumers wants.
   *
   * ### Why translate rather than `top` / `left`
   *
   * Four independent reasons, and any one of them decides it. Positioning offsets **do not tier**
   * (see `mdUpProps`), so translate is the only spelling of "move it" that responds to a
   * breakpoint at all. It composes with rotation and scale in one property rather than fighting
   * them. It is compositor-friendly — no layout on a drag frame. And it stays correct inside a
   * scaled surface, where a pixel offset would be measured in the wrong units.
   *
   * ### Two things to know
   *
   * A **percentage resolves against the element's own size**, not its parent's — that is what
   * `translate` does, and it is rarely what somebody writing `x: '50%'` means. Give a coordinate a
   * length.
   *
   * Setting any of them makes the element a **containing block** for absolutely positioned
   * descendants, as any transform does.
   *
   * An explicit `transform` still applies, after these: the element is placed and turned, and then
   * whatever else it asked for happens in that frame.
   */
  x?: number | string;
  y?: number | string;
  rotate?: number | string;
  /**
   * How the element is drawn: CSS filter functions — `grayscale(1)`, `sepia(0.4) contrast(1.2)`,
   * `blur(4px)`, `drop-shadow(0 2px 6px rgb(0 0 0 / 0.3))` — or `none`.
   *
   * With `hoverProps: { filter: 'none' }` a photograph printed in grey comes up in colour under the
   * pointer; bound to a record (`filter: { $: "row.mono ? 'grayscale(1)' : 'none'" }`) each picture
   * keeps its own treatment. Only the functions: a `url()` would name an SVG filter somewhere else,
   * which is a fetch, so a value with one (or with a backslash, which can spell one) is dropped.
   */
  filter?: string;
  /**
   * How the element mixes with what is behind it (`mix-blend-mode`): `multiply` lays ink on paper —
   * black type stays black, white goes clear — and `screen` the light equivalent. `normal` by default.
   */
  blend?: BlendMode;
  /**
   * Where the element is cut (`clip-path`): one basic shape — `polygon(0 0, 100% 0, 100% 70%, 85% 100%,
   * 0 100%)`, `inset(0 0 12px 0 round 8px)`, `circle(50%)`, `ellipse(…)`, `path('M0 0 …')` — perhaps
   * with its reference box, or `none`. What is cut away takes no pointer and shows what is behind.
   * Shapes only: no `url()`.
   */
  clip?: string;
  /**
   * Grows or shrinks the element as drawn, from `transformOrigin`: `1.02` for a card that lifts
   * under the pointer (`hoverProps: { scale: 1.02 }`), `0.96` for a pressed one. Composes with
   * `x`/`y`/`rotate` into one `transform`; its neighbours do not move.
   */
  scale?: number | string;
  /** The point `scale` and `rotate` work from: `'center'` (the default), `'top left'`, `'50% 100%'`. */
  transformOrigin?: string;
  /**
   * What shows through the element is drawn through this (`backdrop-filter`): `'blur(12px)'` for
   * frosted glass over a picture, `'blur(8px) saturate(1.4)'`. Give the element a translucent `bg`
   * or nothing shows. Functions only: a `url()` is dropped.
   */
  backdropFilter?: string;
  transition?: string;

  // Typography
  textAlign?: TextAlign;
  fontFamily?: FontFamilyValue;
  fontWeight?: FontWeight;
  fontSize?: FontSizeValue;
  lineHeight?: LineHeightValue;
  letterSpacing?: LetterSpacingValue;
  textDecoration?: TextDecoration;
  textTransform?: TextTransform;
  /**
   * How wide a face with a width axis is set: `'118%'`, or a keyword such as `'condensed'`. A face
   * without one ignores it.
   */
  fontStretch?: string;
  whiteSpace?: WhiteSpace;
  overflowWrap?: OverflowWrap;
  /** `italic` for a quotation or a title set in italic; `normal` undoes one inherited. */
  fontStyle?: 'normal' | 'italic' | 'oblique';
  /**
   * How numbers are drawn (`font-variant-numeric`): `'tabular-nums'` so a column of figures, a clock
   * or a count lines up digit under digit; `'oldstyle-nums'`, `'slashed-zero'`, `'diagonal-fractions'`.
   */
  fontVariantNumeric?: string;
  /** What a line cut short ends with (`text-overflow`): `'ellipsis'`. Needs `whiteSpace: 'nowrap'` and `overflow: 'hidden'`. */
  textOverflow?: 'clip' | 'ellipsis';
  /**
   * At most this many lines, the last ending in an ellipsis — on any element with words in it. Hides
   * what overflows; `display` and `overflow` are set for it unless the element sets its own.
   */
  lineClamp?: number;

  // Interaction
  /** Whether a person can select the text in it: `'none'` on a control's label, `'all'` on a code to copy. */
  userSelect?: 'auto' | 'none' | 'text' | 'all';
  cursor?: Cursor;
  pointerEvents?: PointerEvents;
  visibility?: Visibility;

  // Layout
  width?: string;
  height?: string;
  minWidth?: string;
  minHeight?: string;
  maxWidth?: string;
  /**
   * Width to height, as CSS writes it — `'16 / 9'`, `'1'`. The box keeps that shape at whatever width
   * it is given, before anything inside it has loaded: a film's frame, a square tile.
   */
  aspectRatio?: string;
  /**
   * Make this box the one container units measure: inside it, `cqw` and `cqi` are shares of its
   * width. A card sized in its own width — its corner marks, its type — then scales as one piece, and a
   * quarter-size copy nested inside it lays itself out by the same rule.
   *
   * Like a surface, the box's width can no longer depend on what is inside it, so give it a width
   * from outside (a grid track, `width`, `flex`). It is not a surface: `mdUpProps` inside it still
   * answer to the surface around it.
   */
  containerUnits?: boolean;
  maxHeight?: string;
  display?: Display;
  direction?: FlexDirection;
  ax?: FlexMainAxis | FlexCrossAxis;
  ay?: FlexMainAxis | FlexCrossAxis;
  wrap?: boolean;
  gap?: GapValue;
  /** The gap between rows alone, a space token or a length — over `gap` on that axis. */
  rowGap?: GapValue;
  /** The gap between columns alone, a space token or a length — over `gap` on that axis. */
  columnGap?: GapValue;
  /**
   * The columns of a `display: 'grid'` box, as CSS writes them (`'240px 1fr'`, `'repeat(3, 1fr)'`),
   * or a count for that many equal columns.
   */
  gridColumns?: string | number;
  /** The rows of a `display: 'grid'` box, as CSS writes them: `'auto 1fr auto'`. */
  gridRows?: string;
  /**
   * Named areas of a `display: 'grid'` box, one string per row: `['head head', 'side main']`. A
   * child takes one with `gridArea: 'main'`.
   */
  gridAreas?: string[] | string;
  /** Which columns of its grid the element spans: `'1 / 3'`, `'span 2'`, `'1 / -1'` for the full width. */
  gridColumn?: string;
  /** Which rows of its grid the element spans: `'span 2'`, `'2 / 4'`. */
  gridRow?: string;
  /** The named area of its grid the element sits in (see `gridAreas`), or `'row / col / row-end / col-end'`. */
  gridArea?: string;
  /**
   * Scrolling stops on children rather than anywhere (`scroll-snap-type`): `'x mandatory'` for a
   * carousel, `'y proximity'` for a feed of full cards. The children say where with `scrollSnapAlign`.
   */
  scrollSnap?: string;
  /** Where this child stops a snapping scroller (`scroll-snap-align`): `'start'`, `'center'`, `'end'`. */
  scrollSnapAlign?: 'start' | 'center' | 'end' | 'none';
  /**
   * Where the element sits on its line or in its table row (`vertical-align`). For an inline
   * element in running text (an inline-block badge, an icon beside a word), and for a
   * `display: 'table-cell'` box, whose content `'middle'` centres in a row taller than it is.
   * It does nothing in a flex or grid parent: there, `ay` on the parent or `alignSelf` says it.
   */
  verticalAlign?: 'baseline' | 'top' | 'middle' | 'bottom' | 'text-top' | 'text-bottom';
  /** `flex`: `1` (or `'1'`) to take the room left, `'0 0 240px'` for a fixed basis. */
  flex?: string | number;
  /**
   * `flex-shrink`. The shorthand `flex` can express this, but only by also committing to a
   * grow and basis — this is for the common "just don't let it shrink" case, which the
   * codebase previously had to write through the `styles` escape hatch.
   */
  flexShrink?: number | string;
  alignSelf?: string;
  overflow?: Overflow;
  overflowX?: Overflow;
  overflowY?: Overflow;
  scrollbarWidth?: ScrollbarWidth;
  scrollbarGutter?: ScrollbarGutter;
  /**
   * CSS `zoom`: draws the element and everything in it at this scale — text, icons, padding and
   * gaps together — while it keeps the width its parent gives it. `0.7` makes a dense panel.
   */
  zoom?: number | string;
  zIndex?: ZIndexValue;
  position?: Position;
  top?: string;
  right?: string;
  bottom?: string;
  left?: string;

  // Margin
  m?: SpaceValue;
  ml?: SpaceValue;
  mr?: SpaceValue;
  mt?: SpaceValue;
  mb?: SpaceValue;
  mx?: SpaceValue;
  my?: SpaceValue;

  // Padding
  p?: PaddingValue;
  pl?: PaddingValue;
  pr?: PaddingValue;
  pt?: PaddingValue;
  pb?: PaddingValue;
  px?: PaddingValue;
  py?: PaddingValue;

  // Radius
  r?: RadiusValue;
  rt?: RadiusValue;
  rb?: RadiusValue;
  rl?: RadiusValue;
  rr?: RadiusValue;
  rtl?: RadiusValue;
  rtr?: RadiusValue;
  rbr?: RadiusValue;
  rbl?: RadiusValue;

  /**
   * Raw CSS applied to the component's own element, for what the props above cannot say.
   *
   * Declared here rather than per-component because it is part of the shared prop surface: the
   * layout components have honoured it for a long time, `designSystemKeys` has always listed it, and
   * the prop tables document it. Only the type was missing — so primitives typed it away, accepted
   * it at runtime, and dropped it. A `--we-resize-handle-line: transparent` meant to suppress a
   * divider silently drew one.
   *
   * Applied last, so it genuinely overrides a DS prop setting the same property.
   */
  styles?: Record<string, string | number>;

  // Dynamic styles for states
  hoverProps?: Partial<DesignSystemProps>;
  activeProps?: Partial<DesignSystemProps>;
  focusProps?: Partial<DesignSystemProps>;
  disabledProps?: Partial<DesignSystemProps>;

  /**
   * Marks this element as a hover group: while the pointer is anywhere on it, or keyboard focus is
   * anywhere inside it, the `groupHoverProps` of the elements inside it apply. A comment that shows
   * its reply button when you are over the comment, not only over the button's own row.
   */
  hoverGroup?: boolean;
  /**
   * What changes while the nearest `hoverGroup` around this element is under the pointer or holds
   * keyboard focus. The same shape as `hoverProps`, answering for an ancestor instead of the element
   * itself: `{ opacity: '0', groupHoverProps: { opacity: '1' } }` reveals an affordance on its row.
   * It never needs JavaScript state (`local.pointerOnRow`) to say it.
   */
  groupHoverProps?: Partial<DesignSystemProps>;
  /**
   * This element is the current one of a set: the chosen row of a list, the page a nav item leads
   * to, the day picked in a calendar. Says so to assistive technology (`aria-current`), and draws
   * it in the theme's `selected` fill and `onSelected` words unless `currentProps` says otherwise,
   * so what "chosen" looks like is the theme's to decide, once, for every list.
   */
  current?: boolean;
  /** What changes while `current` is true (or `aria-current` is set). Replaces the theme's look. */
  currentProps?: Partial<DesignSystemProps>;

  /**
   * Values that take over from this width up — the responsive axis.
   *
   * A prop bag per tier, deliberately the same shape as `hoverProps` and friends, because it is the
   * same idea on a different axis: a partial set of props that applies under a condition. `*Props`
   * = partial-prop-bag is already a rule anyone reading a schema knows, and it keeps these
   * discoverable next to the states in the generated declarations.
   *
   * ```
   * { direction: 'column', gap: '300', mdUpProps: { gap: '500' } }
   * ```
   *
   * **Measured against the nearest surface, not the window.** A template renders inside a docked
   * panel, an editor preview pane and a phone, and the viewport is the wrong subject in two of
   * those. See `$surface`.
   *
   * Cascading-through is automatic: at `lg`, something set only in `smUpProps` still applies,
   * because each tier's declaration falls back through the one below it.
   *
   * A tier may turn a box round: `direction: 'row'` in the bag of a `Column` stacks it on a phone and
   * lays it out in a row from there up, with `ax` and `ay` still meaning across and down.
   *
   * ### Why `mdUpProps` and not `mdProps`
   *
   * `md` is already a *size* value on some fifteen primitives (`size="md"`), so `mdProps` reads as
   * "medium-size props". `Up` also settles the question every responsive system gets asked — whether
   * a tier means at-this-width or below-it — in the name, where it cannot be forgotten.
   *
   * ### Why states and tiers do not cross
   *
   * There is no `mdUpHoverProps`. Crossing them turns four states by four tiers into sixteen
   * prefixes of generated CSS on every component, to serve a case that is rare enough that nobody
   * here has wanted it yet. `*UpProps` sets base values at that width; `hoverProps` applies at all
   * widths.
   *
   * ### What a tier bag does *not* cover
   *
   * **`position`, `top`, `right`, `bottom` and `left` do not tier.** They typecheck here — the bag
   * is `Partial<DesignSystemProps>`, so it accepts every prop — and they are filtered out before
   * any variable is written, on both component families. `mdUpProps: { left: '300px' }` therefore
   * validates, renders, and does nothing at all.
   *
   * The exclusion is deliberate and shared with the state bags; see `POSITIONING_VAR_SUFFIXES` in
   * `@we/design-utils` for why. It is recorded here because that is a fact about the tier axis a
   * caller has no other way to learn: the type cannot express it, and the failure is silent.
   *
   * **Move something at a breakpoint with `x` / `y` / `rotate` instead.** They compose into
   * `transform`, which does tier — as do `width`, `height` and `zIndex`.
   */
  smUpProps?: Partial<DesignSystemProps>;
  mdUpProps?: Partial<DesignSystemProps>;
  lgUpProps?: Partial<DesignSystemProps>;
}

/**
 * What content inside a popover dispatches to close the popover it is in.
 *
 * Bubbling and composed, so it crosses the shadow boundaries between a control and the panel it was
 * slotted into. `we-popover` listens for it; `SignalControl` raises it once a reaction is written,
 * because a control that has finished what it was opened for should not go on sitting over the row
 * it belongs to.
 *
 * Here rather than in either of them because both ends need the same word, and they are in
 * different packages: the primitive cannot be imported for its VALUES (its type entry is a global
 * declaration file, not a module), and a string literal written out twice across a package boundary
 * is how the next silent mismatch starts. A `toggle` from a tooltip closing a popover that could
 * not tell it from its own is the version of that mistake this codebase has already paid for.
 */
export const POPOVER_DISMISS = 'we-popover-dismiss';
