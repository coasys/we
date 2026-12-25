import { describe, expect, it } from 'vitest';

import { isShadcnCss, themeFromShadcnCss } from './fromShadcnCss';
import { themeProblems } from './themeProblems';

// shadcn/ui's own default stylesheet (v4, abridged), as a generated design ships it.
const SHADCN = `
:root {
  --radius: 0.625rem;
  --background: oklch(1 0 0);
  --foreground: oklch(0.145 0 0);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.145 0 0);
  --popover: oklch(1 0 0);
  --primary: oklch(0.205 0 0);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.97 0 0);
  --muted: oklch(0.97 0 0);
  --muted-foreground: oklch(0.556 0 0);
  --accent: oklch(0.97 0 0);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.922 0 0);
  --input: oklch(0.922 0 0);
  --ring: oklch(0.708 0 0);
  --chart-1: oklch(0.646 0.222 41.116);
  --sidebar: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.205 0 0);
  --font-sans: 'Geist', sans-serif;
}
.dark {
  --background: oklch(0.145 0 0);
  --foreground: oklch(0.985 0 0);
  --primary: oklch(0.922 0 0);
}
`;

describe('a theme from a shadcn-style stylesheet', () => {
  const { theme, unread } = themeFromShadcnCss(SHADCN);

  it('takes each colour as the WE role that means the same thing', () => {
    expect(theme.polarity).toBe('light');
    expect(theme.roles).toMatchObject({
      page: 'oklch(1 0 0)',
      text: 'oklch(0.145 0 0)',
      surface: 'oklch(1 0 0)',
      surfaceRaised: 'oklch(1 0 0)',
      accent: 'oklch(0.205 0 0)',
      onAccent: 'oklch(0.985 0 0)',
      controlSurface: 'oklch(0.97 0 0)',
      surfaceSunken: 'oklch(0.97 0 0)',
      textMuted: 'oklch(0.556 0 0)',
      itemHover: 'oklch(0.97 0 0)',
      danger: 'oklch(0.577 0.245 27.325)',
      border: 'oklch(0.922 0 0)',
      fieldBorder: 'oklch(0.922 0 0)',
      focus: 'oklch(0.708 0 0)',
      chrome: 'oklch(0.985 0 0)',
    });
    expect(theme.dark).toEqual({
      polarity: 'dark',
      roles: { page: 'oklch(0.145 0 0)', text: 'oklch(0.985 0 0)', accent: 'oklch(0.922 0 0)' },
    });
  });

  it('draws its one radius as the corners its components use, and its face', () => {
    expect(theme).toMatchObject({
      controlRadius: '8px',
      inputRadius: '8px',
      surfaceRadius: '14px',
      fontFamily: "'Geist', sans-serif",
    });
  });

  it('names what it has no place for, and leaves the theme clean', () => {
    expect(unread).toEqual([
      '--card-foreground: WE draws the words on every surface in `text`',
      '--chart-1: a chart takes the palette roles',
      '--sidebar-primary: the sidebar takes the theme’s own accent, border and focus',
    ]);
    expect(themeProblems(theme)).toEqual([]);
  });

  it('reads a v3 stylesheet’s bare HSL channels as colours', () => {
    const v3 = themeFromShadcnCss(':root { --background: 0 0% 100%; --primary: 222.2 47.4% 11.2%; }');
    expect(v3.theme.roles).toEqual({ page: 'hsl(0 0% 100%)', accent: 'hsl(222.2 47.4% 11.2%)' });
  });

  it('is told apart from a stylesheet in WE’s own names', () => {
    expect(isShadcnCss(SHADCN)).toBe(true);
    expect(isShadcnCss(':root { --we-role-page: #fff; --background: #fff; --primary: #000; }')).toBe(false);
  });
});
