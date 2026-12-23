/**
 * The theme vocabulary — every parameter a theme (built-in preset or user-authored) can set.
 *
 * This lived in `@we/schema-shared` because schema nodes can carry a `theme`, but schema-shared is a
 * *consumer* of the vocabulary, not its owner: the keys map onto design-system CSS custom properties,
 * which is design-system knowledge. It lives here now, beside the presets that instantiate it and the
 * mapping (`themeParametersToStyle`) that turns it into CSS; schema-shared re-exports it unchanged.
 */

import type {
  ComponentPartKey,
  ComponentSizeName,
  ComponentThemeStateKey,
  HeadingLevel,
  HeadingLevelKey,
  PaletteHue,
  RoleToken,
  SurfaceImageRole,
  ThemeScaleName,
  TypeRole,
  TypeRoleName,
} from '@we/tokens';

import type { FontFaceSetting } from './fontFaces';
import type { TextureSetting } from './texture';

/**
 * Semantic role slots a theme can override individually.
 *
 * Colour tokens are scale positions (`neutral-0` … `neutral-1000`); roles are what a component
 * *means* by a colour — "page background", "raised surface", "muted text". Every role defaults to a
 * parametric expression over the scale (see the tokens CSS), so existing and user-authored themes
 * keep working untouched — but a theme may pin any role directly, which is what a designed dark
 * theme needs: raised surfaces get *lighter* in dark rather than casting shadows, a relationship a
 * uniform lightness inversion cannot express.
 */
export type ThemeRole = RoleToken;

/**
 * A theme's role pins and its own colours, by name. The built-in roles are typed; any other name a
 * template could write (lower-case words, dashed or camelCase, not a CSS colour, a ramp position or
 * `gradient-…`) is a colour the theme adds, written as `--we-role-<name>` like the built-in ones, so
 * it is re-pointed by a `tone` and scoped with the theme as they are. A name no theme around an
 * element declares draws nothing there.
 */
export type ThemeRoles = Partial<Record<ThemeRole, string>> & { [name: string]: string | undefined };

/** A theme's type roles: the built-in ones restyled, and any it names for itself (see `typeStyles`). */
export type ThemeTypeStyles = Partial<Record<TypeRole, TypeStyle>> & { [name: string]: TypeStyle | undefined };

/**
 * The palette's settings: how vivid and how light its ten hues are as a set, and any one hue moved.
 *
 * As a group rather than ten settings per hue, because a palette is designed as a set — pastel,
 * neon, deep — and the hues are spaced to stay apart. `saturation` and `lightness` change the set's
 * character; a hue's own entry moves that hue alone.
 */
export interface PaletteSettings {
  /** 0–100, like `saturation`; falls back to the theme's `saturation`. */
  saturation?: number;
  /**
   * Points to move every palette fill's lightness by, from where each hue is most itself — positive
   * for lighter (pastel), negative for deeper. Text on the fills is corrected for contrast either
   * way, and the tints sit a step off the page, so this mostly moves the solid fills.
   */
  lightness?: number;
  /** One hue's own angle, fill lightness (0–100) or saturation (0–100, ahead of the palette's). */
  hues?: Partial<Record<PaletteHue, { hue?: number; lightness?: number; saturation?: number }>>;
}

/**
 * How one kind of text looks — see `TYPE_ROLES` in @we/tokens for the kinds and who draws each.
 *
 * Every key is optional and none has a default here: a component keeps the value it always had for
 * a key the theme leaves unset. `color` is a role (`'accent-text'`), so it follows the theme's
 * contrast corrections like any other foreground.
 */
