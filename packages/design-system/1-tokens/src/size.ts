/**
 * SIZE TOKEN DEFINITIONS
 * This file defines size tokens that serve as the source of truth for the design system.
 *
 * - `size`: General component sizing (e.g., width, height)
 * - `radius`: Border radius sizing
 * - `avatarSize`: Avatar component sizing
 */

/** Universal component size scale used by all component size props */
export type ComponentSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

// Extended dimensional scale — includes extremes for raw CSS sizing
export type SizeToken = 'xxs' | ComponentSize | 'xxl';

// Branded type to allow both tokens and raw size values (px, rem, %, etc.) while preserving autocomplete
export type SizeValue = SizeToken | (string & {});

/**
 * General component size scale (e.g., width, height, icon size).
 */
export const size = {
  xxs: '0.75rem', // 12px
  xs: '1rem', // 16px
  sm: '1.5rem', // 24px
  md: '2rem', // 32px
  lg: '2.5rem', // 40px
  xl: '3rem', // 48px
  xxl: '4rem', // 64px
} satisfies Record<SizeToken, string>;

/**
 * Border radius size scale.
 *
 * Uses a numeric scale (like spacing) for dimensional values,
 * with named tokens reserved for special non-linear values.
 */
export type RadiusToken =
  | '0'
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
  | '800'
  | '900'
  | 'pill'
  | 'full';

/**
 * Radius values that name a theme *family* rather than a size — see `themeFamily.ts`, which is the
 * one place these are declared and from which this and its padding and gap counterparts derive.
 *
 * Kept out of the `radius` scale itself — a scale position is a length, these are indirections —
 * and out of the theme editor's shared radius list, since `avatar` resolves to a percentage and is
 * only safe on a box guaranteed square.
 */
export type { SemanticRadius } from './themeFamily.js';
import type { SemanticRadius } from './themeFamily.js';

// Branded type to allow both tokens and raw radius values (px, rem, %, etc.) while preserving autocomplete
export type RadiusValue = RadiusToken | SemanticRadius | (string & {});

/**
 * The defaults, which a theme restates step by step (`scales.radius`). The half-steps fill the gaps a
 * design's corners fall into (3, 5, 7, 10, 14 and 18px), as the spacing scale's do.
 */
export const radius = {
  '0': '0', // 0px
  '100': '0.125rem', // 2px
  '150': '0.1875rem', // 3px
  '200': '0.25rem', // 4px
  '250': '0.3125rem', // 5px
  '300': '0.375rem', // 6px
  '350': '0.4375rem', // 7px
  '400': '0.5rem', // 8px
  '450': '0.625rem', // 10px
  '500': '0.75rem', // 12px
  '550': '0.875rem', // 14px
  '600': '1rem', // 16px
  '650': '1.125rem', // 18px
  '700': '1.25rem', // 20px
  '800': '1.5rem', // 24px
  '900': '2rem', // 32px
  pill: '9999px',
  full: '50%',
} satisfies Record<RadiusToken, string>;

export const avatarSize = {
  xxs: '1rem', // 16px
  xs: '1.5rem', // 24px
  sm: '2rem', // 32px
  md: '2.5rem', // 40px
  lg: '3rem', // 48px
  xl: '4rem', // 64px
  xxl: '5rem', // 80px
} satisfies Record<SizeToken, string>;

/**
 * Component height scale.
 * Used for buttons, inputs, selects, badges, and other sized components
 * to ensure consistent heights across the design system.
 */
export const componentHeight = {
  xs: '1.5rem', // 24px
  sm: '2rem', // 32px
  md: '2.5rem', // 40px
  lg: '3rem', // 48px
  xl: '3.5rem', // 56px
} satisfies Record<ComponentSize, string>;
