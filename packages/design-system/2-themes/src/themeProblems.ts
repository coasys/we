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
import { CSS_NAMED_COLOURS, isBuiltInRole, isRampPosition, namedColourProblem } from '@we/design-utils';
import {
  animation,
  COMPONENT_THEME_STATES,
  radius,
  role,
  shadow,
  type ThemeScaleName,
  TYPE_ROLES,
  typeRoleNameProblem,
  VARIANT_PART_COMPONENTS,
  VARIANT_SIZE_COMPONENTS,
} from '@we/tokens';

import {
  glassValue,
  GRADIENT_NAME,
  gradientValue,
  LITERAL_COLOR,
  namedColours,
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
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const isBuiltInTypeRole = (name: string) => (TYPE_ROLES as readonly string[]).includes(name);

/** The colours the theme being checked names for itself; set by `themeProblems` for the checks below. */
let named: ReadonlySet<string> = new Set();
/** The type roles it names for itself, dashed; set alongside `named`. */
let ownTypeRoles: ReadonlySet<string> = new Set();

/** A role by either spelling, one of the theme's own colours, or a colour as written. */
const isColour = (value: string): boolean =>
  LITERAL_COLOR.test(value.trim()) || has(role, camel(value.trim())) || named.has(kebab(value.trim()));

/**
 * What a role's pin may be: a colour as written, a ramp position, a role or one of the theme's own
 * colours by name, a colour CSS names, or an expression CSS reads as one (`oklch(from …)`).
 */
const isRoleValue = (value: string): boolean => {
  const v = value.trim();
  return v === '' || isColour(v) || isRampPosition(v) || CSS_NAMED_COLOURS.has(v.toLowerCase()) || /\(/.test(v);
};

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
  for (const key of ['fill', 'text', 'border', 'icon'] as const) {
    const value = override[key];
    // A resting fill may be a gradient (see `gradientValue`); a state's fill is a colour only.
    if (key === 'fill' && value && gradientValue(value)) continue;
    if (value && !isColour(value)) out.push({ path: `${path}.${key}`, problem: `"${value}" ${COLOUR}` });
  }
  if (override.type && !isBuiltInTypeRole(override.type) && !ownTypeRoles.has(kebab(override.type)))
    out.push({
      path: `${path}.type`,
      problem: `"${override.type}" is no type role: a built-in one (${TYPE_ROLES.join(', ')}) or one the theme names in typeStyles`,
    });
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
    for (const key of ['fill', 'text', 'border', 'icon'] as const) {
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

/**
 * The names a theme gives its own things, which a template may write and a built-in vocabulary does
 * not hold: its colours (`roles`), its type roles (`typeStyles`) and each component's variants
 * (`components.<name>.variants`), on either side and in its more-contrast block. Colours are dashed,
 * as a template writes them.
 */
export interface ThemeNames {
  colors: Set<string>;
  typeRoles: Set<string>;
  variants: Map<string, Set<string>>;
}

export function themeNames(theme: ThemeOverrides): ThemeNames {
  const typeRoles = new Set<string>();
  const variants = new Map<string, Set<string>>();
  for (const block of [theme, theme.light, theme.dark, theme.contrast?.more]) {
    for (const name of Object.keys(block?.typeStyles ?? {}))
      if (!isBuiltInTypeRole(name) && !typeRoleNameProblem(name)) typeRoles.add(name);
    for (const [component, override] of Object.entries(block?.components ?? {})) {
      const names = Object.keys(override?.variants ?? {});
      if (!names.length) continue;
      const set = variants.get(component) ?? new Set<string>();
      for (const name of names) set.add(name);
      variants.set(component, set);
    }
  }
  return { colors: namedColours(theme), typeRoles, variants };
}

/** Each size's keys, as a component's own are checked. */
function checkSizes(at: string, sizes: ComponentOverride['sizes'], out: ThemeProblem[]): void {
  for (const [size, keys] of Object.entries(sizes ?? {})) if (keys) checkComponent(`${at}.sizes.${size}`, keys, out);
}

/** Each part's colours, at rest and on. */
function checkParts(component: string, at: string, parts: ComponentOverride['parts'], out: ThemeProblem[]): void {
  for (const [part, keys] of Object.entries(parts ?? {})) {
    // A part paints its fill as a background, so it may be a gradient, at rest and on — except
    // where the fill is a stop in a gradient the part draws itself.
    const takesGradient = partFillTakesGradient(component, part);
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

/** Every value in `theme` that would be dropped or would draw nothing, with where it is. */
export function themeProblems(theme: ThemeOverrides): ThemeProblem[] {
  const out: ThemeProblem[] = [];
  named = namedColours(theme);
  ownTypeRoles = new Set([...themeNames(theme).typeRoles].map(kebab));

  // Its colours by name, and what each role or colour is pinned to, on either side too.
  const blocks: [string, ThemeOverrides | undefined][] = [
    ['', theme],
    ['light.', theme.light],
    ['dark.', theme.dark],
    ['contrast.more.', theme.contrast?.more],
  ];
  for (const [at, block] of blocks) {
    for (const [name, value] of Object.entries(block?.roles ?? {})) {
      const problem = isBuiltInRole(name) ? undefined : namedColourProblem(name);
      if (problem) out.push({ path: `${at}roles.${name}`, problem: `"${name}" ${problem}` });
      else if (typeof value === 'string' && !isRoleValue(value))
        out.push({
          path: `${at}roles.${name}`,
          problem: `"${value}" is not a colour, a ramp position, or a role or colour by name`,
        });
    }
  }

  for (const [name, override] of Object.entries(theme.components ?? {})) {
    if (!override) continue;
    const at = `components.${name}`;
    checkComponent(at, override, out);
    for (const [variant, keys] of Object.entries(override.variants ?? {})) {
      if (!keys) continue;
      const here = `${at}.variants.${variant}`;
      checkComponent(here, keys, out);
      checkSizes(here, keys.sizes, out);
      checkParts(name, here, keys.parts, out);
      if (keys.sizes && Object.keys(keys.sizes).length > 0 && !VARIANT_SIZE_COMPONENTS.includes(name))
        out.push({
          path: `${here}.sizes`,
          problem: `is not read: only ${VARIANT_SIZE_COMPONENTS.join(', ')} reads a variant's sizes. Give the keys in ${at}.sizes, for every ${name} of that size`,
        });
      if (
        keys.parts &&
        Object.keys(keys.parts).length > 0 &&
        !(VARIANT_PART_COMPONENTS as readonly string[]).includes(name)
      )
        out.push({
          path: `${here}.parts`,
          problem: `is not read: a variant's parts reach ${VARIANT_PART_COMPONENTS.join(', ')}, whose element names its variant. Give them in ${at}.parts, for every ${name}`,
        });
    }
    checkSizes(at, override.sizes, out);
    checkParts(name, at, override.parts, out);
  }

  // Its type roles, the built-in ones and those it names for itself, on either side too.
  for (const [at, block] of blocks) {
    for (const [typeRole, style] of Object.entries(block?.typeStyles ?? {})) {
      const nameProblem = isBuiltInTypeRole(typeRole) ? undefined : typeRoleNameProblem(typeRole);
      if (nameProblem) {
        out.push({ path: `${at}typeStyles.${typeRole}`, problem: `"${typeRole}" ${nameProblem}` });
        continue;
      }
      if (style?.color && !isColour(style.color))
        out.push({ path: `${at}typeStyles.${typeRole}.color`, problem: `"${style.color}" ${COLOUR}` });
      if (style?.levels && typeRole !== 'heading')
        out.push({
          path: `${at}typeStyles.${typeRole}.levels`,
          problem: "is dropped: levels are the heading role's alone, a scale of sizes",
        });
    }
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
