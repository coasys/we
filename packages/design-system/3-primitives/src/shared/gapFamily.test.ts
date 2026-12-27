/**
 * A gap on a Lit primitive names a theme family as it does on a Solid component.
 *
 * `gap: 'tight'` is a gap family, and `buildLayoutStyles` resolves it to the theme's chain. The Lit
 * path called `tokenVar` without the axis, so the same prop on a `we-button` became
 * `var(--we-space-tight)`, which nothing declares: the gap was zero and the console warned.
 */
import { describe, expect, it } from 'vitest';

import { updateAllCustomVars } from './helpers';

describe('gap families on a primitive', () => {
  const varsFor = (props: Record<string, unknown>) => {
    const el = document.createElement('div');
    updateAllCustomVars(el, 'button', props);
    return el.style;
  };

  it('resolves a family name on gap, row gap and column gap', () => {
    const style = varsFor({ gap: 'tight', rowGap: 'related', columnGap: 'tight' });
    for (const name of ['gap', 'row-gap', 'column-gap']) {
      const value = style.getPropertyValue(`--we-button-${name}`);
      expect(value).not.toContain('--we-space-tight');
      expect(value).not.toContain('--we-space-related');
      expect(value).toMatch(/^var\(/);
    }
  });

  it('still resolves a scale step', () => {
    expect(varsFor({ gap: '200' }).getPropertyValue('--we-button-gap')).toBe('var(--we-space-200)');
  });
});
