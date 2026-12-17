/**
 * How a theme looks, in a line, from its settings: light or dark, its colours, its type and its
 * corners. A theme found by name alone ("Ledger") was picked blind.
 */
import type { ThemeOverrides } from '@we/schema-shared';

const HUES: [until: number, name: string][] = [
  [20, 'red'],
  [45, 'rust'],
  [75, 'orange'],
  [105, 'yellow'],
  [165, 'green'],
  [215, 'teal'],
  [285, 'blue'],
  [325, 'purple'],
  [350, 'pink'],
  [361, 'red'],
];

const text = (value: unknown) => (typeof value === 'string' ? value : '');
/** A stack's first family: `'EV Young Serif', Georgia, serif` is "EV Young Serif". */
const family = (stack: string) => stack.split(',')[0].replace(/['"]/g, '').trim();
const isSerif = (stack: string) => /(^|[\s,'"])serif/i.test(stack.replace(/sans-serif/gi, ''));

export function themeLook(overrides: ThemeOverrides | undefined): string {
  const o = (overrides ?? {}) as Record<string, unknown>;
  const roles = (o.roles && typeof o.roles === 'object' ? o.roles : {}) as Record<string, unknown>;
  const hue = typeof o.accentHue === 'number' ? ((o.accentHue % 360) + 360) % 360 : undefined;
  const heading = text(o.headingFontFamily) || text(o.fontFamily);
  const body = text(o.fontFamily);
  const corner = parseFloat(text(o.surfaceRadius));
  return [
    o.polarity === 'dark' ? 'dark' : o.polarity === 'light' ? 'light' : '',
    text(roles.page) ? `page ${text(roles.page)}` : '',
    text(roles.text) ? `words ${text(roles.text)}` : '',
    hue !== undefined || text(roles.accent)
      ? [hue !== undefined ? HUES.find(([until]) => hue < until)![1] : '', 'accent', text(roles.accent)]
          .filter(Boolean)
          .join(' ')
      : '',
    heading ? `${isSerif(heading) ? 'serif ' : ''}headings in ${family(heading)}` : '',
    body && family(body) !== family(heading) ? `text in ${family(body)}` : '',
    Number.isNaN(corner) ? '' : corner === 0 ? 'square corners' : corner >= 16 ? 'big soft corners' : 'rounded corners',
  ]
    .filter(Boolean)
    .join(', ');
}
