import { describe, expect, it } from 'vitest';

import { themeFromDtcg } from './fromDtcg';

describe('a theme from a DTCG token file', () => {
  it('reads tokens named in WE’s variables, aliases resolved, with the other mode as a side', () => {
    const { theme, unread } = themeFromDtcg(
      {
        base: { ink: { $value: '#101418', $type: 'color' } },
        we: {
          role: { text: { $value: '{base.ink}' }, page: { $value: '#ffffff' } },
          space: { '300': { $value: { value: 13, unit: 'px' }, $type: 'dimension' } },
          theme: { 'surface-radius': { $value: '14px' } },
        },
      },
      { mode: 'dark', tokens: { we: { role: { page: { $value: '#0b0d10' } } } } },
    );
    expect(theme).toMatchObject({
      polarity: 'light',
      roles: { text: '#101418', page: '#ffffff' },
      scales: { space: { '300': '13px' } },
      surfaceRadius: '14px',
      dark: { polarity: 'dark', roles: { page: '#0b0d10' } },
    });
    // `base.ink` is the value an alias reads, and its name matches no convention: named, not guessed.
    expect(unread).toEqual([
      '--base-ink: not a WE or shadcn name, and no common one; rename the token to the variable it is',
    ]);
  });

  it('reads tokens named in shadcn’s vocabulary through its mapping', () => {
    const { theme } = themeFromDtcg({
      background: { $value: 'oklch(1 0 0)' },
      primary: { $value: 'oklch(0.2 0 0)' },
      radius: { $value: '0.5rem' },
    });
    expect(theme).toMatchObject({ roles: { page: 'oklch(1 0 0)', accent: 'oklch(0.2 0 0)' }, controlRadius: '6px' });
  });

  it('reads a file in its own names by the common conventions, naming each guess', () => {
    const { theme, unread } = themeFromDtcg(
      {
        color: {
          bg: { canvas: { $value: '#f7f7fb' }, card: { $value: '#ffffff' } },
          fg: { default: { $value: '#1c1b29' }, muted: { $value: '#6b6a80' } },
          brand: { '500': { $value: '#6c4cf5' } },
          primary: { $value: '{color.brand.500}' },
          line: { $value: '#e6e5ef' },
          sparkle: { $value: '#ff00ff' },
        },
        radius: { control: { $value: '10px' }, card: { $value: '14px' } },
      },
      { mode: 'dark', tokens: { color: { bg: { canvas: { $value: '#0e0e14' } } } } },
    );
    expect(theme).toMatchObject({
      controlRadius: '10px',
      surfaceRadius: '14px',
      roles: {
        page: '#f7f7fb',
        surface: '#ffffff',
        text: '#1c1b29',
        textMuted: '#6b6a80',
        accent: '#6c4cf5',
        border: '#e6e5ef',
      },
      // The other mode's own names, guessed within it.
      dark: { roles: { page: '#0e0e14' } },
    });
    // The semantic `primary` is the guess, and the palette step it aliases is accounted for by it.
    expect(unread).toContain(
      '--color-primary: guessed to be --we-role-accent from its name; rename the token if it is not',
    );
    expect(unread.some((line) => line.startsWith('--color-brand-500'))).toBe(false);
    expect(unread).toContain(
      '--color-sparkle: not a WE or shadcn name, and no common one; rename the token to the variable it is',
    );
  });
});
