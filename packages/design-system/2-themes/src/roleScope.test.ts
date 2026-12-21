/**
 * The rule that re-declares a theme's colours stated as roles where a tone or an inverted surface
 * re-points the roles. Drawn in a browser in @we/primitives' themeVocabulary.browser.test.ts.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { clearRoleScope, roleScopeRule, roleValuedVariables, THEME_SCOPE_ATTR, writeRoleScope } from './roleScope';

afterEach(() => {
  document.head.querySelectorAll('style[data-we-themed-root]').forEach((sheet) => sheet.remove());
  document.body.innerHTML = '';
});

describe("a theme's colours stated as roles, where a role is re-pointed", () => {
  it('takes only the component and type variables a role is named in', () => {
    expect(
      roleValuedVariables({
        '--we-theme-button-fill': 'var(--we-role-accent)',
        '--we-theme-button-radius': '4px',
        '--we-type-heading-color': 'var(--we-role-text)',
        '--we-role-surface': 'var(--we-role-page)',
        '--we-theme-card-fill': '#fff',
      }),
    ).toEqual([
      ['--we-theme-button-fill', 'var(--we-role-accent)'],
      ['--we-type-heading-color', 'var(--we-role-text)'],
    ]);
  });

  it('scopes the rule to its root and stops it at a theme inside', () => {
    expect(roleScopeRule('3', [['--we-theme-button-fill', 'var(--we-role-accent)']])).toBe(
      "@scope ([data-we-themed-root='3']) to ([data-we-themed-root]) { [data-we-role-scope] { --we-theme-button-fill: var(--we-role-accent); } }",
    );
  });

  it('marks every themed root, writes one rule each, and takes both away when cleared', () => {
    const outer = document.createElement('div');
    const inner = document.createElement('div');
    outer.append(inner);
    document.body.append(outer);
    writeRoleScope(outer, { '--we-theme-button-fill': 'var(--we-role-accent)' });
    // A theme with nothing stated as a role still marks its root, so the outer rule stops there.
    writeRoleScope(inner, { '--we-theme-button-fill': '#f00' });
    expect(outer.getAttribute(THEME_SCOPE_ATTR)).toBeTruthy();
    expect(inner.getAttribute(THEME_SCOPE_ATTR)).toBeTruthy();
    expect(outer.getAttribute(THEME_SCOPE_ATTR)).not.toBe(inner.getAttribute(THEME_SCOPE_ATTR));
    expect(document.head.querySelectorAll('style[data-we-themed-root]')).toHaveLength(1);
    // Written again, the one rule is rewritten rather than another added.
    writeRoleScope(outer, { '--we-theme-button-fill': 'var(--we-role-accent-soft)' });
    const sheets = document.head.querySelectorAll('style[data-we-themed-root]');
    expect(sheets).toHaveLength(1);
    expect(sheets[0].textContent).toContain('var(--we-role-accent-soft)');
    clearRoleScope(outer);
    expect(outer.hasAttribute(THEME_SCOPE_ATTR)).toBe(false);
    expect(document.head.querySelectorAll('style[data-we-themed-root]')).toHaveLength(0);
  });
  it("leaves the app's space theme boundary alone, on its root and in the page", () => {
    // `data-we-theme-scope` marks where a space theme's own CSS is confined. A themed root that is
    // also that boundary keeps it through a write and a clear, and nothing else gains it.
    const space = document.createElement('div');
    space.setAttribute('data-we-theme-scope', '');
    document.body.append(space);
    writeRoleScope(document.documentElement, { '--we-theme-button-fill': 'var(--we-role-accent)' });
    writeRoleScope(space, { '--we-theme-button-fill': 'var(--we-role-accent)' });
    expect(document.querySelectorAll('[data-we-theme-scope]')).toEqual(document.querySelectorAll('div'));
    expect(space.getAttribute('data-we-theme-scope')).toBe('');
    clearRoleScope(space);
    clearRoleScope(document.documentElement);
    expect(space.getAttribute('data-we-theme-scope')).toBe('');
  });
});
