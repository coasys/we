/**
 * A two-sided theme's sides, each a theme of its own, for drawing both at once: the Look section's
 * card cut between them. Each must be worn whichever side the person wears, so neither carries the
 * other side to switch to.
 */
import { describe, expect, it } from 'vitest';

import { sidesOf } from '../src/rendererFunctions';

describe('a theme’s two sides', () => {
  const slate = { polarity: 'dark', accentHue: 250, light: { polarity: 'light', roles: { page: '#fff' } } };

  it('gives each side as a theme with no sides left to switch between', () => {
    const sides = sidesOf(JSON.stringify(slate));
    expect(sides.light).toEqual({ polarity: 'light', accentHue: 250, roles: { page: '#fff' } });
    expect(sides.dark).toEqual({ polarity: 'dark', accentHue: 250 });
  });

  it('reads one stated side as two: the base is the other', () => {
    expect(Object.keys(sidesOf(slate))).toEqual(['light', 'dark']);
  });

  it('gives nothing for a theme with one look, or for what is not a theme', () => {
    expect(sidesOf({ polarity: 'dark' })).toEqual({});
    expect(sidesOf('not json')).toEqual({});
    expect(sidesOf(null)).toEqual({});
    expect(sidesOf([1])).toEqual({});
  });
});
