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
export type SizeName = 'xxs' | ComponentSize | 'xxl';

/**
 * The numeric size steps: 100 is 4px, so `450` is 18px and `1050` is 42px. 4px, then every pixel from 6
 * to 24px (an icon's sizes are close together, and a dot or a small mark is drawn at 6 to 9px), every
 * 2px from 24 to 48px, then 56, 64, 72, 80 and 120px.
 * Icons and avatars name a step when a name is too coarse — between `xs` (`400`) and `sm` (`600`) are
 * `425` to `575` — and a theme restates a step's length as it does a spacing step's (`scales.size`).
 */
const SIZE_STEPS = [
  '100',
  '150',
  '175',
  '200',
  '225',
  '250',
  '275',
  '300',
  '325',
  '350',
  '375',
  '400',
  '425',
  '450',
  '475',
  '500',
  '525',
  '550',
  '575',
  '600',
  '650',
  '700',
  '750',
  '800',
  '850',
  '900',
  '950',
  '1000',
  '1050',
  '1100',
  '1150',
  '1200',
  '1400',
  '1500',
  '1600',
  '1800',
  '2000',
  '3000',
] as const;
export type SizeStep = (typeof SIZE_STEPS)[number];

export type SizeToken = SizeName | SizeStep;

// Branded type to allow both tokens and raw size values (px, rem, %, etc.) while preserving autocomplete
export type SizeValue = SizeToken | (string & {});

/**
 * What each icon size name stands for: a step of the numeric scale. A theme may restate the name
 * itself (`scales.size.md`) or the step it stands for; the name reads its own first.
 */
export const SIZE_ALIASES = {
  xxs: '300', // 12px
  xs: '400', // 16px
  sm: '600', // 24px
  md: '800', // 32px
  lg: '1000', // 40px
  xl: '1200', // 48px
  xxl: '1600', // 64px
} as const satisfies Record<SizeName, SizeStep>;

/** What each avatar size name stands for, on the same numeric scale as an icon's. */
export const AVATAR_SIZE_ALIASES = {
  xxs: '400', // 16px
  xs: '600', // 24px
  sm: '800', // 32px
  md: '1000', // 40px
  lg: '1200', // 48px
  xl: '1600', // 64px
  xxl: '2000', // 80px
} as const satisfies Record<SizeName, SizeStep>;

/**
 * General component size scale (e.g., width, height, icon size): the names, then the numeric steps.
 * Written out rather than computed, as the token tables are read from this source. Each name's
 * length is its step's (see SIZE_ALIASES; a test holds the two together).
 */
export const size = {
  xxs: '0.75rem', // 12px, step 300
  xs: '1rem', // 16px, step 400
  sm: '1.5rem', // 24px, step 600
  md: '2rem', // 32px, step 800
  lg: '2.5rem', // 40px, step 1000
  xl: '3rem', // 48px, step 1200
  xxl: '4rem', // 64px, step 1600
  '100': '0.25rem', // 4px
  '150': '0.375rem', // 6px
  '175': '0.4375rem', // 7px
  '200': '0.5rem', // 8px
  '225': '0.5625rem', // 9px
  '250': '0.625rem', // 10px
  '275': '0.6875rem', // 11px
  '300': '0.75rem', // 12px
  '325': '0.8125rem', // 13px
  '350': '0.875rem', // 14px
  '375': '0.9375rem', // 15px
  '400': '1rem', // 16px
  '425': '1.0625rem', // 17px
  '450': '1.125rem', // 18px
  '475': '1.1875rem', // 19px
  '500': '1.25rem', // 20px
  '525': '1.3125rem', // 21px
  '550': '1.375rem', // 22px
  '575': '1.4375rem', // 23px
  '600': '1.5rem', // 24px
  '650': '1.625rem', // 26px
  '700': '1.75rem', // 28px
  '750': '1.875rem', // 30px
  '800': '2rem', // 32px
  '850': '2.125rem', // 34px
  '900': '2.25rem', // 36px
  '950': '2.375rem', // 38px
  '1000': '2.5rem', // 40px
  '1050': '2.625rem', // 42px
  '1100': '2.75rem', // 44px
  '1150': '2.875rem', // 46px
  '1200': '3rem', // 48px
  '1400': '3.5rem', // 56px
  '1500': '3.75rem', // 60px
  '1600': '4rem', // 64px
  '1800': '4.5rem', // 72px
  '2000': '5rem', // 80px
  '3000': '7.5rem', // 120px
} satisfies Record<SizeToken, string>;

/** Whether a size is one of the numeric steps rather than a name or a CSS length. */
export const isSizeStep = (value: string): value is SizeStep => (SIZE_STEPS as readonly string[]).includes(value);

/**
 * Border radius size scale.
 *
 * Uses a numeric scale (like spacing) for dimensional values,
 * with named tokens reserved for special non-linear values.
 */
export type RadiusToken =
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
  | '1000'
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
 * The defaults, which a theme restates step by step (`scales.radius`). Every step from 0 to 1000 is
 * here, half steps included, as on the spacing and type scales, so a step a template names on one
 * scale exists on the others (tests/steps.test.ts holds them to that).
 */
export const radius = {
  '0': '0', // 0px
  '50': '0.0625rem', // 1px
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
  '750': '1.375rem', // 22px
  '800': '1.5rem', // 24px
  '850': '1.75rem', // 28px
  '900': '2rem', // 32px
  '950': '2.25rem', // 36px
  '1000': '2.5rem', // 40px
  pill: '9999px',
  /*
    As round as the box allows: a circle on a square, a pill on anything wider or taller. Not 50%, which
    is an ellipse on any box that is not square, so a step or a tag given it drew as an oval.
  */
  full: '9999px',
} satisfies Record<RadiusToken, string>;

/** Avatar sizes by name. Each is its step's length (see AVATAR_SIZE_ALIASES). */
export const avatarSize = {
  xxs: '1rem', // 16px, step 400
  xs: '1.5rem', // 24px, step 600
  sm: '2rem', // 32px, step 800
  md: '2.5rem', // 40px, step 1000
  lg: '3rem', // 48px, step 1200
  xl: '4rem', // 64px, step 1600
  xxl: '5rem', // 80px, step 2000
} satisfies Record<SizeName, string>;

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
