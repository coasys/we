/**
 * A theme's type roles and component overrides, as variables.
 *
 * Both are written as plain variables and read by components through chains declared where the
 * component draws (see `componentChain` in @we/tokens), so nothing here has to know which components
 * exist. A component a module registers tomorrow reads `components.<its name>` the day it ships.
 *
 * Values are authored the way the matching family setting is: a token name where the family takes
 * one (`'semibold'`, `'300'`, `'pill'`), a role name for a colour, otherwise raw CSS. Unknown words
 * pass through as CSS, so `'600'` and `'0.02em'` work without a token.
 */
import {
  isBuiltInRole,
  namedColourProblem,
  resolveBorderWidth,
  resolveFontFamily,
  safeBackdropFilter,
  themeColourWords,
} from '@we/design-utils';
import {
  animation,
  BORDER_SIDE_WORDS,
  component,
  COMPONENT_PARTS,
  COMPONENT_SIZES,
  COMPONENT_THEME_STATE_KEYS,
  COMPONENT_THEME_STATES,
  type ComponentPartKey,
  componentPartVar,
  componentSizeVar,
  componentThemeVar,
  font,
  FONT_OWN_LEADING,
  GLOW_SHADOW,
  HEADING_LEVEL_KEYS,
  HEADING_LEVELS,
  headingLevelVar,
  radius,
  roleTakes,
  shadow,
  size,
  space,
  textLength,
  THEME_SCALES,
  themeFamily,
  type ThemeScaleName,
  themeScaleSteps,
  themeScaleVar,
  TYPE_ROLE_KEYS,
  TYPE_ROLE_PARENTS,
  TYPE_ROLES,
  type TypeRole,
  type TypeRoleKey,
  typeRoleNameProblem,
  typeRoleSizeVar,
  typeRoleVar,
} from '@we/tokens';

import type { ComponentOverride, ThemeOverrides } from './overrides';

/**
 * A shadow token as the value a component reads. `glow` has no variable of its own — it is written
 * out where it is drawn, so `tone` can colour it (see `GLOW_SHADOW`) — and passed through as the
 * bare word it was a `box-shadow` of nothing. A shadow written out may colour itself with a role or
 * one of the theme's own colours by name, in either spelling: `'0 0 0 3px danger-soft'`,
 * `'0 0 12px markGlow'` (see `themeColourWords`).
 */
const resolveShadow = (value: string): string =>
  value === 'glow' ? GLOW_SHADOW : has(shadow, value) ? `var(--we-shadow-${value})` : themeColourWords(value);

const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const has = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);

/**
 * A colour as a theme names it: a role by name, either spelling (`'surfaceRaised'`), or a colour of
 * the design's own (`'#1d1d1f'`, `'rgb(0 0 0 / .4)'`, `'oklch(…)'`, `'color-mix(…)'`, `'transparent'`).
 * A converted design's one-off colour should not need a role invented for it; before this, a literal
 * became `var(--we-role-#1d1d1f)`, which resolves to nothing and painted no colour at all.
 */
