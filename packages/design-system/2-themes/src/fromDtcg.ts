/**
 * A design-token file in the W3C Design Tokens format (DTCG: `{ "color": { "bg": { "$value": "#fff" } } }`,
 * what Figma's token plugins export) → a theme.
 *
 * Each token becomes a CSS variable named by its path (`color.bg` → `--color-bg`), an alias
 * (`{color.base.white}`) is resolved to the value it names, and the stylesheet that makes is read by
 * whichever reader its names belong to: WE's own (`we.role.page` → `--we-role-page`) or shadcn's
 * (`background`, `primary`). A second file is the other mode, written as `.dark` or `.light`.
 *
 * Names in neither vocabulary are named in `unread`: a token file's names are its author's, and
 * guessing which of them is the page would be a guess.
 */
import { isShadcnCss, themeFromShadcnCss } from './fromShadcnCss';
import { themeFromTokensCss, type TokensCssTheme } from './fromTokensCss';

type Tree = { [key: string]: unknown };

const isToken = (node: unknown): node is { $value: unknown } =>
  typeof node === 'object' && node !== null && '$value' in node;

/** Every token, by its path joined with `-`. */
function flatten(tree: Tree, path: string[] = [], into = new Map<string, unknown>()): Map<string, unknown> {
  for (const [key, node] of Object.entries(tree)) {
    if (key.startsWith('$')) continue;
    if (isToken(node)) into.set([...path, key].join('.'), node.$value);
    else if (typeof node === 'object' && node !== null) flatten(node as Tree, [...path, key], into);
  }
  return into;
}

/** A token's value as CSS, its aliases resolved; a value CSS cannot take as one string is dropped. */
function cssValue(value: unknown, tokens: Map<string, unknown>, seen = new Set<string>()): string | undefined {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'object' && value !== null) {
    // A dimension in the format's newer object form: `{ "value": 4, "unit": "px" }`.
    const { value: amount, unit } = value as { value?: unknown; unit?: unknown };
    return typeof amount === 'number' && typeof unit === 'string' ? `${amount}${unit}` : undefined;
  }
  if (typeof value !== 'string') return undefined;
  return value.replace(/\{([^}]+)\}/g, (whole, ref: string) => {
    if (seen.has(ref) || !tokens.has(ref)) return whole;
    return cssValue(tokens.get(ref), tokens, new Set([...seen, ref])) ?? whole;
  });
}

/** The tokens as one rule's declarations. */
function declarations(tree: Tree): string[] {
  const tokens = flatten(tree);
  const out: string[] = [];
  for (const [path, value] of tokens) {
    const css = cssValue(value, tokens);
    if (css !== undefined) out.push(`--${path.replace(/\./g, '-')}: ${css};`);
  }
  return out;
}

export function themeFromDtcg(tokens: Tree, otherMode?: { mode: 'light' | 'dark'; tokens: Tree }): TokensCssTheme {
  let css = `:root { ${declarations(tokens).join(' ')} }`;
  if (otherMode) css += `\n.${otherMode.mode} { ${declarations(otherMode.tokens).join(' ')} }`;
  if (isShadcnCss(css)) return themeFromShadcnCss(css);
  const read = themeFromTokensCss(css);
  const foreign = [...css.matchAll(/--([a-z0-9-]+):/g)]
    .map((m) => m[1])
    .filter((name) => !name.startsWith('we-'))
    .map((name) => `--${name}: not a WE or shadcn name; rename the token to the variable it is`);
  return { theme: read.theme, unread: [...new Set([...read.unread, ...foreign])].sort() };
}
