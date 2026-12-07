/**
 * The area a globe frames when it fits its data: every layer's, covered by the narrowest area —
 * across the antimeridian when that is narrower — and never so small that one point is a roof.
 */
import { describe, expect, it, vi } from 'vitest';

import { atLeast, boundsOf, FrameLink, unionOf } from './frame';

describe('the area a globe frames', () => {
  it('covers the points it is given', () => {
    expect(
      boundsOf([
        [-0.12, 51.5],
        [2.35, 48.86],
      ]),
    ).toEqual({ west: -0.12, south: 48.86, east: 2.35, north: 51.5 });
    expect(boundsOf([])).toBeNull();
  });

  it('crosses the antimeridian rather than going the long way round', () => {
    const area = boundsOf([
      [174.8, -36.8], // Auckland
      [-149.6, -17.5], // Tahiti
    ])!;
    expect(area.west).toBeCloseTo(174.8);
    expect(area.east).toBeCloseTo(-149.6);
  });

  it('covers every layer’s area, and forgets a layer that goes', () => {
    const link = new FrameLink();
    const heard = vi.fn();
    link.subscribe(heard);
    link.forLayer('tools').extent({ west: 0, south: 0, east: 1, north: 1 });
    link.forLayer('events').extent({ west: 5, south: -2, east: 6, north: 0.5 });
    expect(link.covered()).toEqual({ west: 0, south: -2, east: 6, north: 1 });
    link.forLayer('events').extent(null);
    expect(link.covered()).toEqual({ west: 0, south: 0, east: 1, north: 1 });
    expect(heard).toHaveBeenCalledTimes(3);
    expect(unionOf([])).toBeNull();
  });

  it('grows one point into a neighbourhood', () => {
    const area = atLeast({ west: -0.1, south: 51.5, east: -0.1, north: 51.5 }, 0.01);
    expect(area.east - area.west).toBeCloseTo(0.01);
    expect(area.north - area.south).toBeCloseTo(0.01);
    expect((area.west + area.east) / 2).toBeCloseTo(-0.1);
  });
});
