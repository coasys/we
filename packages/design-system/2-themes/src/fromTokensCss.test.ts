import { describe, expect, it } from 'vitest';

import { themeFromTokensCss } from './fromTokensCss';
import type { ThemeOverrides } from './overrides';
import { THEME_SETTINGS, writeThemeSettings } from './themeSettings';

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
      '@font-face DM Sans: its file is fetched; embed it as a data: URL',
    ]);
  });
});

describe('a design whose base is light and whose dark rules are a class', () => {
  const { theme, unread } = themeFromTokensCss(`
    :root { --we-role-page: #fff; --we-role-text: #111; --we-space-300: 13px; }
    .dark { --we-role-page: #000; --we-role-text: #eee; --we-space-300: 15px; }
  `);

  it('keeps the light rule as the base and makes the dark rule the dark side', () => {
    expect(theme.polarity).toBe('light');
    expect(theme.roles).toEqual({ page: '#fff', text: '#111' });
    expect(theme.dark).toEqual({
      polarity: 'dark',
      roles: { page: '#000', text: '#eee' },
      scales: { space: { '300': '15px' } },
    });
    expect(theme.light).toBeUndefined();
    expect(theme.scales).toEqual({ space: { '300': '13px' } });
    expect(unread).toEqual([]);
  });

  it('takes `color-scheme` over the guess', () => {
    const { theme: dark } = themeFromTokensCss(`
      :root { color-scheme: dark; --we-role-page: #000; }
      [data-theme='dark'] { --we-role-text: #eee; }
      [data-theme='light'] { --we-role-page: #fff; }
    `);
    expect(dark.polarity).toBe('dark');
    expect(dark.roles).toEqual({ page: '#000', text: '#eee' });
    expect(dark.light).toEqual({ polarity: 'light', roles: { page: '#fff' } });
  });
});

describe('the settings a tokens file names', () => {
  it('reads every setting by the variable it writes, and the faces by either spelling', () => {
    const { theme, unread } = themeFromTokensCss(`:root {
      --we-font-mono: 'JetBrains Mono', monospace;
      --we-theme-heading-font-family: 'Fraunces', serif;
      --we-theme-surface-radius: 14px;
      --we-theme-border-width: 2px;
      --we-theme-focus-ring-width: 3px;
    }`);
    expect(theme).toMatchObject({
      monoFontFamily: "'JetBrains Mono', monospace",
      headingFontFamily: "'Fraunces', serif",
      surfaceRadius: '14px',
      borderWidth: '2px',
      focusRingWidth: '3px',
    });
    expect(unread).toEqual([]);
    const { theme: spelled } = themeFromTokensCss(
      `:root { --we-font-family-heading: 'Fraunces'; --we-font-family-mono: 'Iosevka'; }`,
    );
    expect(spelled).toMatchObject({ headingFontFamily: "'Fraunces'", monoFontFamily: "'Iosevka'" });
  });
});

/*
  One value for every setting, written as the theme writes it and read back. A setting added to the
  table needs a sample here, so the reader is checked against all of them: it reads each through the
  settings' own table, or names it in `unread` with why.
*/
const SAMPLES: Record<keyof typeof THEME_SETTINGS, unknown> = {
  accentHue: 210,
  successHue: 140,
  warningHue: 80,
  dangerHue: 20,
  neutralHue: 250,
  saturation: 40,
  neutralSaturation: 10,
  accentSaturation: 60,
  successSaturation: 50,
  warningSaturation: 45,
  dangerSaturation: 55,
  accentLightness: 0.62,
  dangerLightness: 0.58,
  successLightness: 0.6,
  warningLightness: 0.7,
  lightnessFloor: '8%',
  lightnessCeiling: '96%',
  borderWidth: '2px',
  focusRingWidth: '3px',
  focusRingOffset: '2px',
  paragraphSpacing: '24px',
  linkUnderlineOffset: '3px',
  linkUnderlineThickness: '1px',
  linkHoverUnderline: false,
  proseLinkUnderline: true,
  stateDuration: '120ms',
  disabledOpacity: 0.4,
  fontFamily: "'Inter', sans-serif",
  headingFontFamily: "'Fraunces', serif",
  monoFontFamily: "'JetBrains Mono', monospace",
  letterSpacing: '0.01em',
  lineHeight: '1.4',
  controlRadius: '6px',
  surfaceRadius: '12px',
  inputRadius: '8px',
  avatarRadius: '30%',
  tileRadius: '15%',
  spacingScale: 1.1,
  radiusScale: 0.8,
  controlPaddingX: '14px',
  controlGap: '6px',
  controlHeightOffset: '2px',
  surfacePadding: '20px',
  surfaceGap: '16px',
  linesGap: '2px',
  tightGap: '4px',
  relatedGap: '8px',
  peersGap: '12px',
  groupGap: '16px',
  regionGap: '24px',
  itemRadius: '5px',
  itemPaddingX: '12px',
  itemPaddingY: '6px',
  barPaddingX: '16px',
  barPaddingY: '10px',
  gutter: '20px',
  inputPadding: '8px 10px',
  iconWeight: 'bold',
  iconTextScale: 1.2,
  surfaceOpacity: 0.9,
  surfaceBlur: 8,
};

describe('a tokens file written from a theme', () => {
  it('reads back every setting, or says why it cannot', () => {
    const written: Record<string, string> = {};
    writeThemeSettings(SAMPLES as ThemeOverrides, written);
    const css = `:root { ${Object.entries(written)
      .map(([k, v]) => `${k}: ${v};`)
      .join(' ')} }`;
    const { theme, unread } = themeFromTokensCss(css);
    for (const [key, setting] of Object.entries(THEME_SETTINGS)) {
      if (!setting.variable) continue;
      const said = unread.find((line) => line.startsWith(`${setting.variable}:`));
      if (said) expect(said, key).toMatch(/written from another value/);
      else expect((theme as Record<string, unknown>)[key], key).toEqual(SAMPLES[key as keyof typeof SAMPLES]);
    }
  });
});

describe('type roles and faces in a tokens file', () => {
  it('reads a role’s keys into typeStyles, tokens back to their names', () => {
    const { theme, unread } = themeFromTokensCss(`:root {
      --we-type-heading-family: 'Fraunces', serif;
      --we-type-label-size: var(--we-font-size-200);
      --we-type-label-weight: var(--we-font-weight-semibold);
      --we-type-overline-letter-spacing: 0.08em;
      --we-type-caption-color: var(--we-role-text-muted);
    }`);
    expect(theme.typeStyles).toEqual({
      heading: { family: "'Fraunces', serif" },
      label: { size: '200', weight: 'semibold' },
      overline: { letterSpacing: '0.08em' },
      caption: { color: 'text-muted' },
    });
    expect(unread).toEqual([]);
  });

  it('carries a face held as a data: URL, and names one it would fetch', () => {
    const { theme, unread } = themeFromTokensCss(`
      @font-face { font-family: 'Inter'; src: url(data:font/woff2;base64,AAAA) format('woff2'); font-weight: 100 900; font-style: normal; }
      @font-face { font-family: "Fraunces"; src: url(fraunces.woff2); }
      :root { --we-font-family: 'Inter', sans-serif; }
    `);
    expect(theme.fontFaces).toEqual([
      { family: 'Inter', src: 'data:font/woff2;base64,AAAA', weight: '100 900', style: 'normal' },
    ]);
    expect(unread).toEqual(['@font-face Fraunces: its file is fetched; embed it as a data: URL']);
  });
});
