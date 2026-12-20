/**
 * Which pixels of two same-sized RGBA images differ, and where.
 *
 * Kept free of the DOM so it can run in the page (`shoot --diff` passes its source to the browser,
 * which decodes the PNGs) and be tested in Node. A pixel differs when any channel moves by more than
 * `threshold`: 8 of 255 absorbs antialiasing noise between two renderers without hiding a colour
 * that is one step off.
 *
 * @param {Uint8ClampedArray | Uint8Array} a RGBA bytes
 * @param {Uint8ClampedArray | Uint8Array} b RGBA bytes, the same length
 * @param {number} width
 * @param {number} [threshold]
 * @returns {{ count: number, share: number, box: [number, number, number, number] | null, mask: Uint8Array }}
 *   `box` is `[left, top, right, bottom]`, right and bottom exclusive; `mask` holds 1 per differing pixel.
 */
export function pixelDiff(a, b, width, threshold = 8) {
  if (a.length !== b.length) throw new Error(`pixelDiff: images differ in size (${a.length} vs ${b.length} bytes)`);
  const pixels = a.length / 4;
  const mask = new Uint8Array(pixels);
  let count = 0;
  let left = Infinity;
  let top = Infinity;
  let right = -1;
  let bottom = -1;
  for (let p = 0; p < pixels; p += 1) {
    const i = p * 4;
    if (
      Math.abs(a[i] - b[i]) > threshold ||
      Math.abs(a[i + 1] - b[i + 1]) > threshold ||
      Math.abs(a[i + 2] - b[i + 2]) > threshold
    ) {
      mask[p] = 1;
      count += 1;
      const x = p % width;
      const y = (p - x) / width;
      if (x < left) left = x;
      if (y < top) top = y;
      if (x >= right) right = x + 1;
      if (y >= bottom) bottom = y + 1;
    }
  }
  return { count, share: pixels ? count / pixels : 0, box: count ? [left, top, right, bottom] : null, mask };
}
