/**
 * A space's own hue: chosen, it draws the cover; unchosen, the cover is the one its id always gave.
 * And the hue a colour picker's answer has, which is how a person chooses one.
 */
import { COLOR_FAMILIES } from '@we/tokens';
import { describe, expect, it } from 'vitest';

import { hueOfColour, seededCover, seededHue } from './seeded';

describe('seededCover with a hue', () => {
  it('draws the hue given instead of the id’s, a quarter-turn on for the second glow', () => {
    const cover = seededCover('space-1', 200);
    expect(cover).toContain(' 200 / 0.9)');
    expect(cover).toContain(' 290 / 0.8)');
    expect(cover).toContain(' 210)');
  });

  it('keeps the glows where the id puts them', () => {
    const positions = (cover: string) => cover.match(/at [\d.-]+% [\d.-]+%/g);
    expect(positions(seededCover('space-1', 200))).toEqual(positions(seededCover('space-1')));
  });

  it('is exactly today’s cover without one, or with anything that is not a number', () => {
    // The cover every space had before a hue could be chosen, pinned so a change to it is seen.
    const today = seededCover('space-1');
    expect(today).toContain(` ${seededHue('space-1')} / 0.9)`);
    expect(seededCover('space-1', undefined)).toBe(today);
    expect(seededCover('space-1', Number.NaN)).toBe(today);
    expect(seededCover('space-1', '40' as unknown as number)).toBe(today);
  });

  it('turns a hue off the wheel back onto it', () => {
    expect(seededCover('space-1', 400)).toBe(seededCover('space-1', 40));
    expect(seededCover('space-1', -20)).toBe(seededCover('space-1', 340));
  });
});

describe('hueOfColour', () => {
  it('reads a family by name, or a step of its scale, as the family’s own hue', () => {
    expect(hueOfColour('teal')).toBe(COLOR_FAMILIES.teal.hue);
    expect(hueOfColour('orange')).toBe(COLOR_FAMILIES.orange.hue);
    expect(hueOfColour('accent')).toBe(COLOR_FAMILIES.accent.hue);
    expect(hueOfColour('teal-500')).toBe(COLOR_FAMILIES.teal.hue);
  });

  it('gives neutral no hue', () => {
    expect(hueOfColour('neutral')).toBeUndefined();
    expect(hueOfColour('neutral-500')).toBeUndefined();
  });

  it('reads a CSS colour as its OKLCH hue, a whole degree', () => {
    // sRGB red is OKLCH hue 29.23.
    expect(hueOfColour('#ff0000')).toBe(29);
    expect(hueOfColour('#f00')).toBe(29);
    expect(hueOfColour('rgb(255, 0, 0)')).toBe(29);
    expect(hueOfColour('hsl(0, 100%, 50%)')).toBe(29);
    // An oklch() is read as written, even out of the sRGB gamut.
    expect(hueOfColour('oklch(0.7 0.3 145.6)')).toBe(146);
    expect(hueOfColour('oklch(70% 0.1 359.7)')).toBe(0);
  });

  it('gives a grey, and anything that is not a colour, no hue', () => {
    expect(hueOfColour('#808080')).toBeUndefined();
    expect(hueOfColour('#ffffff')).toBeUndefined();
    expect(hueOfColour('oklch(0.5 0 120)')).toBeUndefined();
    expect(hueOfColour('not a colour')).toBeUndefined();
    expect(hueOfColour('')).toBeUndefined();
    expect(hueOfColour(42)).toBeUndefined();
    expect(hueOfColour(null)).toBeUndefined();
  });
});
