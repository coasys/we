/**
 * A design-token file in the W3C Design Tokens format (DTCG: `{ "color": { "bg": { "$value": "#fff" } } }`,
 * what Figma's token plugins export) → a theme.
 *
 * Each token becomes a CSS variable named by its path (`color.bg` → `--color-bg`), an alias
 * (`{color.base.white}`) is resolved to the value it names, and the stylesheet that makes is read by
 * whichever reader its names belong to: WE's own (`we.role.page` → `--we-role-page`) or shadcn's
 * (`background`, `primary`). A second file is the other mode, written as `.dark` or `.light`.
 *
 * A token file's names are usually its author's own (`color.bg.canvas`, `radius.control`). Those are
 * read by the common conventions in {@link GUESSES} — a background named canvas is the page, a
 * foreground named muted is muted text — and each such reading is named in `unread` as a guess, so a
 * wrong one is a line to correct rather than a colour to hunt for. Names that match nothing are named
 * there too.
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

/**
 * Common token names and the WE variable each usually is, most specific first. A WE variable is taken
 * from the first token that matches one of its patterns; the file's own WE or shadcn names win over
 * any guess. Matched against the token's path joined with `-` (`color-fg-muted`).
 */
const GUESSES: [string, RegExp][] = [
  ['--we-role-page', /(^|-)(bg|background)-(canvas|page|app|base|default)$|(^|-)color-(canvas|page)$/],
  [
    '--we-role-surface',
    /(^|-)(bg|background|surface)-(card|surface|panel|raised|elevated)$|(^|-)color-(card|surface)$/,
  ],
  ['--we-role-text', /(^|-)(fg|text|foreground|content|ink)-(default|primary|base|strong)$/],
  ['--we-role-text-muted', /(^|-)(fg|text|foreground|content|ink)-(muted|secondary|subtle|soft)$/],
  ['--we-role-text-faint', /(^|-)(fg|text|foreground|content|ink)-(faint|tertiary|placeholder|disabled)$/],
  ['--we-role-on-accent', /(^|-)(on-(primary|accent|brand)|(primary|accent|brand)-(foreground|contrast|on))$/],
  // The semantic name first: `primary` over `brand.500`, which is a palette step that happens to be it.
  ['--we-role-accent', /(^|-)(primary|accent)(-default)?$/],
  ['--we-role-accent', /(^|-)brand(-(500|600|default|primary))?$/],
  ['--we-role-accent-soft', /(^|-)(primary|accent|brand)-(50|100|soft|subtle|muted|tint)$/],
  ['--we-role-border', /(^|-)(line|border|divider|stroke|outline)(-default)?$/],
  ['--we-role-danger', /(^|-)(danger|error|negative|destructive)(-default)?$/],
  ['--we-role-success', /(^|-)(success|positive)(-default)?$/],
  ['--we-role-warning', /(^|-)(warning|caution)(-default)?$/],
  ['--we-theme-control-radius', /(^|-)radius-(control|button|input|field|sm)$/],
  ['--we-theme-surface-radius', /(^|-)radius-(card|surface|panel|container|lg)$/],
  ['--we-font-family', /(^|-)font-(family-)?(base|body|sans|text|default)$/],
  ['--we-font-family-heading', /(^|-)font-(family-)?(heading|display|title)$/],
  ['--we-font-family-mono', /(^|-)font-(family-)?(mono|code)$/],
];

/** WE variables for the file's own names, by {@link GUESSES}, and a line naming each guess. */
function guessed(css: string): { declarations: string[]; notes: string[] } {
  const own = new Map([...css.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const declarations: string[] = [];
  const notes: string[] = [];
  for (const [variable, pattern] of GUESSES) {
    if (own.has(variable.slice(2)) || declarations.some((d) => d.startsWith(`${variable}:`))) continue;
    const match = [...own.keys()].find((name) => !name.startsWith('we-') && pattern.test(name));
    if (!match) continue;
    declarations.push(`${variable}: ${own.get(match)};`);
    notes.push(`--${match}: guessed to be ${variable} from its name; rename the token if it is not`);
  }
  return { declarations, notes };
}

export function themeFromDtcg(tokens: Tree, otherMode?: { mode: 'light' | 'dark'; tokens: Tree }): TokensCssTheme {
  const base = declarations(tokens);
  const other = otherMode && declarations(otherMode.tokens);
  const raw = `:root { ${base.join(' ')} }` + (other ? `\n.${otherMode.mode} { ${other.join(' ')} }` : '');
  if (isShadcnCss(raw)) return themeFromShadcnCss(raw);
  // Each mode's own names guessed within that mode, so a dark file's canvas is the dark page.
  const baseGuess = guessed(base.join(' '));
  const otherGuess = other && guessed(other.join(' '));
  const css =
    `:root { ${[...base, ...baseGuess.declarations].join(' ')} }` +
    (other && otherGuess ? `\n.${otherMode.mode} { ${[...other, ...otherGuess.declarations].join(' ')} }` : '');
  const read = themeFromTokensCss(css);
  const notes = [...baseGuess.notes, ...(otherGuess?.notes ?? [])];
  const used = new Set(notes.map((note) => note.slice(0, note.indexOf(':'))));
  const guessedValues = new Set(
    [...baseGuess.declarations, ...(otherGuess?.declarations ?? [])].map((d) => d.slice(d.indexOf(':') + 1).trim()),
  );
  const aliased = new Set(
    [...raw.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)]
      .filter((m) => guessedValues.has(`${m[2].trim()};`))
      .map((m) => `--${m[1]}`),
  );
  const foreign = [...raw.matchAll(/--([a-z0-9-]+):/g)]
    .map((m) => `--${m[1]}`)
    // A token another guess already stands for (`primary` aliasing `brand.500`) is accounted for.
    .filter((name) => !name.startsWith('--we-') && !used.has(name) && !aliased.has(name))
    .map((name) => `${name}: not a WE or shadcn name, and no common one; rename the token to the variable it is`);
  return { theme: read.theme, unread: [...new Set([...read.unread, ...notes, ...foreign])].sort() };
}
