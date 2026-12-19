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
 * - **Roles** (`--we-role-*`) become `roles`, the dark block as the base and a light block (a
 *   `[data-mode='light']`, `.light` or `prefers-color-scheme: light` rule) as the `light` side.
 * - **Families of type**: `--we-font-family`, `--we-font-family-heading`, `--we-font-family-mono`.
 * - **Polarity**, from `color-scheme`.
 *
 * Anything else it names in `unread`, so what the theme could not take is a list to look at rather
 * than a silent loss: a step WE's scale does not have is a gap in the theme's vocabulary.
 *
 * It does not decide contrast. A pinned role may fall below the floors: WE measures which, marks the
 * theme, and Recommended contrast holds those roles to the floors for whoever turns it on.
 */
import { role, THEME_SCALES, type ThemeScaleName, themeScaleSteps } from '@we/tokens';

import type { ThemeOverrides, ThemeRole, ThemeScales } from './overrides';

export interface TokensCssTheme {
  theme: ThemeOverrides;
  /** Variables the theme has no setting for, with why. */
  unread: string[];
}

/** `--we-<prefix>-<step>` for each scale, longest prefix first so `size` does not take `font-size`. */
const SCALE_PREFIXES = (Object.entries(THEME_SCALES) as [ThemeScaleName, { prefix: string }][])
  .map(([scale, { prefix }]) => ({ scale, prefix: `--we-${prefix}-` }))
  .sort((a, b) => b.prefix.length - a.prefix.length);

const FONT_FAMILIES: Record<string, keyof ThemeOverrides> = {
  '--we-font-family': 'fontFamily',
  '--we-font-family-heading': 'headingFontFamily',
  '--we-font-family-mono': 'monoFontFamily',
};

const LIGHT_SELECTOR = /data-mode=['"]?light|\.light\b|prefers-color-scheme:\s*light/;

const camel = (kebab: string) => kebab.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

/** A length in px, for comparing a design's step with WE's; null when it is not a plain length. */
function px(value: string): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * (m[2] === 'rem' ? 16 : 1);
}

interface Block {
  light: boolean;
  declarations: [string, string][];
}

/**
 * Each rule's custom properties and `color-scheme`, with whether the rule is a light one: by its own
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
      for (const part of text.split(/;(?![^(]*\))/)) {
        const i = part.indexOf(':');
        if (i < 0) continue;
        const name = part.slice(0, i).trim();
        const value = part.slice(i + 1).trim();
        if (name.startsWith('--') || name === 'color-scheme') declarations.push([name, value]);
      }
      if (declarations.length) out.push({ light: LIGHT_SELECTOR.test(selector), declarations });
      text = '';
    } else {
      text += ch;
    }
  }
  return out;
}

export function themeFromTokensCss(css: string): TokensCssTheme {
  const theme: ThemeOverrides = {};
  const scales: ThemeScales = {};
  const darkRoles: Partial<Record<ThemeRole, string>> = {};
  const lightRoles: Partial<Record<ThemeRole, string>> = {};
  const unread = new Set<string>();
  let polarity: 'light' | 'dark' | undefined;
  let hasLight = false;

  for (const block of blocks(css)) {
    if (block.light) hasLight = true;
    for (const [name, value] of block.declarations) {
      if (name === 'color-scheme') {
        if (!block.light && /\b(dark|light)\b/.test(value)) polarity = value.includes('dark') ? 'dark' : 'light';
        continue;
      }
      if (name.startsWith('--we-role-')) {
        const key = camel(name.slice('--we-role-'.length)) as ThemeRole;
        if (!(key in role)) {
          unread.add(`${name}: WE has no such role`);
          continue;
        }
        (block.light ? lightRoles : darkRoles)[key] = value;
        continue;
      }
      if (name in FONT_FAMILIES) {
        if (!block.light) (theme as Record<string, unknown>)[FONT_FAMILIES[name]] = value;
        continue;
      }
      const scale = SCALE_PREFIXES.find(({ prefix }) => name.startsWith(prefix));
      if (scale && !block.light) {
        const step = name.slice(scale.prefix.length);
        const defaults = THEME_SCALES[scale.scale].tokens as Record<string, string>;
        if (!themeScaleSteps(scale.scale).includes(step)) {
          if (!(step in defaults)) unread.add(`${name}: the ${scale.scale} scale has no step ${step}`);
          continue;
        }
        const mine = px(value);
        const ours = px(defaults[step] ?? '');
        if (mine !== null && mine === ours) continue;
        if (mine === null) {
          unread.add(`${name}: ${value} is not a length`);
          continue;
        }
        (scales[scale.scale] ??= {})[step] = value;
        continue;
      }
      if (name.startsWith('--we-')) unread.add(`${name}: no theme setting`);
    }
  }

  if (polarity) theme.polarity = polarity;
  if (Object.keys(scales).length) theme.scales = scales;
  if (Object.keys(darkRoles).length) theme.roles = darkRoles;
  if (hasLight && Object.keys(lightRoles).length) theme.light = { polarity: 'light', roles: lightRoles };
  return { theme, unread: [...unread].sort() };
}
