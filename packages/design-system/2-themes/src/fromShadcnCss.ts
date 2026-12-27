/**
 * A shadcn-style stylesheet (`--background`, `--primary`, `--muted-foreground`, `--radius`, … in
 * `:root` and `.dark`) → a theme.
 *
 * The vocabulary most generated designs arrive in: shadcn/ui, and the tools built on it. Each of its
 * variables is renamed to the WE variable that means the same thing and the result read by
 * `themeFromTokensCss`, so light and dark, faces and what could not be taken are handled once.
 *
 * Where shadcn has a colour WE does not (a foreground per surface, a chart palette, the sidebar's own
 * accents), it is named in `unread` rather than guessed at: WE draws the words on a card in `text`,
 * so a design whose card text differs from its page text is a theme decision, not a mapping.
 */
import { themeFromTokensCss, type TokensCssTheme } from './fromTokensCss';

/** shadcn's colour variables, by the WE role each one is. */
const ROLES: Record<string, string> = {
  background: 'page',
  foreground: 'text',
  card: 'surface',
  popover: 'surface-raised',
  primary: 'accent',
  'primary-foreground': 'on-accent',
  secondary: 'control-surface',
  muted: 'surface-sunken',
  'muted-foreground': 'text-muted',
  // shadcn's `accent` is the fill a menu row or a ghost button takes under the pointer.
  accent: 'item-hover',
  destructive: 'danger',
  'destructive-foreground': 'on-danger',
  border: 'border',
  input: 'field-border',
  ring: 'focus',
  sidebar: 'chrome',
};

/** Faces, by the WE variable each is. */
const FACES: Record<string, string> = {
  'font-sans': '--we-font-family',
  'font-mono': '--we-font-mono',
};

/** What shadcn names that WE has no place for, with why. */
const NO_PLACE: [RegExp, string][] = [
  [/^(card|popover|secondary|accent|sidebar)-foreground$/, 'WE draws the words on every surface in `text`'],
  [/^sidebar-/, 'the sidebar takes the theme’s own accent, border and focus'],
  [/^chart-\d+$/, 'a chart takes the palette roles'],
];

/** A shadcn v3 colour, three HSL channels with no function around them. */
const HSL_CHANNELS = /^-?\d+(\.\d+)?(deg)?\s+\d+(\.\d+)?%\s+\d+(\.\d+)?%(\s*\/\s*[\d.]+%?)?$/;

const colour = (value: string) => (HSL_CHANNELS.test(value.trim()) ? `hsl(${value.trim()})` : value);

/** A length in px, for the radius steps; null when it is not a plain length. */
function px(value: string): number | null {
  const m = /^(-?\d*\.?\d+)(px|rem)$/.exec(value.trim());
  return m ? Number(m[1]) * (m[2] === 'rem' ? 16 : 1) : null;
}

/**
 * shadcn's one `--radius` as the corners its components draw: a button or a field at the radius less
 * 2px (`rounded-md`), a card at the radius and 4px (`rounded-xl`).
 */
function radii(value: string): string {
  const base = px(value);
  const step = (delta: number) =>
    base === null ? `calc(${value} ${delta < 0 ? '-' : '+'} ${Math.abs(delta)}px)` : `${Math.max(0, base + delta)}px`;
  return [
    `--we-theme-control-radius: ${step(-2)}`,
    `--we-theme-input-radius: ${step(-2)}`,
    `--we-theme-surface-radius: ${step(4)}`,
  ].join('; ');
}

export function themeFromShadcnCss(css: string): TokensCssTheme {
  const unread = new Set<string>();
  const renamed = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[;{\s])--([a-z0-9-]+)\s*:\s*([^;}]+)/g, (whole, lead: string, name: string, value: string) => {
      const role = ROLES[name];
      if (role) return `${lead}--we-role-${role}: ${colour(value)}`;
      if (FACES[name]) return `${lead}${FACES[name]}: ${value}`;
      if (name === 'radius') return `${lead}${radii(value)}`;
      if (name.startsWith('we-')) return whole;
      const why = NO_PLACE.find(([pattern]) => pattern.test(name))?.[1] ?? 'no WE equivalent';
      unread.add(`--${name}: ${why}`);
      return lead;
    });
  const read = themeFromTokensCss(renamed);
  return { theme: read.theme, unread: [...new Set([...unread, ...read.unread])].sort() };
}

/** Whether a stylesheet is in shadcn's vocabulary rather than WE's. */
export const isShadcnCss = (css: string): boolean =>
  /--background\s*:/.test(css) && /--primary\s*:/.test(css) && !/--we-role-/.test(css);
