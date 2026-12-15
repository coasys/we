/**
 * The size step and the dot rule — what "size by contents" computes before any style rule or
 * layout sees it. The steps are where the curve crosses: one child already earns 1.25x, three earn
 * 1.5x, and the jump to 2x waits for fifteen — the doubling-and-doubling the steps exist to say.
 */
import { describe, expect, it } from 'vitest';

import { WEIGHT_BASE, WEIGHT_DOT, weightBox, weightFields, weightStep } from './canvasWeight';

describe('weightStep', () => {
  it('snaps a count to the step below it', () => {
    // 1 + log2(1 + n) / 4 crosses 1.25 at 1 child, 1.5 at 3, 2 at 15.
    expect(weightStep(0)).toBe(1);
    expect(weightStep(1)).toBe(1.25);
    expect(weightStep(2)).toBe(1.25);
    expect(weightStep(3)).toBe(1.5);
    expect(weightStep(14)).toBe(1.5);
    expect(weightStep(15)).toBe(2);
    expect(weightStep(200)).toBe(2);
  });
});

describe('weightBox', () => {
  it('draws a card holding nothing as a dot', () => {
    expect(weightBox(0)).toMatchObject({ form: 'dot', width: WEIGHT_DOT, height: WEIGHT_DOT });
    // A negative or missing count is the same answer, not a card of no size.
    expect(weightBox(-3).form).toBe('dot');
    expect(weightBox(Number.NaN).form).toBe('dot');
  });

  it('scales the base card by the step, content and box together', () => {
    expect(weightBox(1)).toMatchObject({
      form: 'card',
      // Whole pixels, so a step never allots a fractional box two renders would round apart.
      width: Math.round(WEIGHT_BASE.width * 1.25),
      height: Math.round(WEIGHT_BASE.height * 1.25),
      scale: 1.25,
    });
    expect(weightBox(15)).toMatchObject({
      form: 'card',
      width: WEIGHT_BASE.width * 2,
      height: WEIGHT_BASE.height * 2,
      scale: 2,
    });
  });
});

describe('weightFields', () => {
  it('names the box as a node carries it, for the rule and the layout to share', () => {
    expect(weightFields(3)).toEqual({
      sizeForm: 'card',
      sizeWidth: 270,
      sizeHeight: 203,
      sizeScale: 1.5,
    });
    expect(weightFields(0).sizeForm).toBe('dot');
  });
});
