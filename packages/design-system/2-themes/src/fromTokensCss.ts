/**
 * A design's `tokens.css` → a theme.
 *
 * Mockups drawn for WE name their values with WE's variables (`--we-space-300`, `--we-role-text-muted`),
 * so a design's token file already says what a theme should: which length each step is, which colour
 * each role. Reading it gives the first draft of the theme that makes the existing templates look
 * like the design, and does it the same way every time.
 *
 * What it reads:
 *
 * - **Scale steps** (`--we-space-*`, `--we-font-size-*`, `--we-radius-*`, `--we-size-*`,
 *   `--we-component-height-*`, `--we-avatar-size-*`) become `scales`, only where they differ from
 *   WE's own step.
 * - **Roles** (`--we-role-*`) become `roles`.
 * - **Settings**: any variable a theme setting writes (`--we-font-family`, `--we-font-mono`,
 *   `--we-theme-heading-font-family`, `--we-theme-surface-radius`, `--we-theme-border-width`, …),
 *   through the setting's own reader, so this list cannot fall behind the settings. The spellings
 *   `--we-font-family-heading` and `--we-font-family-mono` are read as the heading and mono faces.
 * - **Type roles** (`--we-type-heading-family`, `--we-type-label-size`, …) become `typeStyles`.
 * - **Faces**: an `@font-face` whose file is a `data:` URL becomes one of `fontFaces`.
 * - **Light and dark.** Each rule is light (`[data-mode='light']`, `.light`, `[data-theme='light']`,
 *   `prefers-color-scheme: light`), dark (the same words for dark) or neither (`:root`). The base is
 *   the polarity `color-scheme` names, else the one the other rules are not; rules of the base's
 *   polarity are the base, and the other polarity's rules are that side of the theme (`light` or
 *   `dark`). A light `:root` with a `.dark` block was read as one dark block before.
 *
 * Anything else it names in `unread`, so what the theme could not take is a list to look at rather
 * than a silent loss: a step WE's scale does not have is a gap in the theme's vocabulary.
 *
 * It does not decide contrast. A pinned role may fall below the floors: WE measures which, marks the
 * theme, and Recommended accessibility holds those roles to the floors for whoever turns it on.
 */
import {
  role,
  THEME_SCALES,
  type ThemeScaleName,
  themeScaleSteps,
  TYPE_ROLE_KEYS,
  TYPE_ROLES,
  type TypeRole,
} from '@we/tokens';

import type { FontFaceSetting } from './fontFaces';
import type { ThemeOverrides, ThemeRole, ThemeScales, ThemeSide, TypeStyle } from './overrides';
import { type DirectSetting, THEME_SETTINGS } from './themeSettings';

export interface TokensCssTheme {
  theme: ThemeOverrides;
  /** Variables the theme has no setting for, with why. */
  unread: string[];
}

/** `--we-<prefix>-<step>` for each scale, longest prefix first so `size` does not take `font-size`. */
const SCALE_PREFIXES = (Object.entries(THEME_SCALES) as [ThemeScaleName, { prefix: string }][])
  .map(([scale, { prefix }]) => ({ scale, prefix: `--we-${prefix}-` }))
  .sort((a, b) => b.prefix.length - a.prefix.length);

/** A face is a font stack as written; the settings do not read faces back from computed style. */
const FACES = new Set<DirectSetting>(['fontFamily', 'headingFontFamily', 'monoFontFamily']);

/** Each setting's variable → the setting, with the face spellings a design may use beside WE's. */
const SETTING_BY_VARIABLE: Record<string, DirectSetting> = {
  ...Object.fromEntries(
    (Object.entries(THEME_SETTINGS) as [DirectSetting, { variable: string }][])
      .filter(([, setting]) => setting.variable)
      .map(([key, setting]) => [setting.variable, key]),
  ),
  '--we-font-family-heading': 'headingFontFamily',
  '--we-font-family-mono': 'monoFontFamily',
};

type Mode = 'light' | 'dark' | 'base';

