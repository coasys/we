/**
 * The variables `:root` works out from a theme's settings — and so the ones every theme has to
 * re-declare wherever it is applied.
 *
 * ## Why a list rather than each generator writing its own
 *
 * A custom property is worked out where it is *declared* and inherited as a finished value.
 * `--we-border-width: var(--we-theme-border-width, 1px)` sits on `:root`, so a space's theme or a
 * node's theme setting `--we-theme-border-width` on its own wrapper changed nothing below it: the
 * width had already been settled a level up. The same was true of the focus ring, every spacing step
 * and, through `rem`, every font size. Themes applied anywhere but the document silently lost four
 * settings, and the only fix anybody had found was restating one alias at a time.
 *
 * So the dependents are listed once, here. The token CSS declares them on `:root` from this list,
 * and `@we/themes` re-declares the same entries on every element a theme is applied to. A variable
 * that depends on a theme setting and is not in this list is the bug this exists to prevent; the
 * themes package's scoping test fails when a setting changes nothing inside a scoped wrapper.
 */
import { borderWidth, borderWidths } from './border.js';
import { CHROMATIC_FAMILIES, familySaturationDefault, familySaturationVar } from './families.js';
import { fontSize, fontWeight, WEIGHT_ALIASES } from './font.js';
import { opacity } from './opacity.js';
import { shadow } from './shadow.js';
import { AVATAR_SIZE_ALIASES, avatarSize, componentHeight, radius, size, SIZE_ALIASES } from './size.js';
import { space } from './space.js';

/**
 * The scales a theme can restate step by step, and the variable each step reads first.
 *
 * A template names a step (`gap: '250'`) and the theme says what that step is: Slate's `250` can be
 * 10px while another theme's is 12px. That is what lets one template wear any theme's look exactly,
 * and match a design to the pixel, with nothing about the look written into the template. A step a
 * theme leaves unset keeps the default from the token table.
 *
 * `pill` and `full` are not steps a theme restates: they mean a shape (a stadium, an ellipse), not a
 * size. Zero stays zero.
 */
export const THEME_SCALES = {
  space: { tokens: space, prefix: 'space' },
  fontSize: { tokens: fontSize, prefix: 'font-size' },
  radius: { tokens: radius, prefix: 'radius' },
  size: { tokens: size, prefix: 'size' },
  componentHeight: { tokens: componentHeight, prefix: 'component-height' },
  avatarSize: { tokens: avatarSize, prefix: 'avatar-size' },
  fontWeight: { tokens: fontWeight, prefix: 'font-weight' },
  opacity: { tokens: opacity, prefix: 'opacity' },
  borderWidth: { tokens: borderWidths, prefix: 'border-width' },
} as const;
export type ThemeScaleName = keyof typeof THEME_SCALES;

const UNTHEMED_STEPS = new Set(['0', 'base', 'pill', 'full']);

/** The steps of a scale a theme may restate. */
export const themeScaleSteps = (scale: ThemeScaleName): string[] =>
  Object.keys(THEME_SCALES[scale].tokens).filter((step) => !UNTHEMED_STEPS.has(step));

/** The variable a theme writes for one step: `--we-theme-space-250`. */
export const themeScaleVar = (scale: ThemeScaleName, step: string): string =>
  `--we-theme-${THEME_SCALES[scale].prefix}-${step}`;

/** A step's length: the theme's, else the default. */
const stepValue = (scale: ThemeScaleName, step: string, value: string): string =>
  UNTHEMED_STEPS.has(step) ? value : `var(${themeScaleVar(scale, step)}, ${value})`;

/*
  A name that stands for a numeric step — an icon or avatar size (SIZE_ALIASES), a weight
  (`semibold` is 600, WEIGHT_ALIASES): it reads the theme's value for the name first, then the
  step's, so a theme can move one name or every use of a step.
*/
const ALIASES: Partial<Record<ThemeScaleName, { names: Record<string, string>; into: string }>> = {
  size: { names: SIZE_ALIASES, into: 'size' },
  avatarSize: { names: AVATAR_SIZE_ALIASES, into: 'size' },
  fontWeight: { names: WEIGHT_ALIASES, into: 'font-weight' },
};
const stepAlias = (scale: ThemeScaleName, step: string): string | undefined => {
  const alias = ALIASES[scale];
  const target = alias?.names[step];
  return target && `var(${themeScaleVar(scale, step)}, var(--we-${alias.into}-${target}))`;
};

