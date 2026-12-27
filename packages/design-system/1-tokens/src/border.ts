/**
 * BORDER TOKEN DEFINITIONS
 * This file defines border tokens that serve as the source of truth for the design system.
 * Note: Border radius tokens are in size.ts (RadiusToken/RadiusValue).
 *
 * Border colours are roles — `border`, `border-strong`, `border-hover` and each family's
 * `<family>-border` — and live with the other roles in role.ts. There were two scale positions here
 * as well, `neutral-100` and `neutral-200`, which nothing read and a theme could not follow.
 */

/**
 * Border width specification.
 * Defines the standard border width used throughout the system.
 */
export const borderWidth = '1px';

/**
 * BORDER WIDTHS — a stroke's weight, as steps a theme restates (`scales.borderWidth`).
 *
 * A step is the width in hundredths of a pixel: `'200'` is 2px, `'150'` 1.5px. `'100'` is the theme's
 * hairline, `--we-border-width`, so a theme that thickens its hairline moves it with every 1px border.
 * A template names a step for a heavier rule (`border: '200 solid accent'`, `borderWidth: '300'`), and
 * a design whose rules are 1.75px says so once, in its theme. Not scaled by the text size: a stroke is
 * a stroke at any size.
 */
export const borderWidths = {
  '50': '0.5px',
  '100': 'var(--we-border-width)',
  '150': '1.5px',
  '200': '2px',
  '250': '2.5px',
  '300': '3px',
  '400': '4px',
  '500': '5px',
  '600': '6px',
  '800': '8px',
} as const;

export type BorderWidthStep = keyof typeof borderWidths;

/** Whether a string is a step of the border-width scale. */
export const isBorderWidthStep = (value: string): value is BorderWidthStep => value in borderWidths;

/**
 * Complete border token object that combines all border categories.
 * This is the main export for consumers who need full border tokens.
 */
export const border = {
  width: borderWidth,
};