const LIGHT_SELECTOR = /data-(mode|theme)=['"]?light|\.light\b|prefers-color-scheme:\s*light/;
const DARK_SELECTOR = /data-(mode|theme)=['"]?dark|\.dark\b|prefers-color-scheme:\s*dark/;

/** A setting written as `String(value)`, read back: the number it was, or the string. */
const asSetting = (raw: string): string | number | undefined => {
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : raw;
};

const camel = (kebab: string) => kebab.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const kebab = (camelCase: string) => camelCase.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** A length in px, for comparing a design's step with WE's; null when it is not a plain length. */
function px(value: string): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
}

interface Block {
  mode: Mode;
  declarations: [string, string][];
  /** An `@font-face` rule's own declarations, by property. */
  face?: Record<string, string>;
}

/**
 * Each rule's custom properties and `color-scheme`, with which polarity the rule is for: by its own
 * selector or by an at-rule around it.
 */
function blocks(css: string): Block[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Block[] = [];
  const preludes: string[] = [];
  let text = '';
  for (const ch of source) {
    if (ch === '{') {
      preludes.push(text.trim());
      text = '';
    } else if (ch === '}') {
      const selector = preludes.join(' ');
      preludes.pop();
      const declarations: [string, string][] = [];
      const all: Record<string, string> = {};
      for (const part of text.split(/;(?![^(]*\))/)) {
        const i = part.indexOf(':');
        if (i < 0) continue;
        const name = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        all[name] = value;
        if (name.startsWith('--') || name === 'color-scheme') declarations.push([name, value]);
      }
      if (/(^|\s)@font-face$/.test(selector)) {
        out.push({ mode: 'base', declarations: [], face: all });
        text = '';
        continue;
      }
      const mode: Mode = LIGHT_SELECTOR.test(selector) ? 'light' : DARK_SELECTOR.test(selector) ? 'dark' : 'base';
      if (declarations.length) out.push({ mode, declarations });
      text = '';
    } else {
      text += ch;
    }
  }
  return out;
}

/** The base's polarity: what `color-scheme` on a base rule says, else the one the sides are not. */
function basePolarity(all: Block[]): 'light' | 'dark' | undefined {
  for (const block of all) {
    if (block.mode !== 'base') continue;
    const scheme = block.declarations.find(([name]) => name === 'color-scheme')?.[1];
    // `light dark` names both; the first is the one the page starts in.
    const first = scheme && /\b(light|dark)\b/.exec(scheme)?.[1];
    if (first === 'light' || first === 'dark') return first;
  }
  const hasLight = all.some((block) => block.mode === 'light');
  const hasDark = all.some((block) => block.mode === 'dark');
  if (hasDark && !hasLight) return 'light';
  if (hasLight && !hasDark) return 'dark';
  return undefined;
}

interface Target {
  settings: Record<string, unknown>;
  scales: ThemeScales;
  roles: Partial<Record<ThemeRole, string>>;
  typeStyles: Partial<Record<TypeRole, TypeStyle>>;
}

const target = (): Target => ({ settings: {}, scales: {}, roles: {}, typeStyles: {} });

const TYPE_VARIABLE = new RegExp(
  `^--we-type-(${TYPE_ROLES.join('|')})-(${Object.keys(TYPE_ROLE_KEYS).map(kebab).join('|')})$`,
);

/** A type value as a theme writes it, back to how one is set: `var(--we-font-size-200)` → `200`. */
function typeValue(value: string): string {
  const token = /^var\(--we-(?:font-size|font-weight|letter-spacing|line-height|role)-([\w-]+)\)$/.exec(value.trim());
  return token ? token[1] : value;
}

/**
 * An `@font-face` rule as a face the theme carries: only a file it holds as a `data:` URL, as a
 * theme fetches nothing. A face from a file is named in `unread`; the CLI embeds a local one first.
 */
function face(rule: Record<string, string>, unread: Set<string>): FontFaceSetting | undefined {
  const family = rule['font-family']?.replace(/^['"]|['"]$/g, '');
  const src = /url\(\s*(['"]?)(data:[^'")]+)\1\s*\)/.exec(rule.src ?? '')?.[2];
  if (!family) return undefined;
  if (!src) {
    unread.add(`@font-face ${family}: its file is fetched; embed it as a data: URL`);
    return undefined;
  }
  const out: FontFaceSetting = { family, src };
  if (rule['font-weight']) out.weight = rule['font-weight'];
  if (rule['font-style'] === 'italic' || rule['font-style'] === 'normal') out.style = rule['font-style'];
  if (rule['font-stretch']) out.stretch = rule['font-stretch'];
  if (rule['unicode-range']) out.unicodeRange = rule['unicode-range'];
  return out;
}

/** One declaration into the base or a side: a role, a setting or a scale step, else unread. */
function read(name: string, value: string, into: Target, unread: Set<string>): void {
  const type = TYPE_VARIABLE.exec(name);
  if (type) {
    const [, typeRole, key] = type;
    ((into.typeStyles[typeRole as TypeRole] ??= {}) as Record<string, string>)[camel(key)] = typeValue(value);
    return;
  }
  if (name.startsWith('--we-role-')) {
    const key = camel(name.slice('--we-role-'.length)) as ThemeRole;
    if (key in role) into.roles[key] = value;
    else unread.add(`${name}: WE has no such role`);
    return;
  }
  const setting = SETTING_BY_VARIABLE[name];
  if (setting) {
    const { read: reader, write } = THEME_SETTINGS[setting] as { read?: (raw: string) => unknown; write?: unknown };
    if (!reader && write && !FACES.has(setting)) {
      // Written from another value (a percentage as a fraction, a preset as its variables): the
      // variable is not the setting, and there is no reading it back.
      unread.add(`${name}: ${setting} is written from another value; set it in the theme`);
      return;
    }
    // Written as itself: the value is the setting, a number where it reads as one.
    const taken = FACES.has(setting) ? value : reader ? reader(value) : asSetting(value);
    if (taken === undefined) unread.add(`${name}: ${value} is not a value ${setting} takes`);
    else into.settings[setting] = taken;
    return;
  }
  const scale = SCALE_PREFIXES.find(({ prefix }) => name.startsWith(prefix));
  if (scale) {
    const step = name.slice(scale.prefix.length);
    const defaults = THEME_SCALES[scale.scale].tokens as Record<string, string>;
    if (!themeScaleSteps(scale.scale).includes(step)) {
      if (!(step in defaults)) unread.add(`${name}: the ${scale.scale} scale has no step ${step}`);
      return;
    }
    const mine = px(value);
    const ours = px(defaults[step] ?? '');
    if (mine !== null && mine === ours) return;
    if (mine === null) {
      unread.add(`${name}: ${value} is not a length`);
      return;
    }
    (into.scales[scale.scale] ??= {})[step] = value;
    return;
  }
  if (name.startsWith('--we-')) unread.add(`${name}: no theme setting`);
}

/** What a target holds, as theme keys: its settings, then its scales and roles where it has any. */
function settle(into: Target): ThemeSide {
  const out: Record<string, unknown> = { ...into.settings };
  if (Object.keys(into.scales).length) out.scales = into.scales;
  if (Object.keys(into.roles).length) out.roles = into.roles;
  if (Object.keys(into.typeStyles).length) out.typeStyles = into.typeStyles;
  return out;
}

export function themeFromTokensCss(css: string): TokensCssTheme {
  const all = blocks(css);
  const polarity = basePolarity(all);
  // A rule for the base's own polarity is the base, as `:root` is.
  const sideOf = (mode: Mode): 'light' | 'dark' | null => (mode === 'base' || mode === polarity ? null : mode);

  const base = target();
  const sides = { light: target(), dark: target() };
  const unread = new Set<string>();
  const faces: FontFaceSetting[] = [];
  for (const block of all) {
    if (block.face) {
      const carried = face(block.face, unread);
      if (carried) faces.push(carried);
      continue;
    }
    const side = sideOf(block.mode);
    for (const [name, value] of block.declarations) {
      if (name !== 'color-scheme') read(name, value, side ? sides[side] : base, unread);
    }
  }

  const theme: ThemeOverrides = {};
  if (polarity) theme.polarity = polarity;
  Object.assign(theme, settle(base));
  if (faces.length) theme.fontFaces = faces;
  for (const side of ['light', 'dark'] as const) {
    if (all.some((block) => sideOf(block.mode) === side)) theme[side] = { polarity: side, ...settle(sides[side]) };
  }
  return { theme, unread: [...unread].sort() };
}