export interface TypeStyle {
  /** A font stack: `'Bricolage Grotesque', var(--we-font-family)`. */
  family?: string;
  /**
   * A font-size token (`'200'`) or a length: `'13.5px'`. Or one per size of the component drawing
   * the role, `{ sm: '150', md: '200' }`, where one size would make every button the same; a size
   * left out keeps the component's own. Not for `heading`, which is a scale of sizes rather than one:
   * it is ignored there.
   */
  size?: string | Partial<Record<ComponentSizeName, string>>;
  /** `400`, `600`, or a token name: `'semibold'`. */
  weight?: string | number;
  /** `'-0.01em'`, or a token name: `'wide'`. */
  letterSpacing?: string;
  /** `'1.2'`, or a token name: `'snug'`. */
  lineHeight?: string;
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  /** A width-axis face's width, as `font-stretch` takes it: `'118%'`, `'condensed'`. */
  stretch?: string;
  /** The slant: a standfirst or a masthead set in `'italic'`. `'normal'` sets a role upright. */
  fontStyle?: 'normal' | 'italic' | 'oblique';
  /** A line on the words: a struck former price (`'line-through'`), or `'none'` to take one off. */
  textDecoration?: 'none' | 'underline' | 'line-through' | 'overline';
  /** A colour role, kebab-case: `'accent-text'`. */
  color?: string;
  /**
   * Headings only: each level its own — `levels: { xl: { size: '48px', weight: 800, letterSpacing:
   * '-0.02em' }, lg: { fontStyle: 'italic' }, sm: { size: '18px' } }`. Read ahead of the role's own keys by `we-text`'s
   * `heading-sm` … `heading-xl` and `display` (level `display`), and by markdown drawn as a document (`headings="document"`): its h1
   * at `xl`, h2 `lg`, h3 `md`, h4 `sm`.
   */
  levels?: Partial<Record<HeadingLevel, Partial<Record<HeadingLevelKey, string | number>>>>;
}

/**
 * One component's values, apart from its family's — the narrow tier between the system settings and
 * a theme's CSS. The keys are the family keys, so a component override is spelt the way the setting
 * it overrides is.
 */
