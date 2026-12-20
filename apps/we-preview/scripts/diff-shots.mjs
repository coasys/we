/**
 * How many pixels of a render differ from a design's, and where.
 *
 * ```sh
 * node scripts/diff-shots.mjs render.png design.png [diff.png]
 * ```
 *
 * For a conversion's loop: `design-tokens.mjs --shot` photographs the design, `we-render --bare`
 * the template, both at the same viewport and scale; this prints the count, its share of the image
 * and the box the differences fall in, and writes the render with each differing pixel in magenta
 * (to `diff.png`, else beside the render). It exits 1 when any pixel differs, 2 when it could not
 * compare, so a script can stop on a regression. `shoot --diff` does the same for a fixture.
 */
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { chromium } from 'playwright-core';

import { diffImages } from './diffImages.mjs';

const [renderArg, targetArg, outArg] = process.argv.slice(2);
if (!renderArg || !targetArg) {
  console.error('usage: node scripts/diff-shots.mjs <render.png> <design.png> [diff.png]');
  process.exit(2);
}
const renderPath = resolve(renderArg);
const out = resolve(outArg ?? renderPath.replace(/\.png$/i, '') + '-diff.png');

const browser = await chromium.launch({ channel: 'chrome' });
let result;
try {
  const page = await browser.newPage();
  result = await diffImages(page, renderPath, resolve(targetArg));
} finally {
  await browser.close();
}

if (result.error) {
  console.error(`diff refused: ${result.error}`);
  process.exit(2);
}
console.log(
  `${result.count} px differ (${(result.share * 100).toFixed(2)}%)` +
    (result.box ? ` in [${result.box.join(', ')}]` : ''),
);
if (result.count) {
  await writeFile(out, Buffer.from(result.image, 'base64'));
  console.log(`marked: ${out}`);
  process.exit(1);
}
