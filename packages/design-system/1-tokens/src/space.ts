import type { SemanticGap, SemanticPadding } from './themeFamily.js';

/**
 * SPACE TOKEN DEFINITIONS
 * This file defines spacing tokens that serve as the source of truth for the design system.
 */

// Literal union type for numbered space values
export type SpaceToken =
  | '0'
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

// Branded type to allow both tokens and raw spacing values (px, rem, %, etc.) while preserving autocomplete
export type SpaceValue = SpaceToken | (string & {});

/**
 * Padding and gap take a theme family name as well as a length — `p: 'surface'`, `gap: 'control'`.
 *
 * Separate types rather than widening `SpaceValue`, because these are valid on padding and gap and
 * meaningless on a margin or an offset: a family says how much room a *card* puts inside itself,
 * which answers nothing about the space between it and its neighbour. Offering `m: 'surface'` in
 * autocomplete would be offering a value that resolves to nothing.
 *
 * Which families carry which axis is declared once in `themeFamily.ts`, and the reason each gap in
 * that matrix is a gap is documented there.
 */
export type PaddingValue = SpaceValue | SemanticPadding;
export type GapValue = SpaceValue | SemanticGap;

/**
 * Spacing scale from 50 to 1000.
 *
 * The defaults: a theme gives any step its own length (`scales.space` — see `themeInputs.ts`), so a
 * template names the step and the theme says how much room it is.
 *
 * The half-steps (50 to 950) are there so a design's own spacing fits the scale without two of its
 * values landing on one step. A design drawn at 2, 4, 6, 8, 10, 12, 14, 16 and 20px needs nine
 * distinct steps where the whole steps offer five, and with too few, a template could only say those
 * values as literals, which no theme reaches. The upper ones (550 to 950) are a page's rhythm: a
 * landing page drawn at 24, 28 and 32px, or with 72 and 80px sections, had nowhere to put the middle
 * value. None of the whole steps moved.
 */
export const space = {
  '0': '0rem', // 0px
  '50': '0.125rem', // 2px — hairline
  '100': '0.25rem', // 4px — micro
  '150': '0.375rem', // 6px
  '200': '0.5rem', // 8px — tight
  '250': '0.625rem', // 10px
  '300': '0.75rem', // 12px — compact
  '350': '0.875rem', // 14px
  '400': '1rem', // 16px — default
  '450': '1.25rem', // 20px
  '500': '1.5rem', // 24px — medium
  '550': '1.75rem', // 28px
  '600': '2rem', // 32px — large
  '650': '2.25rem', // 36px
  '700': '2.5rem', // 40px — xl
  '750': '2.75rem', // 44px
  '800': '3rem', // 48px — 2xl
  '850': '3.5rem', // 56px
  '900': '4rem', // 64px — 3xl
  '950': '5rem', // 80px
  '1000': '6rem', // 96px — 4xl
} satisfies Record<SpaceToken, string>;
