import { describe, expect, it } from 'vitest';

import { themeFromTokensCss } from './fromTokensCss';

const CSS = `
/* A design's tokens */
@font-face { font-family: 'DM Sans'; src: url(x.woff2); }
:root {
  --we-space-300: 0.75rem;
  --we-space-250: 11px;
  --we-space-275: 11px;
  --we-radius-400: 0.625rem;
  --we-font-size-100: 0.78125rem;
  --we-component-height-md: 2.125rem;
  --we-font-family: 'DM Sans', system-ui, sans-serif;
  --we-transition-100: 120ms;
  color-scheme: dark;
}
:root, [data-mode='dark'] {
  --we-role-text-muted: oklch(0.74 0.018 258);
  --we-role-page: oklch(from var(--we-role-chrome) calc(l + 0.025) c h);
  --we-role-purple-text: oklch(0.8 0.1 300);
  --we-role-sparkle: red;
}
[data-mode='light'] {
  --we-role-text-muted: oklch(0.45 0.02 258);
}
@media (prefers-color-scheme: light) {
  :root { --we-role-text-faint: oklch(0.6 0.015 258); }
}
`;

describe('a theme from a design’s tokens.css', () => {
  const { theme, unread } = themeFromTokensCss(CSS);

  it('takes the steps that differ from WE’s, and leaves the ones that agree', () => {
    expect(theme.scales).toEqual({
      space: { '250': '11px' },
      radius: { '400': '0.625rem' },
      fontSize: { '100': '0.78125rem' },
      componentHeight: { md: '2.125rem' },
    });
  });

  it('takes the roles, the dark block as the base and the light rules as the light side', () => {
    expect(theme.polarity).toBe('dark');
    expect(theme.roles?.textMuted).toBe('oklch(0.74 0.018 258)');
    expect(theme.roles?.page).toBe('oklch(from var(--we-role-chrome) calc(l + 0.025) c h)');
    expect(theme.roles?.purpleText).toBe('oklch(0.8 0.1 300)');
    expect(theme.light).toEqual({
      polarity: 'light',
      roles: { textMuted: 'oklch(0.45 0.02 258)', textFaint: 'oklch(0.6 0.015 258)' },
    });
  });

  it('takes the type families', () => {
    expect(theme.fontFamily).toBe("'DM Sans', system-ui, sans-serif");
  });

  it('names what it could not take, and why', () => {
    expect(unread).toEqual([
      '--we-role-sparkle: WE has no such role',
      '--we-space-275: the space scale has no step 275',
      '--we-transition-100: no theme setting',
    ]);
  });
});
