import { describe, expect, it } from 'vitest';

import { font } from '../src/font';
import { radius } from '../src/size';
import { space } from '../src/space';

/** The numbered steps of a scale, in order. */
const steps = (scale: Record<string, string>) =>
  Object.keys(scale)
    .filter((k) => /^\d+$/.test(k))
    .map(Number)
    .sort((a, b) => a - b);

/** Every half step from `from` to 1000. */
const halfSteps = (from: number) => Array.from({ length: (1000 - from) / 50 + 1 }, (_, i) => from + i * 50);

/*
  A template names steps (`fontSize: '650'`, `r: '750'`), and an author or an agent who has learned
  that the spacing scale has a step expects every length scale to have it. A scale with holes turns
  that into a validator error on one prop and not the next, and sends a design's value that falls in
  a hole into the template as a pinned length.
*/
describe('length scales have every half step', () => {
  it('space runs 0 to 1000', () => expect(steps(space)).toEqual(halfSteps(0)));
  it('radius runs 0 to 1000', () => expect(steps(radius)).toEqual(halfSteps(0)));
  it('font size runs 50 to 1000', () => expect(steps(font.size)).toEqual(halfSteps(50)));
  it('each scale grows with its step', () => {
    for (const scale of [space, radius, font.size] as Record<string, string>[]) {
      const px = steps(scale).map((s) => parseFloat(scale[String(s)]));
      expect(px).toEqual([...px].sort((a, b) => a - b));
    }
  });
});
