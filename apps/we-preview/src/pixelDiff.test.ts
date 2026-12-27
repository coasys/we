import { describe, expect, it } from 'vitest';

// @ts-expect-error: a plain .mjs script, shared with the browser; its JSDoc is the contract.
import { pixelDiff } from '../scripts/pixelDiff.mjs';

type Diff = { count: number; share: number; box: [number, number, number, number] | null; mask: Uint8Array };
const diff = pixelDiff as (a: Uint8Array, b: Uint8Array, width: number, threshold?: number) => Diff;

/** A `width` × `height` image of one colour. */
const flat = (width: number, height: number, [r, g, b]: [number, number, number]) => {
  const out = new Uint8Array(width * height * 4);
  for (let i = 0; i < out.length; i += 4) out.set([r, g, b, 255], i);
  return out;
};

describe('pixelDiff', () => {
  it('finds nothing between identical images, and ignores noise under the threshold', () => {
    const a = flat(4, 3, [100, 100, 100]);
    expect(diff(a, flat(4, 3, [100, 100, 100]), 4)).toMatchObject({ count: 0, share: 0, box: null });
    expect(diff(a, flat(4, 3, [108, 92, 100]), 4).count).toBe(0);
  });

  it('counts a pixel one channel moves past the threshold in, and bounds where they are', () => {
    const a = flat(4, 3, [100, 100, 100]);
    const b = flat(4, 3, [100, 100, 100]);
    b.set([100, 100, 109], (1 * 4 + 2) * 4); // x 2, y 1
    b.set([0, 100, 100], (2 * 4 + 3) * 4); // x 3, y 2
    const result = diff(a, b, 4);
    expect(result.count).toBe(2);
    expect(result.share).toBeCloseTo(2 / 12);
    expect(result.box).toEqual([2, 1, 4, 3]);
    expect([...result.mask].map((v, p) => (v ? p : -1)).filter((p) => p >= 0)).toEqual([6, 11]);
  });

  it('refuses images of different sizes rather than comparing misaligned rows', () => {
    expect(() => diff(flat(4, 3, [0, 0, 0]), flat(3, 4, [0, 0, 0]).subarray(0, 40), 4)).toThrow(/differ in size/);
  });
});