export interface ComponentOverride {
  /** A fixed-height component's height, as a length: most useful per size (see `sizes`). */
  height?: string;
  /**
   * The least a component is wide, as a length or a size step: a badge's floor, which is its height
   * (square at its narrowest) unless set.
   */
  minWidth?: string;
  /** A radius: a length or a radius token (`'0'`, `'pill'`). */
  radius?: string;
  /** Padding: a length, a space token, or a shorthand of either. */
  padding?: string;
  /**
   * The inset at its start and end, for a component whose start padding is worked out from more than
   * the padding: a tree row's, which adds its indent to it. A length or a space token.
   */
  paddingX?: string;
  /** The space between the component's children: a length or a space token. */
  gap?: string;
  /** The width of the component's border: `'1.5px'`, or a step of the border-width scale (`'200'`). */
  borderWidth?: string;
  /**
   * The style of the border the component draws: `'solid'`, `'dashed'`, `'dotted'` or `'double'`. On a
   * component or variant that draws no border, it adds one, a hairline in the border colour unless
   * `borderWidth` and `border` say otherwise: `button: { variants: { solid: { borderStyle: 'solid', border: 'accent' } } }`.
   */
  borderStyle?: 'solid' | 'dashed' | 'dotted' | 'double';
  /**
   * Which sides of its border the component draws: `'all'`, `'none'`, a side (`'bottom'`), `'x'`,
   * `'y'`, or several (`'top bottom'`). A field drawn as an underline is `input: { borderSides: 'bottom' }`.
   * On a component that rules only some sides it moves the rule: `blockquote: { borderSides: 'top' }`.
   * A variant's sides narrow the component's; they cannot restore a side it removed.
   */
  borderSides?: string;
  /** The size of a glyph the component draws beside its words: a length or a size token (`'xs'`). */
  iconSize?: string;
  /** A shadow token (`'sm'`…`'xl'`, `'glow'`) or `'none'`. */
  shadow?: string;
  /**
   * Frosted glass: what shows through the component blurred. A length (`'16px'`), backdrop filter
   * functions (`'blur(8px) saturate(1.4)'`), or `'none'`. Give the component a translucent `fill` for
   * the blur to show: `card: { glass: '16px', fill: 'rgb(255 255 255 / 0.6)' }`.
   */
  glass?: string;
  /** The component's face: `'heading'`, `'mono'`, `'base'`, or a stack. */
  fontFamily?: string;
  /** The component's text size: a font-size step (`'250'`) or a length. */
  fontSize?: string;
  /** Its weight: `600`, or a weight name (`'semibold'`). */
  fontWeight?: string | number;
  /** Its tracking: `'0.02em'`, or a name (`'wide'`). */
  letterSpacing?: string;
  /** Its leading: `'1.3'`, or a name (`'snug'`). */
  lineHeight?: string;
  textTransform?: 'none' | 'uppercase' | 'lowercase' | 'capitalize';
  /** Its slant: `'italic'`, `'oblique'`, or `'normal'` for upright. */
  fontStyle?: 'normal' | 'italic' | 'oblique';
  /** A line on its words: `'underline'` draws every link underlined; `'none'` takes it off. */
  textDecoration?: 'none' | 'underline' | 'line-through' | 'overline';
  /** The type role the component's words are set in, in place of its own: a built-in one or the theme's own. */
  type?: TypeRoleName;
  /**
   * The component's fill: a colour role, a colour of the design's own, or a gradient, either one of
   * the theme's (`'gradient-accent'`) or written out (`'linear-gradient(135deg, #f0f, #0ff)'`). An
   * element that sets its own `bg` keeps it.
   */
  fill?: string;
  /** A colour role for the component's words. */
  text?: string;
  /** A colour role for the component's border. */
  border?: string;
  /** A colour role for the glyph the component draws beside its words, where it draws one in its own colour (a tree row's). */
  icon?: string;
  /**
   * The look under the pointer — `button: { variants: { outline: { hover: { fill: 'accent' } } } }`.
   * Read ahead of the change the component already makes there. `fill`, `text` and `shadow` set for
   * the whole component (not a variant) also add a change where it makes none: a tag that lifts
   * under the pointer is `tag: { hover: { shadow: 'sm' } }`. The border only replaces: a component
   * that keeps its border on hover keeps it.
   */
  hover?: ComponentStateOverride;
  /** The look while pressed, the same way. */
  active?: ComponentStateOverride;
  /** The look with keyboard focus, the same way. The focus ring is the theme's `focusRing`. */
  focus?: ComponentStateOverride;
  /** The look when it cannot be used, the same way. */
  disabled?: ComponentStateOverride;
  /**
   * The look of the one that is chosen: the selected tab, the current menu item, the tree row you
   * are on, a toggle button that is on. The resting keys never reach it, so `tab: { fill: 'chrome',
   * selected: { fill: 'surface' } }` is a strip of chrome tabs with the chosen one lifted.
   */
  selected?: ComponentStateOverride;
  /**
   * The look of one that has been checked rather than chosen: a table row ticked for a bulk action,
   * beside the one row that is `selected`. Unset, a checked row reads the `checked` and `onChecked`
   * roles, which are the selected pair until a theme sets them.
   */
  checked?: ComponentStateOverride;
  /**
   * A field whose value is wrong — `invalid`, or `aria-invalid="true"` — on input, textarea, number
   * input and select: `input: { invalid: { border: 'danger', fill: 'danger-soft', text: 'danger-text',
   * shadow: '0 0 0 3px danger-soft' } }`. Each key wins over the field's resting one and its hover;
   * focus keeps its ring. Unset, an invalid field draws as it always did, its focus ring in the danger
   * role inside a `we-form-field` with an error.
   */
  invalid?: ComponentStateOverride;
  /**
   * The same keys for one variant — `button: { variants: { soft: { borderWidth: '1.5px' } } }` —
   * read ahead of the component's own. A variant may carry its own `sizes` (read by `card`) and its
   * own `parts` (read by a component with parts: a compact switch's thumb), each ahead of the
   * component's.
   */
  variants?: Record<string, ComponentVariantOverride>;
  /**
   * The same keys for one size — `button: { sizes: { sm: { padding: '0 10px', radius: '8px' } } }` —
   * read ahead of the component's own and behind a variant's. A design's small button is rarely the
   * large one scaled down: its padding, corners and gap are each their own.
   */
  sizes?: Partial<Record<ComponentSizeName, Omit<ComponentOverride, 'variants' | 'sizes' | 'parts'>>>;
  /**
   * The component's parts that are not its base — `switch: { parts: { thumb: { fill: 'text', width: '14px' },
   * track: { selected: { fill: 'green' } } } }`. Which parts and keys each component reads is
   * `COMPONENT_PARTS` in @we/tokens; `selected` is the part when the component is on. A part's
   * `fill` may be a gradient, as a component's may (`'gradient-accent'`), except a slider's track and
   * range, whose fills are colour stops.
   */
  parts?: Record<string, ComponentPartOverride>;
}

/** What a theme can say about one part: the part keys, and the colours it takes when the component is on. */
/**
 * One variant's keys: the component's own, and for that variant its sizes and its parts.
 *
 * `card: { variants: { today: { sizes: { sm: { padding: '6px' } } } } }` is the small today card's
 * room, ahead of the today card's and the small card's. Only `card` reads a variant's sizes: a
 * primitive's sheet aliases one size per element, and a variant's would double them for every theme.
 * `switch: { variants: { compact: { parts: { thumb: { width: '10px' } } } } }` is the compact switch's
 * thumb, ahead of every switch's.
 */