export const LITERAL_COLOR =
  /^(#[0-9a-f]{3,8}$|(rgba?|hsla?|oklch|oklab|lab|lch|hwb|color|color-mix|var)\(|transparent$|currentcolor$)/i;
/**
 * Frosted glass as the backdrop filter it draws: a length is a blur (`'12px'` → `blur(12px)`), `'0'`
 * and `'none'` are none, and filter functions (`'blur(8px) saturate(1.4)'`) are taken as written when
 * they are safe. Anything else is no glass.
 */
export const glassValue = (value: string): string | undefined => {
  const v = value.trim();
  if (v === '0' || v === 'none') return 'none';
  if (/^\d*\.?\d+(px|rem|em)$/.test(v)) return `blur(${v})`;
  return safeBackdropFilter(v);
};

/** What a theme's gradient may be called: the word after `gradient-` in `bg: 'gradient-<name>'`. */
export const GRADIENT_NAME = /^[a-z][a-z0-9-]*$/;

/**
 * A fill that is a gradient, as the image CSS draws: one of the theme's named gradients
 * (`'gradient-accent'`) or a gradient written out (`'linear-gradient(…)'`). Undefined for a colour.
 */
export const gradientValue = (value: string): string | undefined => {
  const v = value.trim();
  if (/^gradient-[a-z0-9-]+$/.test(v)) return `var(--we-${v})`;
  return /^(repeating-)?(linear|radial|conic)-gradient\(/i.test(v) ? v : undefined;
};
const roleColor = (value: string): string =>
  LITERAL_COLOR.test(value.trim()) ? value.trim() : `var(--we-role-${kebab(value)})`;

/**
 * The colours a theme names for itself, dashed: every name in its `roles`, on either side and in its
 * more-contrast block, that is not a built-in role and that a template could write.
 */
export function namedColours(theme: ThemeOverrides): Set<string> {
  const names = new Set<string>();
  for (const block of [theme, theme.light, theme.dark, theme.contrast?.more])
    for (const name of Object.keys(block?.roles ?? {}))
      if (!isBuiltInRole(name) && !namedColourProblem(name)) names.add(kebab(name));
  return names;
}

/** The shape families a radius may name instead of a size, as the DS `r` prop accepts. */
export const RADIUS_FAMILIES: string[] = Object.entries(themeFamily).flatMap(([name, axes]) =>
  'radius' in axes ? [name] : [],
);

const resolveCorner = (value: string): string => {
  if (has(radius, value)) return `var(--we-radius-${value})`;
  const family = (themeFamily as Record<string, { radius?: { var: string } }>)[value]?.radius;
  if (family) return `var(${family.var})`;
  return value;
};

/**
 * A corner, or one to four as CSS writes them (`'0 8px 8px 0'`: a blockquote rounded on the side away
 * from its rule), each a step, a family or a length.
 */
const resolveRadius = (value: string): string => {
  const corners = value.trim().split(/\s+/);
  return corners.length > 1 && corners.length <= 4 && !/[(]/.test(value)
    ? corners.map(resolveCorner).join(' ')
    : resolveCorner(value.trim());
};

/** A glyph's size: a size token where it names one (`'xs'`), else the length given. */
const resolveSize = (value: string): string => (has(size, value) ? `var(--we-size-${value})` : value);

/** Each part of a padding or gap shorthand, a space token where it names one. */
const resolveSpace = (value: string): string =>
  value
    .split(/\s+/)
    .map((part) => (has(space, part) ? `var(--we-space-${part})` : part))
    .join(' ');

const TYPE_VALUE: Record<TypeRoleKey, (value: string) => string> = {
  family: (v) => v,
  // A role's size or leading in pixels follows the reader's text size (see `textLength`).
  size: (v) => (has(font.size, v) ? `var(--we-font-size-${v})` : textLength(v)),
  weight: (v) => (has(font.weight, v) ? `var(--we-font-weight-${v})` : v),
  letterSpacing: (v) => (has(font.letterSpacing, v) ? `var(--we-letter-spacing-${v})` : v),
  // `'font'` is the face's own leading, CSS `normal` (the token `normal` is WE's 1.5).
  lineHeight: (v) =>
    v === FONT_OWN_LEADING ? 'normal' : has(font.lineHeight, v) ? `var(--we-line-height-${v})` : textLength(v),
  textTransform: (v) => v,
  stretch: (v) => v,
  fontStyle: (v) => v,
  textDecoration: (v) => v,
  color: roleColor,
};

/**
 * Write every type role: `--we-type-heading-weight: 300` where the theme sets it, `initial` where it
 * does not.
 *
 * All of them, because a theme may be applied below another (a space's inside the app's). One that says
 * nothing of its headings' colour otherwise inherited the colour the theme around it gave its own.
 * `initial` is a custom property with no value, which each reader answers with its own fallback.
 */
export function writeTypeStyles(theme: ThemeOverrides, into: Record<string, string>): void {
  // The built-in roles, every one, and the roles the theme names for itself (`kicker`), each written
  // the same way: `--we-type-kicker-weight`. A name a template could not write is left out.
  const own = Object.keys(theme.typeStyles ?? {}).filter(
    (name) => !(TYPE_ROLES as readonly string[]).includes(name) && !typeRoleNameProblem(name),
  );
  for (const role of [...TYPE_ROLES, ...own]) {
    const style = theme.typeStyles?.[role];
    for (const key of Object.keys(TYPE_ROLE_KEYS) as TypeRoleKey[]) {
      if (!roleTakes(role, key)) continue;
      const value = style?.[key];
      // A size per component size is written to its own variables, and the role's one size is left
      // unset: what a size the map leaves out falls back to is the component's own.
      const perSize = key === 'size' && typeof value === 'object' && value !== null;
      const flat = perSize ? undefined : (value as string | number | undefined);
      // A role with a parent (an eyebrow's overline) reads the parent's key where it has none of its own.
      const parent = TYPE_ROLE_PARENTS[role as TypeRole];
      const unset = (name: string) => (parent ? `var(${name})` : 'initial');
      into[typeRoleVar(role, key)] =
        flat === undefined || flat === '' ? unset(typeRoleVar(parent ?? role, key)) : TYPE_VALUE[key](String(flat));
      if (key !== 'size') continue;
      for (const size of COMPONENT_SIZES) {
        const one = perSize ? (value as Partial<Record<string, string>>)[size] : undefined;
        into[typeRoleSizeVar(role, size)] =
          one === undefined || one === '' ? unset(typeRoleSizeVar(parent ?? role, size)) : TYPE_VALUE.size(one);
      }
    }
  }
  // A heading per level: `heading: { levels: { xl: { size: '48px', weight: 800 } } }`. Every level's
  // keys are written, `initial` where unset, for the reason every role's are (see above).
  const levels = theme.typeStyles?.heading?.levels;
  for (const level of HEADING_LEVELS) {
    for (const key of HEADING_LEVEL_KEYS) {
      const value = levels?.[level]?.[key];
      into[headingLevelVar(level, key)] =
        value === undefined || value === '' ? 'initial' : TYPE_VALUE[key](String(value));
    }
  }
}

/** A length a scale step may be: a number with `px`, `rem` or `em`. Anything else is dropped. */
const SCALE_LENGTH = /^(\d*\.?\d+)(px|rem|em)$/;

/**
 * A fluid length: `clamp()`, `min()`, `max()` or `calc()` over numbers in the units a layout uses —
 * a design's `clamp(1.5rem, 2.5vw + 1rem, 3rem)` heading. Every word inside has to be one of those
 * functions or units, so nothing else (a `var()`, a `url()`) rides in.
 */
const FLUID = /^(clamp|min|max|calc)\(.*\)$/i;
const FLUID_WORDS = new Set([
  'clamp',
  'min',
  'max',
  'calc',
  'px',
  'rem',
  'em',
  'vw',
  'vh',
  'vi',
  'vb',
  'vmin',
  'vmax',
  'cqi',
  'cqw',
  'cqh',
  'cqb',
  'svh',
  'dvh',
  'lvh',
]);
const isFluid = (value: string): boolean =>
  FLUID.test(value) &&
  /^[\d.\s+\-*/,()a-z%]*$/i.test(value) &&
  (value.match(/[a-z]+/gi) ?? []).every((word) => FLUID_WORDS.has(word.toLowerCase()));

/**
 * One step's length as written: `px` as `rem`, so a person's text size and the theme's font scale
 * move a theme's own steps exactly as they move the defaults (which are all `rem`). Sixteen, because
 * `rem` is the root's size before any font scale, and the defaults were written against it.
 */
function scaleLength(value: string): string | undefined {
  const trimmed = value.trim();
  // A fluid step's pixels are written as `rem` too, for the same reason a plain step's are.
  if (isFluid(trimmed))
    return trimmed.replace(/(\d*\.?\d+)px/g, (_, n: string) => `${Math.round((parseFloat(n) / 16) * 1e6) / 1e6}rem`);
  const match = SCALE_LENGTH.exec(trimmed);
  if (!match) return undefined;
  const [, n, unit] = match;
  return unit === 'px' ? `${Math.round((parseFloat(n) / 16) * 1e6) / 1e6}rem` : `${n}${unit}`;
}

/** A weight, 1 to 1000, as CSS takes it; anything else is not a weight. */
function weightValue(value: string): string | undefined {
  const n = Number(value.trim());
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? String(n) : undefined;
}

/** An opacity, 0 to 1; anything else is not one. */
function opacityValue(value: string): string | undefined {
  const n = Number(value.trim());
  return value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 1 ? String(n) : undefined;
}

/**
 * A stroke's width, as written: `px` stays `px`, since a stroke is a stroke at any text size (the
 * defaults are `px` too). Only a plain, non-negative length; anything else is not one.
 */
function strokeValue(value: string): string | undefined {
  const match = SCALE_LENGTH.exec(value.trim());
  return match && parseFloat(match[1]) >= 0 ? `${match[1]}${match[2]}` : undefined;
}

/**
 * One step's value: a weight for the weight scale, an opacity for the opacities, a stroke for the
 * border widths, a length for the rest.
 */
export const scaleValue = (scale: ThemeScaleName, value: string): string | undefined =>
  scale === 'fontWeight'
    ? weightValue(value)
    : scale === 'opacity'
      ? opacityValue(value)
      : scale === 'borderWidth'
        ? strokeValue(value)
        : scaleLength(value);

/**
 * Write every step of every scale: the theme's length where it gives one, `initial` where not.
 *
 * All of them, as with the type roles: a theme applied inside another (a space's, inside the app's)
 * must not keep the outer theme's steps where it says nothing, or a space in the default theme inside
 * Slate would draw its gaps at Slate's spacing. `initial` lets each step fall back to its default.
 */
export function writeScales(theme: ThemeOverrides, into: Record<string, string>): void {
  for (const scale of Object.keys(THEME_SCALES) as ThemeScaleName[]) {
    const given = theme.scales?.[scale];
    for (const step of themeScaleSteps(scale)) {
      const raw = given?.[step];
      const value = raw === undefined || raw === '' ? undefined : scaleValue(scale, String(raw));
      into[themeScaleVar(scale, step)] = value ?? 'initial';
    }
  }
}

/**
 * The type keys a component reads, by the CSS property's name, and the role key each comes from.
 * `type: 'label'` on a component points each of these at the label role's variable.
 */
export const COMPONENT_TYPE_PROPERTIES: Record<string, TypeRoleKey> = {
  fontFamily: 'family',
  fontSize: 'size',
  fontWeight: 'weight',
  letterSpacing: 'letterSpacing',
  lineHeight: 'lineHeight',
  textTransform: 'textTransform',
  fontStretch: 'stretch',
  fontStyle: 'fontStyle',
  textDecoration: 'textDecoration',
};

function writeOverride(
  component: string,
  override: Omit<ComponentOverride, 'variants' | 'sizes'>,
  variant: string | undefined,
  into: Record<string, string>,
  name: (key: string) => string = (key) => componentThemeVar(component, key, variant),
): void {
  const set = (key: string, value: string | undefined) => {
    if (value !== undefined && value !== '') into[name(key)] = value;
  };
  set('height', override.height);
  set('minWidth', override.minWidth && resolveSize(override.minWidth));
  set('radius', override.radius && resolveRadius(override.radius));
  set('padding', override.padding && resolveSpace(override.padding));
  set('paddingX', override.paddingX && resolveSpace(override.paddingX));
  set('gap', override.gap && resolveSpace(override.gap));
  set('borderWidth', override.borderWidth && resolveBorderWidth(override.borderWidth));
  // One component's words, where swapping its whole type role would say too much.
  set('fontFamily', override.fontFamily && resolveFontFamily(override.fontFamily));
  set('fontSize', override.fontSize && TYPE_VALUE.size(override.fontSize));
  set('fontWeight', override.fontWeight !== undefined ? TYPE_VALUE.weight(String(override.fontWeight)) : undefined);
  set('letterSpacing', override.letterSpacing && TYPE_VALUE.letterSpacing(override.letterSpacing));
  set('lineHeight', override.lineHeight && TYPE_VALUE.lineHeight(override.lineHeight));
  set('textTransform', override.textTransform);
  set('fontStyle', override.fontStyle);
  set('textDecoration', override.textDecoration);
  set('borderStyle', override.borderStyle);
  /*
    `borderSides: 'bottom'` → the other three sides at no width. A side named keeps its own, and is
    marked drawn (`--we-theme-<c>-border-bottom-drawn: 1`), so a component that rules only some sides
    (a blockquote's left) draws a side it never drew, `blockquote: { borderSides: 'top' }`.
  */
  if (override.borderSides) {
    const named = new Set(override.borderSides.split(/\s+/).flatMap((word) => BORDER_SIDE_WORDS[word] ?? []));
    for (const side of BORDER_SIDE_WORDS.all)
      set(`border${side}${named.has(side) ? 'Drawn' : 'Width'}`, named.has(side) ? '1' : '0px');
  }
  set('iconSize', override.iconSize && resolveSize(override.iconSize));
  set('shadow', override.shadow && resolveShadow(override.shadow));
  set('glass', override.glass ? glassValue(override.glass) : undefined);
  // A gradient fill is an image, written to its own variable (see `themeFillImage` in @we/primitives).
  const fillImage = override.fill ? gradientValue(override.fill) : undefined;
  if (fillImage) set('fillImage', fillImage);
  else set('fill', override.fill && roleColor(override.fill));
  set('border', override.border && roleColor(override.border));
  set('icon', override.icon && roleColor(override.icon));
  // The role a component's words are set in, under the component's own type keys: `type: 'caption'`
  // with `fontWeight: 600` is the caption at 600.
  if (override.type) {
    for (const [property, key] of Object.entries(COMPONENT_TYPE_PROPERTIES)) {
      const own = (override as Record<string, unknown>)[property];
      if (own === undefined || own === '') set(property, `var(${typeRoleVar(override.type, key)})`);
    }
  }
  // An explicit `text` wins over the colour the type role brings with it.
  set(
    'text',
    override.text ? roleColor(override.text) : override.type && `var(${typeRoleVar(override.type, 'color')})`,
  );
  // `hover: { fill }` → `--we-theme-button--outline-hover-fill`.
  for (const state of COMPONENT_THEME_STATES) {
    for (const key of COMPONENT_THEME_STATE_KEYS) {
      const value = override[state]?.[key];
      if (!value) continue;
      set(
        `${state}-${key}`,
        key === 'borderWidth' ? resolveBorderWidth(value)! : key === 'shadow' ? resolveShadow(value) : roleColor(value),
      );
    }
  }
}

/**
 * A theme's own shadows: `shadows: { md: '0 2px 4px rgb(0 0 0 / .12), 0 8px 16px rgb(0 0 0 / .08)' }`
 * restates `--we-shadow-md`, so every `shadow: 'md'` is the design's, layers and all. `surface` is
 * what a resting surface wears (`--we-theme-shadow`, which `shadowIntensity` otherwise picks): a step,
 * `'none'` or a shadow of its own.
 *
 * Written after the derived variables, which restate the default steps wherever a theme applies.
 */
export function writeShadows(theme: ThemeOverrides, into: Record<string, string>): void {
  const shadows = theme.shadows;
  if (!shadows) return;
  for (const step of Object.keys(shadow) as (keyof typeof shadow)[]) {
    const value = shadows[step];
    // Its colour may be a role or one of the theme's own colours by name, in either spelling:
    // `'0 1px 3px gutter'`, `'0 0 12px markGlow'`.
    if (value) into[`--we-shadow-${step}`] = themeColourWords(value);
  }
  if (shadows.surface) into['--we-theme-shadow'] = resolveShadow(shadows.surface);
}

/**
 * A theme's own scrollbar: `scrollbar: { width: '8px', thumb: 'border-strong', thumbHover: '#888',
 * track: 'transparent', radius: 'pill', inset: '2px' }`. Each restates the variable the one
 * scrollbar ruleset reads (`scrollbarRules` in @we/tokens), so every scroll region, in the document
 * and in every shadow root, draws it.
 *
 * Every one is written, the default where the theme says nothing, so a theme applied inside another
 * draws its own bar rather than the outer theme's.
 */
export function writeScrollbar(theme: ThemeOverrides, into: Record<string, string>): void {
  const bar = theme.scrollbar ?? {};
  const defaults = component.scrollbar;
  into['--we-scrollbar-width'] = bar.width || defaults.width;
  into['--we-scrollbar-thumb-background'] = bar.thumb ? roleColor(bar.thumb) : defaults.thumbBackground;
  into['--we-scrollbar-thumb-hover-background'] = bar.thumbHover
    ? roleColor(bar.thumbHover)
    : 'var(--we-scrollbar-thumb-background)';
  into['--we-scrollbar-background'] = bar.track ? roleColor(bar.track) : defaults.background;
  into['--we-scrollbar-thumb-border-radius'] = bar.radius ? resolveRadius(bar.radius) : defaults.thumbBorderRadius;
  into['--we-scrollbar-thumb-inset'] = bar.inset || defaults.thumbInset;
}

/**
 * A theme's own motion: `motion: { durations: { '200': '120ms' }, easings: { out: 'cubic-bezier(.2,.8,.2,1)' } }`
 * restates `--we-transition-<step>` and `--we-ease-<name>`, which every transition in the design
 * system reads. Written after `animationSpeed`, so a step it names wins over the preset's.
 */
export function writeMotion(theme: ThemeOverrides, into: Record<string, string>): void {
  for (const [step, value] of Object.entries(theme.motion?.durations ?? {}))
    if (value && has(animation.transition, step) && step !== '0') into[`--we-transition-${step}`] = value;
  for (const [name, value] of Object.entries(theme.motion?.easings ?? {}))
    if (value && has(animation.easing, name)) into[`--we-ease-${name}`] = value;
}

/**
 * The parts whose fill is a colour stop inside a gradient the part draws itself (a slider's track
 * and the range it has filled), so a gradient there would draw nothing. Every other part paints its
 * fill as a background, which takes a gradient as readily as a colour.
 */
export const COLOUR_ONLY_PART_FILLS: ReadonlySet<string> = new Set(['slider.track', 'slider.range']);

/** Whether `component.part`'s fill may be a gradient (see `gradientValue`). */
export const partFillTakesGradient = (component: string, part: string): boolean =>
  !COLOUR_ONLY_PART_FILLS.has(`${component}.${part}`);

/** One part key as the value its part reads: a role for a colour, a token where the key takes one. */
const partValue = (key: ComponentPartKey, value: string, gradient = false): string => {
  switch (key) {
    case 'fill':
      return (gradient && gradientValue(value)) || roleColor(value);
    case 'text':
    case 'border':
      return roleColor(value);
    case 'radius':
      return resolveRadius(value);
    case 'shadow':
      return resolveShadow(value);
    case 'padding':
      return resolveSpace(value);
    case 'width':
    case 'height':
      return resolveSize(value);
    default:
      return value;
  }
};

/**
 * Write a component's parts: `switch: { parts: { thumb: { fill: 'text' } } }` →
 * `--we-theme-switch__thumb-fill`. Only the parts and keys `COMPONENT_PARTS` lists, which are the ones
 * a part reads; the validator reports the rest.
 */
function writeParts(
  component: string,
  parts: ComponentOverride['parts'],
  into: Record<string, string>,
  variant?: string,
): void {
  const table = (
    COMPONENT_PARTS as Record<string, Record<string, { keys: readonly string[]; selected: readonly string[] }>>
  )[component];
  if (!parts || !table) return;
  for (const [part, override] of Object.entries(parts)) {
    const known = table[part];
    if (!override || !known) continue;
    // A part's fill is its background, so a gradient is drawn as written, at rest and on.
    const gradient = partFillTakesGradient(component, part);
    for (const key of known.keys) {
      const value = override[key as ComponentPartKey];
      if (value)
        into[componentPartVar(component, part, key, false, variant)] = partValue(
          key as ComponentPartKey,
          value,
          gradient,
        );
    }
    for (const key of known.selected) {
      const value = override.selected?.[key as ComponentPartKey];
      if (value)
        into[componentPartVar(component, part, key, true, variant)] = partValue(
          key as ComponentPartKey,
          value,
          gradient,
        );
    }
  }
}

/**
 * A border's colour or width given to a component that draws no border of its own is a border the
 * theme wants drawn: `badge: { border: 'accent' }` edges every badge, solid, without `borderStyle`
 * having to say so. It is written as the style of such an added border (`addedBorderStyle`), which
 * only a component with no border reads (see `themeAddedBorderSide` in @we/primitives), so a field's
 * own dashed edge stays dashed when a theme recolours it. `borderStyle` still says what style, and
 * wins. A size's keys imply nothing: a size says how thick a border is, not whether there is one.
 */
function writeAddedBorderStyle(
  component: string,
  override: Omit<ComponentOverride, 'variants' | 'sizes'>,
  variant: string | undefined,
  into: Record<string, string>,
): void {
  if (override.borderStyle || !(override.border || override.borderWidth)) return;
  into[componentThemeVar(component, 'addedBorderStyle', variant)] = 'solid';
}

/** Write each component override: `--we-theme-button-radius`, `--we-theme-button--soft-border-width`. */
export function writeComponentOverrides(theme: ThemeOverrides, into: Record<string, string>): void {
  for (const [component, override] of Object.entries(theme.components ?? {})) {
    if (!override || !/^[a-z][a-z0-9-]*$/.test(component)) continue;
    const { variants, sizes, parts, ...own } = override;
    writeOverride(component, own, undefined, into);
    writeAddedBorderStyle(component, own, undefined, into);
    writeParts(component, parts, into);
    for (const [variant, variantOverride] of Object.entries(variants ?? {})) {
      if (variantOverride && /^[a-z][a-z0-9-]*$/.test(variant)) {
        const { sizes: variantSizes, parts: variantParts, ...variantOwn } = variantOverride;
        writeOverride(component, variantOwn, variant, into);
        writeAddedBorderStyle(component, variantOwn, variant, into);
        writeParts(component, variantParts, into, variant);
        writeSizes(component, variantSizes, into, variant);
      }
    }
    writeSizes(component, sizes, into);
  }
}

/**
 * `sizes.sm` → `--we-theme-button-size-sm-padding`, which the component's sheet aliases to the size
 * it is drawn at (see `componentSizeAliases` in @we/tokens); a variant's
 * `--we-theme-card--today-size-sm-padding`, which a card names in its chain (see `themedChain` in
 * @we/components).
 */
function writeSizes(
  component: string,
  sizes: ComponentOverride['sizes'],
  into: Record<string, string>,
  variant?: string,
): void {
  for (const size of COMPONENT_SIZES) {
    const sizeOverride = sizes?.[size];
    if (sizeOverride)
      writeOverride(component, sizeOverride, undefined, into, (key) => componentSizeVar(component, size, key, variant));
  }
}
