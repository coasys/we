/**
 * `tints: 'wash'`: every colour family's tint, border and text drawn as a wash of its fill.
 *
 * By default a family's `<family>Soft`, `<family>Border` and `<family>Text` are steps on its ramp
 * (`familyRoles.ts` in @we/tokens), which suits a light theme. In a dark one step 100 lands as a
 * solid plane a little off the surface, and the text step comes out nearly grey. A theme drawn with
 * see-through tints (a status panel, a role chip, a selected row showing the card through it) says
 * `tints: 'wash'`, and every family, the accent and statuses as much as the ten palette hues, is
 * drawn that way: no family has to be pinned to get the look, and none is left out of it.
 *
 * - **Tint and border** are the family's own fill at a share of its opacity, so they follow the
 *   fill wherever the theme or a person moves it, and composite over whatever they sit on.
 * - **Text** sits near the end of the lightness range away from the page, with its chroma from the
 *   family's saturation and its hue from the family's hue. It is a default rather than a pin, so
 *   the legibility pass still moves it where it does not clear its ground.
 *
 * A role the theme pins keeps its pin.
 */
import { CHROMATIC_FAMILIES, type ChromaticFamily } from '@we/tokens';

import type { ThemeOverrides, ThemeRole } from './overrides';

/** The share of the fill a tint and a border take, and where the text sits, by polarity. */
const WASH = {
  dark: { soft: 0.16, border: 0.45, textLightness: 0.8, textChromaPerSaturation: 0.0018 },
  light: { soft: 0.12, border: 0.35, textLightness: 0.48, textChromaPerSaturation: 0.0025 },
} as const;

/** One family's three washed roles. */
function familyWash(family: ChromaticFamily, polarity: 'light' | 'dark'): Partial<Record<ThemeRole, string>> {
  const w = WASH[polarity];
  const fill = `var(--we-role-${family})`;
  const roles: Partial<Record<ThemeRole, string>> = {};
  roles[`${family}Soft`] = `oklch(from ${fill} l c h / ${w.soft})`;
  roles[`${family}Border`] = `oklch(from ${fill} l c h / ${w.border})`;
  roles[`${family}Text`] =
    `oklch(${w.textLightness} calc(var(--we-color-${family}-saturation) * ${w.textChromaPerSaturation}) ` +
    `var(--we-color-${family}-hue))`;
  return roles;
}

/** Every family's washed roles for `theme`, or none when it keeps the ramp's tints. */
export function washRoles(theme: ThemeOverrides): Partial<Record<ThemeRole, string>> {
  if (theme.tints !== 'wash') return {};
  const polarity = theme.polarity ?? 'light';
  const roles: Partial<Record<ThemeRole, string>> = {};
  for (const family of CHROMATIC_FAMILIES) Object.assign(roles, familyWash(family, polarity));
  return roles;
}