export type ComponentVariantOverride = Omit<ComponentOverride, 'variants' | 'sizes' | 'parts'> & {
  sizes?: Partial<Record<ComponentSizeName, Omit<ComponentOverride, 'variants' | 'sizes' | 'parts'>>>;
  parts?: Record<string, ComponentPartOverride>;
};

export type ComponentPartOverride = Partial<Record<ComponentPartKey, string>> & {
  selected?: Partial<Record<ComponentPartKey, string>>;
};

/**
 * What a component override can say about one state: colour roles for `fill`, `text` and `border`,
 * a length for `borderWidth` and a shadow token for `shadow`, as for the resting keys.
 */
export type ComponentStateOverride = Partial<Record<ComponentThemeStateKey, string>>;

export type ThemeOverrides = {
  /**
   * The vocabulary version this theme was written against — see `migrate.ts`.
   *
   * Written on save, read on load. Absent means "before versioning", which is version 1.
   */
  schemaVersion?: number;

  // Named preset
  themeName?: string; // Named theme preset (e.g. 'dark', 'cyberpunk', 'retro') — sets data-we-theme attribute

  // Color. Each colour family takes a hue, a saturation and a fill lightness: `<family>Hue`,
  // `<family>Saturation`, `<family>Lightness`. A family's saturation falls back to `saturation`.
  accentHue?: number; // --we-color-accent-hue
  successHue?: number; // --we-color-success-hue
  warningHue?: number; // --we-color-warning-hue
  dangerHue?: number; // --we-color-danger-hue
  neutralHue?: number; // --we-color-neutral-hue
  /**
   * 0–100, as a number rather than a percentage string.
   *
   * OKLCH takes an absolute chroma, and `calc()` cannot turn a percentage into the unitless value
   * a chroma has to be. The range is unchanged, so the editor's slider is unaffected; `migrate.ts`
   * converts stored themes.
   */
  saturation?: number; // --we-color-saturation
  neutralSaturation?: number; // --we-color-neutral-saturation
  accentSaturation?: number; // --we-color-accent-saturation
  successSaturation?: number; // --we-color-success-saturation
  warningSaturation?: number; // --we-color-warning-saturation
  dangerSaturation?: number; // --we-color-danger-saturation
  /** The ten palette hues as a set; see `PaletteSettings`. */
  palette?: PaletteSettings;
  /**
   * How light the accent fill is, 0–100.
   *
   * The third axis of a colour, and until now the one a theme author could not reach. Hue and
   * saturation had sliders; lightness did not, because fills deliberately sit off the neutral ramp
   * (see FILL_LIGHTNESS in @we/tokens) so that a red stays red in both polarities. That is right for
   * polarity and it quietly froze the accent at one lightness for everybody.
   *
   * The cost was concrete: forking the dark theme and dragging the hue to green gave `#3a862d`, and
   * nothing in the editor could brighten it. The saturation slider only adds chroma, and the
   * lightness *range* sliders govern the neutral ramp rather than the fills — so the one control
   * that looked like it should help was the one that could not. A bright green lives at about L 75%;
   * the accent was pinned at 55%.
   *
   * Unset means the theme's own default: whatever lightness its `accent` states, or the shared
   * FILL_LIGHTNESS.accent if it states none. `danger`, `success` and `warning` have their own.
   */
  accentLightness?: number; // --we-accent-lightness
  dangerLightness?: number; // --we-danger-lightness
  successLightness?: number; // --we-success-lightness
  warningLightness?: number; // --we-warning-lightness
  /**
   * Which end of the ramp the scale starts from. The whole of "is this a dark theme".
   *
   * Replaces `multiplier`, which was only ever 1 or -1 — a boolean typed as a number — and
   * `subtractor`, which said "reflect the ramp and offset it by this much" and meant nothing to
   * anybody reading it. What an author actually wants to state is where the two ends sit, so they
   * state that.
   */
  polarity?: 'light' | 'dark';
  /**
   * How each colour family's tint, border and coloured text are drawn: `ramp` (the default) as
   * steps on its ramp; `wash` as its fill at a share of its opacity, with its text near the far end
   * of the lightness range. See `tints.ts`.
   */
  tints?: 'ramp' | 'wash';
  /**
   * The darkest and lightest lightness this theme uses, as percentages.
   *
   * Together they are also the contrast control the old model had by accident and could not reach:
   * a narrower span is a softer theme, a full 0–100 span is a stark one. `subtractor: '112%'` was
   * this, obfuscated — it meant "floor at 12%" — which is why tuning a dark theme meant guessing at
   * a number and looking.
   */
  lightnessFloor?: string;
  lightnessCeiling?: string;

  /**
   * Semantic roles: pin a role variable (`--we-role-*`) to a colour, and name the theme's own colours.
   * Roles not listed keep their parametric default over the scale.
   *
   * A value is a colour as CSS writes it (`'#2e2848'`, `'oklch(…)'`, `'var(--we-role-page)'`), a ramp
   * position (`'accent-50'`) or another role by name (`'text-muted'`, either spelling). A name that is
   * not a built-in role is the theme's own colour — `{ textStrong: '#2e2848', gutter: '#4d576a', wash:
   * 'accent-50' }` — and a template writes it, dashed, wherever it writes a role: `color: 'text-strong'`,
   * `bg: 'wash'`, a border's colour, a gradient's stop, a ring. See `ThemeRoles`.
   */
  roles?: ThemeRoles;

  // Typography
  fontFamily?: string; // --we-font-family
  /**
   * --we-theme-heading-font-family — a display face for the heading variants of `we-text`.
   *
   * Unset means headings use the body face, which is what every theme did before this existed:
   * one `fontFamily` slot for a token scale that ships three families, so "a display font for
   * headings" was reachable only through a theme's raw CSS.
   */
  headingFontFamily?: string;
  /**
   * --we-font-mono — the face code is set in.
   *
   * Separate from the body face because it is chosen for different reasons: a code block wants
   * fixed advance widths and a clear 0/O and 1/l, which is a property of the typeface rather than
   * a matter of the theme's voice. A theme that only sets `fontFamily` should not silently change
   * what a code block looks like.
   */
  monoFontFamily?: string;
  /**
   * Typefaces the theme carries, as font files in data: URLs, so a family named above can be one
   * nobody has installed. Registered when the theme is applied and withdrawn when it is not; nothing
   * is fetched. See `fontFaces.ts`.
   */
  fontFaces?: FontFaceSetting[];
  /**
   * A texture laid over everything the theme reaches — grain, or a tile the theme carries — mixed in
   * with a blend mode, as ink sits in paper. Over content, where `surfaceImages` are under it. See
   * `texture.ts`.
   */
  texture?: TextureSetting;
  letterSpacing?: string; // --we-theme-letter-spacing  (e.g. "0.05em" for airy headlines)
  lineHeight?: string; // --we-theme-line-height  (e.g. "1.5" or "relaxed")
  fontScale?: number; // scales root font-size (1 = 100%, 1.125 = 112.5%) — affects all rem-based tokens
  /**
   * How each kind of text looks: headings, body, labels, controls, badges and overlines. See
   * `TypeStyle`. `headingFontFamily`, `letterSpacing` and `lineHeight` above stay as the broad
   * settings a role falls back to.
   */
  /*
    Any other name a template could write is a type role the theme adds — `{ kicker: { family:
    'Fraunces', weight: 700, color: 'gutter' } }` — with the same keys. A template draws it as
    `we-text variant: 'kicker'`, and a component's `type: 'kicker'` sets the component's words in it.
    A name may not be a built-in role, one of we-text's own variants, or a built-in role and a dash
    (see `typeRoleNameProblem` in @we/tokens). `levels` is the heading role's alone.
  */
  typeStyles?: ThemeTypeStyles;
  /**
   * The theme's own scales, step by step: what `gap: '250'`, `fontSize: '150'` or `r: '450'` are
   * in this theme. `{ space: { '250': '10px' }, fontSize: { '50': '11px' } }`.
   *
   * This is how a theme matches a design to the pixel while the templates it dresses name only steps:
   * the design's own values go here, and a template written against the steps wears any theme's
   * exactly. Scales: `space`, `fontSize`, `radius`, `size` (glyphs and fixed boxes),
   * `componentHeight` (a control's height at each size, `xs` to `xl`), `avatarSize`,
   * `fontWeight` (`{ '600': '560' }`, or one name: `{ semibold: '560' }`), `opacity`
   * (`{ '500': '0.6' }`: every element faded to `'500'` shows 60% instead) and `borderWidth`
   * (`{ '200': '1.75px' }`: hundredths of a pixel, `'100'` the hairline; kept in `px`).
   *
   * Weights 1 to 1000, opacities 0 to 1. Lengths in `px`, `rem` or `em`. A `px` value is written as `rem`, so text size and font
   * scale still move it as they move every default step. A step left out keeps the default.
   */
  scales?: ThemeScales;
  /**
   * The theme's own shadows, step by step — layered values welcome:
   * `shadows: { md: '0 1px 3px rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1)' }`. Every `shadow: 'md'`
   * draws it. Name the `shadowColor` role (`var(--we-role-shadow-color)`) to keep the theme's shadow
   * colour. The steps run `xs` to `xxl`; `left`, `right`, `top` and `bottom` are cast off one side
   * only, for a docked panel (`left: '-6px 0 14px rgb(0 0 0 / .08)'`). `surface` is what a resting
   * surface wears: a step (`'sm'`), `'none'`, or a shadow.
   */
  shadows?: ThemeShadows;
  /**
   * The theme's own motion: a duration for each transition step (`'100'`…`'500'`) and the curves
   * (`standard`, `out` for arriving, `in` for leaving). `motion: { durations: { '200': '120ms' },
   * easings: { out: 'cubic-bezier(0.2, 0.8, 0.2, 1)' } }`. A step it names wins over `animationSpeed`.
   */
  motion?: ThemeMotion;
  /**
   * How far a filled colour (accent, success, danger…) moves under the pointer and when pressed, as
   * OKLCH lightness (0–0.3): `stateSteps: { hover: 0.03, active: 0.06 }` for a design whose hover is
   * a whisper. Which way stays the theme's business: away from the fill's label. Unset, 0.05 and
   * 0.09. A surface's hover is a role of its own (`surfaceHover`, `surfaceActive`); pin those.
   */
  stateSteps?: ThemeStateSteps;
  /**
   * The theme's own gradients, by the name a template's `bg: 'gradient-<name>'` uses:
   * `gradients: { accent: 'linear-gradient(90deg, #7c3aed, #db2777)', headline: 'linear-gradient(100deg,
   * teal-400 45%, purple-600 90%)' }`. A component's `fill`, a `we-text`'s or `we-icon`'s `gradient` and
   * a solid button's `gradient` (the accent) draw them too. Roles (`accent-soft`) and ramp positions
   * (`teal-400`) inside are the theme's colours; a palette hue's bare name (`teal`) is CSS's. `accent`
   * is drawn from the accent hue unless the theme gives its own; any other name is the theme's to add.
   */
  gradients?: ThemeGradients;
  /**
   * The scrollbar every scroll region draws: `width` (the room it takes, thumb and clearance),
   * `thumb` and `thumbHover` (a role or a colour), `track`, `radius` (a step or a family), and
   * `inset` (how far the thumb sits off the track's edges).
   */
  scrollbar?: ThemeScrollbar;
  /**
   * Components set apart from their family, by name as the component registers it (`button`,
   * `card`, `menu-item`). See `ComponentOverride`.
   */
  components?: Record<string, ComponentOverride>;

  // Shape — radius cascade: component r= prop → component theme → group theme → token default
  controlRadius?: string; // --we-theme-control-radius  (buttons, badges, tags)
  surfaceRadius?: string; // --we-theme-surface-radius  (modals, drawers, alerts, images, video, embeds)
  inputRadius?: string; // --we-theme-input-radius  (inputs, selects, textareas)
  itemRadius?: string; // --we-theme-item-radius  (a list row's or menu entry's corners, `r: 'item'`)

  /**
   * --we-theme-avatar-radius (avatars, and anything else square by construction).
   *
   * Separate from the three above rather than folded into them, because an avatar is the only
   * thing here whose box is guaranteed square — `we-avatar` sets width and height from one
   * `--we-avatar-size`. That guarantee is what makes a *percentage* radius safe: `50%` resolves
   * per-axis, so it is a circle on a square box and an ellipse on anything else. Sharing a value
   * with `surfaceRadius` would mean a theme that rounds its avatars also turns every 16:9 video
   * into an ellipse.
   *
   * Defaults to `50%`, so avatars stay circular in every theme that says nothing. A theme wanting
   * the rounded-square look sets a length here instead (`var(--we-radius-400)`).
   */
  avatarRadius?: string;
  /**
   * --we-theme-tile-radius (tiles: a space's picture, the rail's icon tiles, the add-space button).
   *
   * A proportion, as an avatar's is, since a tile is square: `30%` unless set, `0` for sharp tiles,
   * `50%` for circles. Separate from `avatarRadius` so a theme can keep its people round and its
   * places square, or the other way round.
   */
  tileRadius?: string;
  /**
   * Stroke weight, themeable at last.
   *
   * Radius had four groups and stroke had none, which left a whole axis of visual identity outside
   * the system — hairline and heavy are as much a style decision as round and square, and a theme
   * could say nothing about it.
   */
  borderWidth?: string;
  /**
   * How long a hover, press or focus takes to arrive — the ARRIVAL only.
   *
   * Departures snap by design (see STATE_TRANSITION / REST_TRANSITION in primitives/shared/helpers),
   * so this is one direction, not a duration for the pair.
   *
   * The variable has been read by every state rule of every primitive since the split was written,
   * and until now nothing could set it: the slot was wired at one end and dead at the other, exactly
   * as `--we-theme-tab-spacing` was. Themes were not locked out — the fallback is
   * `--we-transition-100`, which `animationSpeed` moves — but they could not tune interaction
   * response without also changing every other transition in the app, which are different decisions.
   */
  stateDuration?: string;
  /**
   * Focus ring thickness. A ring is a stroke, and a theme that can thicken its borders and not its
   * rings looks half-converted — which it was, until `borderWidth` made the asymmetry visible.
   */
  focusRingWidth?: string;
  /**
   * A gap between a focused thing and its ring (`'2px'`), painted in the `focusGap` role — the page
   * unless pinned. None by default: the ring sits against the edge.
   */
  focusRingOffset?: string;
  /**
   * The space under a paragraph of prose (`'24px'`, `'1.2em'`): a `we-text` set as a `p`, and the
   * paragraphs of markdown. A design's reading rhythm, which templates should not restate per node.
   * 1em under a `we-text` paragraph and 0.5em in markdown when unset.
   */
  paragraphSpacing?: string;
  /** How far a link's underline sits below its words: `'3px'`, `'0.15em'`. 2px unless set. */
  linkUnderlineOffset?: string;
  /** A link's underline thickness, at rest and under the pointer. */
  linkUnderlineThickness?: string;
  /** Whether a link underlines under the pointer and on keyboard focus. On unless `false`. */
  linkHoverUnderline?: boolean;
  /** Underline links in running text at rest. Recommended accessibility turns it on. */
  proseLinkUnderline?: boolean;

  // Density — padding/gap cascade: component p=/gap= prop → component theme → group theme → size default
  controlPaddingX?: string; // --we-theme-control-padding-x  (button / badge / tag horizontal padding)
  controlGap?: string; // --we-theme-control-gap  (button / badge internal icon-text gap)
  controlHeightOffset?: string; // --we-theme-control-height-offset  (px offset added to all fixed-height controls, e.g. '4px', '-4px')
  surfacePadding?: string; // --we-theme-surface-padding  (card / modal / drawer padding)
  surfaceGap?: string; // --we-theme-surface-gap  (card / modal / drawer child gap)
  // Named spacing: what a layout's `gap: 'lines' | 'tight' | 'related' | 'peers' | 'group' | 'region'` resolves to.
  linesGap?: string; // --we-theme-lines-gap  (the lines of one block of text)
  tightGap?: string; // --we-theme-tight-gap  (an icon and its words)
  relatedGap?: string; // --we-theme-related-gap  (things read together: a row's avatar, name, time)
  peersGap?: string; // --we-theme-peers-gap  (a set's members: list rows, form fields, toolbar buttons)
  groupGap?: string; // --we-theme-group-gap  (sections in a card, cards in a grid)
  regionGap?: string; // --we-theme-region-gap  (a page's or panel's major blocks)
  // Named insets, across and down: what `p: 'item' | 'bar'` and `px: 'gutter'` resolve to.
  itemPaddingX?: string; // --we-theme-item-padding-x  (a list row's or menu entry's inset across)
  itemPaddingY?: string; // --we-theme-item-padding-y  (… and down)
  barPaddingX?: string; // --we-theme-bar-padding-x  (a header's, footer's or toolbar's inset across)
  barPaddingY?: string; // --we-theme-bar-padding-y  (… and down)
  gutter?: string; // --we-theme-gutter  (a page's inset from the window's sides)

  /**
   * --we-theme-input-padding (input, textarea, select, number/date/colour pickers).
   *
   * A full padding shorthand rather than an x-only value like `controlPaddingX`, because textarea
   * is in this group and has no fixed height to supply the vertical from. The components have
   * consumed this variable since the cascade was written; what was missing was any way to set it,
   * so inputs had a themeable radius and un-themeable padding.
   */
  inputPadding?: string;
  /**
   * Scales the spacing tokens, independently of type.
   *
   * `fontScale` already moved spacing as a side effect, since the space tokens are in `rem` and it
   * sets the root font size — so "make this denser" was only reachable by also shrinking the text.
   * Two scales, two decisions.
   */
  spacingScale?: number;
  /** Multiplies every corner step the theme doesn't state: 0 is square, 2 twice as round. */
  radiusScale?: number;

  // Effects
  /**
   * How far a disabled control fades.
   *
   * A control rather than a role, and the distinction matters: one colour cannot serve a disabled
   * *ghost* button and a disabled *danger* one, because they start from different fills. What is
   * genuinely shared — and genuinely a design decision — is how far off "off" reads.
   */
  disabledOpacity?: number;
  /**
   * --we-theme-icon-weight — the weight every icon is drawn in unless it names its own: `thin`,
   * `light`, `regular`, `bold`, `fill` or `duotone`. A light theme's thin strokes and a playful
   * theme's filled glyphs are a decision about the whole set, not about each icon.
   */
  iconWeight?: 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone';
  /**
   * --we-theme-icon-text-scale — how large an icon sized to its words (`size: 'text'`) is, as a
   * multiple of the text's size. 1.2 by default: a glyph is drawn inside its box, so at 1em it reads
   * smaller than the letters beside it. An icon set that fills its box wants less.
   */
  iconTextScale?: number;
  /** How strong every shadow is, and which one a surface rests at — see SHADOW_INTENSITY_VALUES. */
  shadowIntensity?: 'flat' | 'subtle' | 'elevated' | 'dramatic';
  /** How bright and wide `shadow: 'glow'` is: the accent as light, for a theme that glows. */
  glowIntensity?: 'none' | 'subtle' | 'medium' | 'strong';
  surfaceOpacity?: number; // --we-theme-surface-opacity  (0–1, background alpha for surfaces)
  surfaceBlur?: number; // --we-theme-surface-blur  (px, backdrop-filter blur for frosted glass)
  /**
   * Layers laid over every surface of a kind, by surface role: `{ page: 'radial-gradient(…)' }`.
   * Gradients, and images the theme carries as `data:` URLs (at most 256 KB each); anything that
   * would fetch is dropped. See `SURFACE_IMAGE_ROLES` in @we/tokens.
   */
  surfaceImages?: Partial<Record<SurfaceImageRole, string>>;

  // Motion
  animationSpeed?: 'none' | 'fast' | 'normal' | 'slow'; // maps to --we-theme-animation-speed-preset

  /**
   * The light and dark sides of one look, so an app ships one theme rather than a pair.
   *
   * Each holds only what differs from the base — usually `polarity`, the lightness range and the role
   * pins that only hold on one side. Which side is worn is the agent's light/dark/system setting; a
   * side the theme does not have leaves the base as it is. Read with `withThemeSide` (`sides.ts`).
   */
  light?: ThemeSide;
  dark?: ThemeSide;
  /**
   * How this theme looks when somebody asks for more contrast — a block like a side, laid over the
   * general rule (`display.ts`) when their contrast preference is `more`. For a theme whose colours
   * need saying differently rather than merely firmer.
   */
  contrast?: { more?: ThemeSide };
};