/**
 * How much a theme applied below the document scales its text, set only there.
 *
 * At the document a theme's `fontScale` sets the root font size, which every `rem` follows, so this
 * stays unset (1). Below it, `rem` cannot move — it is the root's — so the theme sets this instead
 * and the font-size and spacing steps multiply by it. Never both: the two would compound.
 */
export const SCOPED_FONT_SCALE_VAR = '--we-theme-scoped-font-scale';

const scoped = `var(${SCOPED_FONT_SCALE_VAR}, 1)`;

/**
 * A text length in pixels, written so it follows the reader's text size: `'15px'` becomes
 * `calc(0.9375rem * var(--we-theme-scoped-font-scale, 1))`, which is 15px until the text size moves.
 *
 * A design states its type in pixels, and a template or theme that kept them drew text the text-size
 * preference could not reach: every step and every `rem` grew, and a `fontSize: '15px'` stayed put,
 * beside text that had grown around it. Sixteen, because `rem` is the root's size before any scale.
 * Anything that is not a plain pixel length is returned as it is.
 */
export function textLength(value: string): string {
  const match = /^(\d*\.?\d+)px$/.exec(value.trim());
  if (!match || parseFloat(match[1]) === 0) return value;
  return `calc(${Math.round((parseFloat(match[1]) / 16) * 1e6) / 1e6}rem * ${scoped})`;
}

/** A step that is zero stays a plain zero: scaling nothing is still nothing. */
const isZero = (value: string): boolean => parseFloat(value) === 0;

export const THEME_DERIVED_VARIABLES: Readonly<Record<string, string>> = {
  '--we-border-width': `var(--we-theme-border-width, ${borderWidth})`,
  '--we-focus-ring-width': 'var(--we-theme-focus-ring-width, 2px)',
  '--we-focus-ring-offset': 'var(--we-theme-focus-ring-offset, 0px)',
  // Elevation, built from the shadowColor role and the theme's strength — see shadow.ts.
  ...Object.fromEntries(Object.entries(shadow).map(([step, value]) => [`--we-shadow-${step}`, value])),
  // Each family's saturation, which falls back to the theme's (or the palette's) until a theme sets
  // the family's own.
  ...Object.fromEntries(
    CHROMATIC_FAMILIES.map((family) => [familySaturationVar(family), familySaturationDefault(family)]),
  ),
  // The ends of the lightness ramp, which a theme's polarity and range move.
  '--we-color-white': 'oklch(var(--we-color-lightness-0) 0 var(--we-color-neutral-hue))',
  '--we-color-black': 'oklch(var(--we-color-lightness-1000) 0 var(--we-color-neutral-hue))',
  // Spacing carries its own scale, so a denser layout does not have to mean smaller text, and the
  // scoped font scale, so a space theme's larger text gets the room it gets at the document.
  ...Object.fromEntries(
    Object.entries(space).map(([step, value]) => [
      `--we-space-${step}`,
      isZero(value) ? value : `calc(${stepValue('space', step, value)} * var(--we-theme-spacing-scale, 1) * ${scoped})`,
    ]),
  ),
  // `base` is a reference value, not a step anything paints with.
  ...Object.fromEntries(
    Object.entries(fontSize)
      .filter(([step]) => step !== 'base')
      .map(([step, value]) => [`--we-font-size-${step}`, `calc(${stepValue('fontSize', step, value)} * ${scoped})`]),
  ),
  // Corners, which a theme restates by step, or moves all at once with `radiusScale` — shadcn's one
  // `--radius` that every corner follows. The factor reaches the defaults, never a step the theme
  // states itself, and not the shapes (`pill`, `full`) or zero.
  ...Object.fromEntries(
    Object.entries(THEME_SCALES.radius.tokens).map(([step, value]) => [
      `--we-${THEME_SCALES.radius.prefix}-${step}`,
      UNTHEMED_STEPS.has(step) || isZero(value)
        ? stepValue('radius', step, value)
        : stepValue('radius', step, `calc(${value} * var(--we-theme-radius-scale, 1))`),
    ]),
  ),
  // The fixed sizes, the weights, the opacities and the stroke widths, restated by step like the
  // scales above. Not scaled: a control's height, a weight, a fade or a stroke is the theme's to say outright.
  ...Object.fromEntries(
    (['size', 'componentHeight', 'avatarSize', 'fontWeight', 'opacity', 'borderWidth'] as const).flatMap((scale) =>
      Object.entries(THEME_SCALES[scale].tokens).map(([step, value]) => [
        `--we-${THEME_SCALES[scale].prefix}-${step}`,
        stepAlias(scale, step) ?? stepValue(scale, step, value),
      ]),
    ),
  ),
};
