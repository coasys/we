/**
 * A field's invalid state: `components.<field>.invalid`, written beside the other states and checked
 * like them. Drawn in a browser in @we/primitives' themeNames.browser.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { themeProblems } from './themeProblems';
import { themeParametersToStyle } from './themeStyles';

describe("a field's invalid state", () => {
  it('is written as every state is, for the field and for its variants', () => {
    const style = themeParametersToStyle({
      roles: { alarm: '#be1e2d' },
      components: {
        input: { invalid: { border: 'danger', fill: 'danger-soft', text: 'alarm', borderWidth: '2px' } },
        select: { variants: { quiet: { invalid: { border: 'alarm' } } } },
      },
    });
    expect(style['--we-theme-input-invalid-border']).toBe('var(--we-role-danger)');
    expect(style['--we-theme-input-invalid-fill']).toBe('var(--we-role-danger-soft)');
    expect(style['--we-theme-input-invalid-text']).toBe('var(--we-role-alarm)');
    expect(style['--we-theme-input-invalid-border-width']).toBe('2px');
    expect(style['--we-theme-select--quiet-invalid-border']).toBe('var(--we-role-alarm)');
  });

  it("colours a shadow written out with a role or the theme's own colour", () => {
    const style = themeParametersToStyle({
      roles: { alarm: '#be1e2d' },
      components: { input: { shadow: '0 1px 2px alarm', invalid: { shadow: '0 0 0 3px danger-soft' } } },
    });
    expect(style['--we-theme-input-shadow']).toBe('0 1px 2px var(--we-role-alarm)');
    expect(style['--we-theme-input-invalid-shadow']).toBe('0 0 0 3px var(--we-role-danger-soft)');
  });

  it('is checked as every state is', () => {
    expect(themeProblems({ components: { input: { invalid: { border: 'nonsense' } } } }).map((p) => p.path)).toEqual([
      'components.input.invalid.border',
    ]);
  });
});