/** One side of a two-sided theme: any parameter of the base, except the sides and the bookkeeping. */
export type ThemeSide = Omit<ThemeOverrides, 'light' | 'dark' | 'contrast' | 'schemaVersion' | 'themeName'>;

/** How far hover and press move a fill. See `ThemeOverrides.stateSteps`. */
export interface ThemeStateSteps {
  hover?: number;
  active?: number;
}

/** A theme's own scrollbar. See `ThemeOverrides.scrollbar`. */
export interface ThemeScrollbar {
  width?: string;
  thumb?: string;
  thumbHover?: string;
  track?: string;
  radius?: string;
  inset?: string;
}

/** A theme's own gradients, by name. See `ThemeOverrides.gradients`. */
export type ThemeGradients = Record<string, string>;

/** A theme's own durations and curves. See `ThemeOverrides.motion`. */
export interface ThemeMotion {
  durations?: Partial<Record<'100' | '200' | '300' | '400' | '500', string>>;
  easings?: Partial<Record<'standard' | 'out' | 'in', string>>;
}

/** A theme's own shadow for each step, and the one a resting surface wears. See `ThemeOverrides.shadows`. */
export type ThemeShadows = Partial<
  Record<'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl' | 'left' | 'right' | 'top' | 'bottom' | 'surface', string>
>;

/** A theme's own lengths for the steps of each scale it restates. See `ThemeOverrides.scales`. */
export type ThemeScales = Partial<Record<ThemeScaleName, Record<string, string>>>;
