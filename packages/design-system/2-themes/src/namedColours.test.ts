/**
 * A theme's own colours: named in `roles` beside the built-in roles, written as `--we-role-<name>`,
 * checked, scoped for a tone, and measured where the theme sets words in them. Drawn in a browser in
 * @we/primitives' themeNames.browser.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { rolesBelowFloors } from './contrastCheck';
import { withRecommendedContrast } from './display';
import type { ThemeOverrides } from './overrides';
import { roleValuedVariables } from './roleScope';
import { themeNames, themeProblems } from './themeProblems';
import { themeParametersToStyle } from './themeStyles';

const paths = (theme: ThemeOverrides) => themeProblems(theme).map((p) => p.path);

describe("a theme's own colours", () => {
  it('writes each as a role, from a literal, a ramp position or another role', () => {
    const style = themeParametersToStyle({
      roles: { textStrong: '#2e2848', gutter: 'text-muted', wash: 'accent-50', ink: 'textStrong' },
    });
    expect(style['--we-role-text-strong']).toBe('#2e2848');
    expect(style['--we-role-gutter']).toBe('var(--we-role-text-muted)');
    expect(style['--we-role-wash']).toBe('var(--we-color-accent-50)');
    expect(style['--we-role-ink']).toBe('var(--we-role-text-strong)');
  });

  it('reads one inside a shadow or a gradient in either spelling, and leaves CSS words alone', () => {
    const style = themeParametersToStyle({
      roles: { markGlow: '#7c3aed' },
      shadows: { md: '0 0 12px markGlow, 0 1px 2px currentColor' },
      gradients: { headline: 'linear-gradient(90deg, markGlow, AliceBlue, surfaceRaised)' },
      components: { badge: { shadow: '0 0 0 3px markGlow', hover: { shadow: '0 0 4px mark-glow' } } },
    });
    expect(style['--we-shadow-md']).toBe('0 0 12px var(--we-role-mark-glow), 0 1px 2px currentColor');
    expect(style['--we-gradient-headline']).toBe(
      'linear-gradient(90deg, var(--we-role-mark-glow), AliceBlue, var(--we-role-surface-raised))',
    );
    expect(style['--we-theme-badge-shadow']).toBe('0 0 0 3px var(--we-role-mark-glow)');
    expect(style['--we-theme-badge-hover-shadow']).toBe('0 0 4px var(--we-role-mark-glow)');
  });

  it('lets a built-in pin name a role or a ramp step, and leaves what a pin always said alone', () => {
    const style = themeParametersToStyle({
      roles: { surface: 'page', textMuted: 'neutral-500', focusGap: 'white', page: 'oklch(98% 0.01 278)' },
    });
    expect(style['--we-role-surface']).toBe('var(--we-role-page)');
    expect(style['--we-role-text-muted']).toBe('var(--we-color-neutral-500)');
    expect(style['--we-role-focus-gap']).toBe('white');
    expect(style['--we-role-page']).toBe('oklch(98% 0.01 278)');
  });

  it('writes no colour under a name a template could not write', () => {
    const style = themeParametersToStyle({ roles: { navy: '#000080', 'teal-400': '#0ff' } as ThemeOverrides['roles'] });
    expect(style['--we-role-navy']).toBeUndefined();
    expect(style['--we-role-teal-400']).toBeUndefined();
  });

  it('is a colour wherever the theme takes one: a fill, words, a type role, a state', () => {
    expect(
      themeProblems({
        roles: { gutter: '#4d576a', wash: 'accent-50' },
        typeStyles: { caption: { color: 'gutter' }, label: { color: '#123456' } },
        components: { card: { fill: 'wash', hover: { border: 'gutter' } } },
      }),
    ).toEqual([]);
  });

  it('refuses a name a template could not write, and a pin that is no colour', () => {
    expect(paths({ roles: { navy: '#000080' } as ThemeOverrides['roles'] })).toEqual(['roles.navy']);
    expect(paths({ roles: { 'Big-Ink': '#000' } as ThemeOverrides['roles'] })).toEqual(['roles.Big-Ink']);
    expect(paths({ roles: { gutter: 'nonsense' } })).toEqual(['roles.gutter']);
    expect(paths({ dark: { roles: { navy: '#000' } as ThemeOverrides['roles'] } })).toEqual(['dark.roles.navy']);
    // A colour nobody declared is still no colour.
    expect(paths({ components: { card: { fill: 'wash' } } })).toEqual(['components.card.fill']);
  });

  it('lists the names a theme supplies, on its sides too', () => {
    const names = themeNames({
      roles: { textStrong: '#000', page: '#fff' },
      dark: { roles: { gutter: '#111' } },
      typeStyles: { kicker: { weight: 700 }, body: { size: '14px' } },
      components: { button: { variants: { pill: { radius: 'pill' }, soft: {} } } },
    });
    expect([...names.colors].sort()).toEqual(['gutter', 'text-strong']);
    expect([...names.typeRoles]).toEqual(['kicker']);
    expect([...(names.variants.get('button') ?? [])]).toEqual(['pill', 'soft']);
  });

  it('re-declares one stated as a role where a tone re-points the roles, and no built-in pin', () => {
    const style = themeParametersToStyle({ roles: { wash: 'accent-soft', surface: 'page', ink: '#000' } });
    const scoped = roleValuedVariables(style).map(([prop]) => prop);
    expect(scoped).toContain('--we-role-wash');
    expect(scoped).not.toContain('--we-role-surface');
    expect(scoped).not.toContain('--we-role-ink');
  });
});

describe("a theme's own colours set as words", () => {
  const faint: ThemeOverrides = {
    roles: { whisper: '#eeeeee' },
    typeStyles: { caption: { color: 'whisper' } },
  };

  it('are held to the floor body text is on a card', () => {
    expect(rolesBelowFloors(faint)).toEqual(['whisper']);
    expect(rolesBelowFloors({ ...faint, roles: { whisper: '#222222' } })).toEqual([]);
    // Named and never set as words: nothing to measure.
    expect(rolesBelowFloors({ roles: { whisper: '#eeeeee' } })).toEqual([]);
  });

  it('take the text role under recommended contrast, rather than drawing nothing', () => {
    expect(withRecommendedContrast(faint).roles).toEqual({ whisper: 'var(--we-role-text)' });
  });
});
