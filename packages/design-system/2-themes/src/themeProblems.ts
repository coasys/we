/**
 * What in a theme would do nothing: every value the writer drops, and every name that becomes a
 * variable nothing declares.
 *
 * The writer is forgiving on purpose — a theme comes from other people, and one bad value must not
 * take the rest down — so a mistake is silent. `fill: 'red'` is the `red` role, which does not
 * exist, so the button paints no fill; `surfaceImages: { page: 'url(https://…)' }` is dropped as a
 * fetch; `scales: { space: { '400': '1.5' } }` has no unit and is dropped. Each of those is a design
 * that converted and looks wrong with nothing saying why. This says why, and the theme schema
 * refuses a theme that has any, so a converted design fails where it is written rather than where
 * it is looked at.
 */
import { animation, COMPONENT_THEME_STATES, radius, role, shadow, type ThemeScaleName } from '@we/tokens';

import {
  glassValue,
  GRADIENT_NAME,
  gradientValue,
  LITERAL_COLOR,
  partFillTakesGradient,
  RADIUS_FAMILIES,
  scaleValue,
} from './componentStyles';
import type { ComponentOverride, ThemeOverrides } from './overrides';
import { fetchesRemotely } from './sanitiseCss';
import { isImageList } from './texture';

export interface ThemeProblem {
  /** Where, as a path into the theme: `components.button.hover.fill`. */
  path: string;
  problem: string;
}

const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);
const camel = (name: string) => name.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** A role by either spelling, or a colour as written. */
const isColour = (value: string): boolean => LITERAL_COLOR.test(value.trim()) || has(role, camel(value.trim()));

