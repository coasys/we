/**
 * A theme's own type roles: named in `typeStyles` beside the built-in roles, written as
 * `--we-type-<name>-<key>`, reached by a component's `type`, and checked. Drawn in a browser in
 * @we/primitives' themeNames.browser.test.ts.
 */
import { typeRoleNameProblem } from '@we/tokens';
import { describe, expect, it } from 'vitest';

import type { ThemeOverrides } from './overrides';
import { themeNames, themeProblems } from './themeProblems';
import { themeParametersToStyle } from './themeStyles';

const paths = (theme: ThemeOverrides) => themeProblems(theme).map((p) => p.path);

describe("a theme's own type roles", () => {
  it('writes each key as a built-in role is written, dashed, and unset keys as initial', () => {
    const style = themeParametersToStyle({
      roles: { gutter: '#4d576a' },
      typeStyles: { kicker: { weight: 700, size: '200', color: 'gutter' }, pullQuote: { fontStyle: 'italic' } },
    });
    expect(style['--we-type-kicker-weight']).toBe('var(--we-font-weight-700)');
    expect(style['--we-type-kicker-size']).toBe('var(--we-font-size-200)');
    expect(style['--we-type-kicker-color']).toBe('var(--we-role-gutter)');
    expect(style['--we-type-kicker-family']).toBe('initial');
    expect(style['--we-type-pull-quote-font-style']).toBe('italic');
  });

  it('writes a size per component size', () => {
    const style = themeParametersToStyle({ typeStyles: { kicker: { size: { sm: '12px', md: '14px' } } } });
    expect(style['--we-type-kicker-size-sm']).toMatch(/12px|0\.75rem/);
    expect(style['--we-type-kicker-size-lg']).toBe('initial');
  });

  it("is a component's type, by name", () => {
    const style = themeParametersToStyle({
      typeStyles: { kicker: { weight: 700 } },
      components: { button: { type: 'kicker' } },
    });
    expect(Object.values(style)).toContain('var(--we-type-kicker-weight)');
  });

  it('leaves out a name a template could not write, or one that would share a built-in role’s variables', () => {
    const style = themeParametersToStyle({
      typeStyles: { 'heading-xl': { weight: 900 }, subheading: { weight: 900 } } as ThemeOverrides['typeStyles'],
    });
    expect(style['--we-type-subheading-weight']).toBeUndefined();
    // The heading level's variable is the level's to write, not the bad name's.
    expect(style['--we-type-heading-xl-weight']).toBe('initial');
  });

  it('refuses a bad name, a type no role answers to, and levels off the heading role', () => {
    expect(
      paths({ typeStyles: { 'heading-xl': {}, subheading: {}, 'control-size': {}, Kicker: {} } as never }).sort(),
    ).toEqual(['typeStyles.Kicker', 'typeStyles.control-size', 'typeStyles.heading-xl', 'typeStyles.subheading']);
    expect(paths({ components: { button: { type: 'kicker' } } })).toEqual(['components.button.type']);
    expect(paths({ typeStyles: { kicker: {} }, components: { button: { type: 'kicker' } } })).toEqual([]);
    // Declared on one side, it is a type on the other's components too.
    expect(paths({ dark: { typeStyles: { kicker: {} } }, components: { badge: { type: 'kicker' } } })).toEqual([]);
    expect(paths({ typeStyles: { kicker: { levels: { xl: { size: '40px' } } } } })).toEqual([
      'typeStyles.kicker.levels',
    ]);
    expect(paths({ typeStyles: { kicker: { color: 'nonsense' } } })).toEqual(['typeStyles.kicker.color']);
  });

  it('lists only the names a template could write', () => {
    const names = themeNames({ typeStyles: { kicker: {}, caption: {}, 'heading-xl': {} } as never });
    expect([...names.typeRoles]).toEqual(['kicker']);
  });
});

describe('a type role name', () => {
  it('is lower-case words, camelCase or dashed, and none a built-in one owns', () => {
    for (const ok of ['kicker', 'pullQuote', 'pull-quote', 'deck2']) expect(typeRoleNameProblem(ok)).toBeUndefined();
    for (const bad of ['Kicker', 'pull_quote', '2deck', 'caption', 'display', 'heading-xl', 'heading-hero', 'body-lg'])
      expect(typeRoleNameProblem(bad)).toBeDefined();
  });
});
