/**
 * Measure a design's page and print a draft `tokens.css` in WE's names.
 *
 * ```sh
 * node scripts/design-tokens.mjs path/to/design.html [--width 1440] [--shot design.png] > tokens.css
 * pnpm --filter @we/themes theme:from-tokens tokens.css > theme.json
 * ```
 *
 * For a design that arrives as HTML and CSS without WE's variables (or any): it opens the page and
 * reads what it draws — fills by area, text colours by characters, a button's fill, the faces, the
 * corners — and names each as the WE variable it is used as. What was counted goes to stderr, so a
 * wrong guess is one line to correct rather than a theme to debug. See `designTokens.mjs`.
 *
 * `--shot` also photographs the page at the viewport and scale `shoot` renders at (width × 900, 2×),
 * so it can be the target of `shoot --diff`.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { chromium } from 'playwright-core';

import { pickTokens, sample, tokensCss } from './designTokens.mjs';

const args = process.argv.slice(2);
const VALUED = new Set(['--width', '--shot']);
const valueOf = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const target = args.find((a, i) => !a.startsWith('--') && !VALUED.has(args[i - 1]));
if (!target) {
  console.error('usage: node scripts/design-tokens.mjs <design.html | url> [--width 1440] [--shot design.png]');
  process.exit(1);
}
const width = Number(valueOf('--width')) || 1440;
const shot = valueOf('--shot');
const url = /^https?:/.test(target) ? target : pathToFileURL(resolve(target)).href;

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const picked = pickTokens(await page.evaluate(sample));
  process.stdout.write(tokensCss(picked, target));
  for (const line of picked.report) console.error(line);
  if (shot) {
    await page.screenshot({ path: resolve(shot) });
    console.error(`shot: ${resolve(shot)}`);
  }
} finally {
  await browser.close();
}
