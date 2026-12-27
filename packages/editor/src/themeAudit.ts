/**
 * The theme audit: which declared pairs fall short of their contrast, whether the surfaces stack the
 * right way up, and whether danger and success collapse for a red-green viewer.
 *
 * Pure over the colours the roles resolve to (sampled off an element wearing the theme), so the side
 * panel's on-demand test and the studio's live check in its top bar are the same judgement, and the
 * rules can be tested without either.
 */
import {
  APCA_MINIMUM,
  apcaContrast,
  CONTRAST_MINIMUM,
  contrastRatio,
  parseColor,
  perceptualDistance,
  relativeLuminance,
  simulateVision,
} from '@we/design-utils';
import type { ThemeRole } from '@we/schema-shared';

import { CONTRAST_PAIRS } from './themeOptions';

/** The colour each role resolves to, as a CSS colour string. */
export type RoleColours = Partial<Record<string, string>>;

/** A declared pair that falls short, with both measures. */
export type ContrastFinding = (typeof CONTRAST_PAIRS)[number] & {
  ratio: number;
  required: number;
  lc: number;
  lcRequired: number;
  /** It clears WCAG 2 and falls short only on APCA. */
  apcaOnly: boolean;
};

/**
 * Every declared pair that currently fails.
 *
 * Both measures, and the stricter one governs. WCAG 2 stays because it may be the obligation. APCA is
 * here because WCAG 2 is measurably wrong in the dark — it adds a flat 0.05 to both sides, which
 * dominates the denominator against a near-black background, so a dark theme scores far better than
 * it reads. Every dark built-in passed WCAG 2 and failed APCA before the foregrounds were derived.
 */
export function measureContrast(colors: RoleColours): ContrastFinding[] {
  return CONTRAST_PAIRS.flatMap((pair) => {
    const fg = parseColor(colors[pair.fg] ?? '');
    const bg = parseColor(colors[pair.bg] ?? '');
    if (!fg || !bg) return [];
    const ratio = contrastRatio(fg, bg);
    const required = CONTRAST_MINIMUM[pair.level];
    const lc = apcaContrast(fg, bg);
    const lcRequired = APCA_MINIMUM[pair.level];
    if (ratio >= required && lc >= lcRequired) return [];
    return [{ ...pair, ratio, required, lc, lcRequired, apcaOnly: ratio >= required }];
  });
}

/**
 * The elevation ordering the built-in themes are held to. Equal is fine throughout — a flat design
 * where separation comes from borders is a design.
 */
export function measureElevation(colors: RoleColours): string[] {
  const lum = (r: ThemeRole) => {
    const c = parseColor(colors[r] ?? '');
    return c ? relativeLuminance(c) : null;
  };
  const [page, surface, raised, sunken] = (['page', 'surface', 'surfaceRaised', 'surfaceSunken'] as const).map(lum);
  if (page === null || surface === null || raised === null || sunken === null) return [];
  const out: string[] = [];
  if (surface < page) out.push('Cards sit below the page, so they read as holes rather than objects.');
  if (raised < surface) out.push('Floating panels sit below the cards they float over.');
  if (sunken > surface) out.push('Wells sit above the surface they are recessed into.');
  return out;
}

/**
 * How close danger and success sit to a red-green viewer, when close enough to read alike — advice,
 * not a failure — or null.
 */
export function statusCollapse(colors: RoleColours): number | null {
  const danger = parseColor(colors.danger ?? '');
  const success = parseColor(colors.success ?? '');
  if (!danger || !success) return null;
  const distance = perceptualDistance(simulateVision(danger, 'deuteranopia'), simulateVision(success, 'deuteranopia'));
  return distance < 0.06 ? distance : null;
}

/**
 * The contrast of one role against what it sits on, for the roles table: the first declared pair the
 * role is the foreground of, measured as a WCAG 2 ratio, and whether it clears its level.
 */
export function roleContrast(
  colors: RoleColours,
  role: ThemeRole,
): { ratio: number; passes: boolean; against: ThemeRole } | null {
  const pair = CONTRAST_PAIRS.find((p) => p.fg === role);
  if (!pair) return null;
  const fg = parseColor(colors[pair.fg] ?? '');
  const bg = parseColor(colors[pair.bg] ?? '');
  if (!fg || !bg) return null;
  const ratio = contrastRatio(fg, bg);
  return { ratio, passes: ratio >= CONTRAST_MINIMUM[pair.level], against: pair.bg };
}