const isLength = (value: string): boolean =>
  /^-?(\d*\.?\d+)(px|rem|em|%|vw|vh|ch|ex)?$/.test(value.trim()) || /^(calc|clamp|min|max|var)\(/.test(value.trim());

const isCorner = (value: string): boolean => has(radius, value) || RADIUS_FAMILIES.includes(value) || isLength(value);
/** A corner, or one to four of them as CSS writes them (`'0 8px 8px 0'`). */
const isRadius = (value: string): boolean => {
  const corners = value.trim().split(/\s+/);
  return isCorner(value.trim()) || (corners.length <= 4 && corners.every(isCorner));
};

/** A shadow step, `glow`, `none`, or a shadow written out (it has a length in it). */
const isShadow = (value: string): boolean =>
  has(shadow, value) || value === 'glow' || value === 'none' || /\d(px|rem|em)|^var\(/.test(value);

const COLOUR = 'is not a role or a colour: a bare word is a role, and there is none by that name';

function checkComponent(
  path: string,
  override: Omit<ComponentOverride, 'variants' | 'sizes'>,
  out: ThemeProblem[],
): void {
  for (const key of ['fill', 'text', 'border'] as const) {
    const value = override[key];
    // A resting fill may be a gradient (see `gradientValue`); a state's fill is a colour only.
    if (key === 'fill' && value && gradientValue(value)) continue;
    if (value && !isColour(value)) out.push({ path: `${path}.${key}`, problem: `"${value}" ${COLOUR}` });
  }
  if (override.radius && !isRadius(override.radius))
    out.push({
      path: `${path}.radius`,
      problem: `"${override.radius}" is not a radius step, a family, a length, or up to four of them`,
    });
  if (override.shadow && !isShadow(override.shadow))
    out.push({ path: `${path}.shadow`, problem: `"${override.shadow}" is not a shadow step, glow, none or a shadow` });
  if (override.glass && !glassValue(override.glass))
    out.push({
      path: `${path}.glass`,
      problem: `"${override.glass}" is not a blur length, backdrop filter functions or none`,
    });
  for (const state of COMPONENT_THEME_STATES) {
    const keys = override[state];
    if (!keys) continue;
    for (const key of ['fill', 'text', 'border'] as const) {
      const value = keys[key];
      if (value && !isColour(value)) out.push({ path: `${path}.${state}.${key}`, problem: `"${value}" ${COLOUR}` });
    }
    if (keys.shadow && !isShadow(keys.shadow))
      out.push({
        path: `${path}.${state}.shadow`,
        problem: `"${keys.shadow}" is not a shadow step, glow, none or a shadow`,
      });
  }
}

/** Every value in `theme` that would be dropped or would draw nothing, with where it is. */
export function themeProblems(theme: ThemeOverrides): ThemeProblem[] {
  const out: ThemeProblem[] = [];

  for (const [name, override] of Object.entries(theme.components ?? {})) {
    if (!override) continue;
    const at = `components.${name}`;
    checkComponent(at, override, out);
    for (const [variant, keys] of Object.entries(override.variants ?? {}))
      if (keys) checkComponent(`${at}.variants.${variant}`, keys, out);
    for (const [size, keys] of Object.entries(override.sizes ?? {}))
      if (keys) checkComponent(`${at}.sizes.${size}`, keys, out);
    for (const [part, keys] of Object.entries(override.parts ?? {})) {
      // A part paints its fill as a background, so it may be a gradient, at rest and on — except
      // where the fill is a stop in a gradient the part draws itself.
      const takesGradient = partFillTakesGradient(name, part);
      const isPartColour = (key: string, value: string) =>
        isColour(value) || (key === 'fill' && takesGradient && gradientValue(value) !== undefined);
      const problem = (key: string, value: string) =>
        key === 'fill' && !takesGradient && gradientValue(value)
          ? `"${value}" is a gradient, and this part's fill is a colour stop in a gradient of its own: give it a colour`
          : `"${value}" ${COLOUR}`;
      for (const [key, value] of Object.entries(keys ?? {})) {
        if (key === 'selected') {
          for (const [k, v] of Object.entries((value as Record<string, string>) ?? {}))
            if (['fill', 'text', 'border'].includes(k) && v && !isPartColour(k, v))
              out.push({ path: `${at}.parts.${part}.selected.${k}`, problem: problem(k, v) });
        } else if (['fill', 'text', 'border'].includes(key) && typeof value === 'string' && !isPartColour(key, value)) {
          out.push({ path: `${at}.parts.${part}.${key}`, problem: problem(key, value) });
        }
      }
    }
  }

  for (const [typeRole, style] of Object.entries(theme.typeStyles ?? {})) {
    if (style?.color && !isColour(style.color))
      out.push({ path: `typeStyles.${typeRole}.color`, problem: `"${style.color}" ${COLOUR}` });
  }

  for (const [scale, steps] of Object.entries(theme.scales ?? {})) {
    for (const [step, value] of Object.entries(steps ?? {})) {
      if (value === '' || value === undefined) continue;
      if (!scaleValue(scale as ThemeScaleName, String(value)))
        out.push({
          path: `scales.${scale}.${step}`,
          problem: `"${value}" is dropped: a step is a length in px, rem or em, or a clamp()/min()/max()/calc() over them${scale === 'fontWeight' ? ' (a weight here: 1–1000)' : ''}`,
        });
    }
  }

  for (const [kind, image] of Object.entries(theme.surfaceImages ?? {})) {
    if (image && !isImageList(image))
      out.push({
        path: `surfaceImages.${kind}`,
        problem: 'is dropped: a surface image is gradients, or images carried as data: URLs (at most 256 KB)',
      });
  }

  for (const [name, value] of Object.entries(theme.gradients ?? {})) {
    if (!GRADIENT_NAME.test(name))
      out.push({ path: `gradients.${name}`, problem: 'is not a name: lower-case letters, digits and dashes' });
    else if (value && !gradientValue(value))
      out.push({
        path: `gradients.${name}`,
        problem: `"${value}" is not a gradient: linear-, radial- or conic-gradient(…), or several of them`,
      });
  }

  if (theme.shadows?.surface && !isShadow(theme.shadows.surface))
    out.push({ path: 'shadows.surface', problem: `"${theme.shadows.surface}" is not a shadow step, none or a shadow` });

  for (const step of Object.keys(theme.motion?.durations ?? {}))
    if (!has(animation.transition, step) || step === '0')
      out.push({ path: `motion.durations.${step}`, problem: 'is not a duration step (100–500)' });

  const bar = theme.scrollbar;
  for (const key of ['thumb', 'thumbHover', 'track'] as const) {
    const value = bar?.[key];
    if (value && !isColour(value)) out.push({ path: `scrollbar.${key}`, problem: `"${value}" ${COLOUR}` });
  }
  if (bar?.radius && !isRadius(bar.radius))
    out.push({
      path: 'scrollbar.radius',
      problem: `"${bar.radius}" is not a radius step, a family, a length, or up to four of them`,
    });

  // Anything that would fetch is dropped wherever it is.
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      if (fetchesRemotely(value))
        out.push({ path, problem: 'is dropped: a theme may not fetch (a url() other than data:)' });
    } else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) walk(inner, path ? `${path}.${key}` : key);
    }
  };
  // Fonts and textures carry data: URLs of their own and have their own checks.
  const { fontFaces: _fonts, texture: _texture, ...rest } = theme;
  walk(rest, '');

  return out;
}
