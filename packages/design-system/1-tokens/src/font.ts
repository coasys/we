/**
 * FONT TOKEN DEFINITIONS
 * This file defines typography tokens that serve as the source of truth for the design system.
 */

// Literal union types for font tokens
export type FontFamilyToken = 'base' | 'mozilla' | 'boldonse' | 'mono';
/** The theme's faces, which a template names: body, display (headings) and code. */
export type ThemeFace = 'base' | 'heading' | 'mono';
export type FontFamilyValue = FontFamilyToken | ThemeFace | (string & {});
export type FontSizeToken =
  | 'base'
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
  | '950'
  | '1000';
export type FontSizeValue = FontSizeToken | (string & {});
export type FontWeightToken =
  '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900' | 'regular' | 'medium' | 'semibold' | 'bold';
export type LineHeightToken = 'none' | 'tight' | 'snug' | 'normal' | 'relaxed' | 'loose';
/**
 * A leading: a token, a ratio or a length, or `'font'`, the face's own leading (CSS `normal`). The
 * token named `normal` is WE's 1.5 and shadows the CSS keyword, so a design's `line-height: normal`
 * is written `'font'`.
 */
export type LineHeightValue = LineHeightToken | 'font' | (string & {});

/** The leading a face carries itself, CSS `normal`: what `lineHeight: 'font'` resolves to. */
export const FONT_OWN_LEADING = 'font';
export type LetterSpacingToken = 'tighter' | 'tight' | 'normal' | 'wide' | 'wider' | 'widest';
export type LetterSpacingValue = LetterSpacingToken | (string & {});

/**
 * Font family definitions.
 * These values define the typefaces used in the system.
 */
export const fontFamily = {
  base: "'DM Sans', sans-serif",
  mozilla: "'Mozilla Text', serif",
  boldonse: "'Boldonse', serif",
  /*
    The code face. A system stack rather than a webfont, so it costs nothing to ship and looks
    native everywhere; a theme wanting its own monospace overrides `--we-font-mono`.

    It existed only as a fallback before: `we-markdown` and `we-html` both read
    `var(--we-font-mono, monospace)` for a variable nothing declared, and `we-code` hardcoded
    `monospace` — so the one face a theme could not change was the one code is set in.
  */
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
} satisfies Record<FontFamilyToken, string>;

/**
 * Font size scale: the defaults, which a theme restates step by step (`scales.fontSize`). Every step
 * from 50 to 1000 is here, half steps included; the upper half steps are where a design's 22, 28,
 * 36 and 48px headings fall.
 *
 * The half-steps (50, 150, 250, 350) are for the small sizes interface type crowds into: a design
 * whose meta lines are 11px, its secondary text 12.5px and its body 13px has three sizes under the
 * whole steps' 14, and only literals to say them with otherwise. None of the whole steps moved.
 */
export const fontSize = {
  base: '16px', // Base size reference
  '50': '0.6875rem', // 11px — meta
  '100': '0.75rem', // 12px — caption / footnote
  '150': '0.8125rem', // 13px
  '200': '0.875rem', // 14px — label / secondary
  '250': '0.9375rem', // 15px
  '300': '1rem', // 16px — body (browser default)
  '350': '1.0625rem', // 17px
  '400': '1.125rem', // 18px — lead / subheading
  '450': '1.1875rem', // 19px
  '500': '1.25rem', // 20px — heading-sm
  '550': '1.375rem', // 22px
  '600': '1.5rem', // 24px — heading-md
  '650': '1.75rem', // 28px
  '700': '2rem', // 32px — heading-lg
  '750': '2.25rem', // 36px
  '800': '2.5rem', // 40px — heading-xl
  '850': '3rem', // 48px
  '900': '3.5rem', // 56px — display
  '950': '4rem', // 64px
  '1000': '4.5rem', // 72px — hero
} satisfies Record<FontSizeToken, string>;

/**
 * Font weight scale: numeric steps and the names that stand for them (WEIGHT_ALIASES). A theme
 * restates a step (`scales.fontWeight: { '600': '560' }`, for a variable face whose 600 is too heavy)
 * or one name alone.
 */
export const fontWeight = {
  '100': '100',
  '200': '200',
  '300': '300',
  '400': '400',
  '500': '500',
  '600': '600',
  '700': '700',
  '800': '800',
  '900': '900',
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} satisfies Record<FontWeightToken, string>;

/** What each weight name stands for; a test holds the table above to it. */
export const WEIGHT_ALIASES = { regular: '400', medium: '500', semibold: '600', bold: '700' } as const;

/**
 * Line height scale.
 * Named presets for common line-height values.
 */
export const lineHeight = {
  none: '1',
  tight: '1.25',
  snug: '1.375',
  normal: '1.5',
  relaxed: '1.625',
  loose: '2',
} satisfies Record<LineHeightToken, string>;

/**
 * Letter spacing scale.
 * Named presets for common letter-spacing values.
 */
export const letterSpacing = {
  tighter: '-0.05em',
  tight: '-0.025em',
  normal: '0',
  wide: '0.025em',
  wider: '0.05em',
  widest: '0.1em',
} satisfies Record<LetterSpacingToken, string>;

/**
 * Complete font token object that combines all typography categories.
 * This is the main export for consumers who need typography tokens.
 */
export const font = {
  family: fontFamily,
  size: fontSize,
  weight: fontWeight,
  lineHeight,
  letterSpacing,
};
