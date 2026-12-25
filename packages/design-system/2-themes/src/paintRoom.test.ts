import { describe, expect, it } from 'vitest';

import { paintRoom, shadowReach } from './paintRoom';

describe('shadowReach', () => {
  it('reads offset, blur and spread off each outward layer', () => {
    expect(shadowReach('0 0 0 2px red, 0 0 0 4px blue', 24)).toBe(4);
    expect(shadowReach('0 0 12px 2px rgb(0 0 0 / 0.3)', 24)).toBe(14);
  });

  it('keeps a function with commas in one layer', () => {
    expect(
      shadowReach(
        '0 0 0 1px var(--we-role-accent), 0 0 28px color-mix(in oklab, var(--we-role-accent) 35%, transparent)',
        0,
      ),
    ).toBe(28);
  });

  it('counts nothing for a drop shadow, an inset layer, a token or none', () => {
    expect(shadowReach('0 24px 60px rgb(0 0 0 / 0.5)', 0)).toBe(0);
    expect(shadowReach('inset 0 0 0 3px red', 24)).toBe(0);
    expect(shadowReach('md', 24)).toBe(0);
    expect(shadowReach('none', 24)).toBe(0);
  });

  it('reads the glow word as the glow', () => {
    expect(shadowReach('glow', 16)).toBe(16);
  });
});

describe('paintRoom', () => {
  it('is nothing for a theme that paints nothing past its boxes', () => {
    expect(paintRoom({})).toBe(0);
    expect(paintRoom({ glowIntensity: 'none' })).toBe(0);
  });

  it('is the glow for a theme that glows', () => {
    expect(paintRoom({ glowIntensity: 'strong' })).toBe(24);
  });

  it('is the widest shadow a component declares, in any state, when that is wider than the glow', () => {
    expect(
      paintRoom({
        glowIntensity: 'strong',
        components: {
          'board-card': { selected: { shadow: '0 0 0 1px red, 0 0 28px red' } },
        } as never,
      }),
    ).toBe(28);
  });
});
