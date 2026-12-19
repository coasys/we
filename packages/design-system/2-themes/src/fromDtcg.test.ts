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
    expect(unread).toEqual(['--base-ink: not a WE or shadcn name; rename the token to the variable it is']);
  });

  it('reads tokens named in shadcn’s vocabulary through its mapping', () => {
    const { theme } = themeFromDtcg({
      background: { $value: 'oklch(1 0 0)' },
      primary: { $value: 'oklch(0.2 0 0)' },
      radius: { $value: '0.5rem' },
    });
    expect(theme).toMatchObject({ roles: { page: 'oklch(1 0 0)', accent: 'oklch(0.2 0 0)' }, controlRadius: '6px' });
  });
});
