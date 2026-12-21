/**
 * Re-run every worked conversion and say whether any has drifted from its design.
 *
 * ```sh
 * pnpm --filter @we/app-preview build      # we-render serves the built preview
 * node scripts/check-conversions.mjs [name…]
 * ```
 *
 * Each folder under `conversions/` is a design converted by the route in
 * `docs/guides/converting-a-design.md`: `design.html` as it arrived, `theme.json` holding its look,
 * `template.json` holding only its layout, and `conversion.json` with the viewport, `accepted` (how
 * many pixels still differ), `acceptedBox` (the region they may fall in) and `residuals` (why). This
 * photographs the design, renders the template under the theme and diffs the two. It fails when a
 * conversion differs by more pixels than it was accepted at, or anywhere outside that region, so a
 * change to the design system that moves a converted design is seen. A count that falls is reported
 * too, so the record can be lowered.
 *
 * Both pictures come from the same Chrome on the same machine; font rasterising differs between
 * machines, so the counts are this machine's and the check is for local use rather than CI.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { chromium } from 'playwright-core';

import { diffImages } from './diffImages.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../conversions');
const OUT = resolve(here, '../shots/conversions');
const WE_RENDER = resolve(here, '../../../packages/cli/dist/we-render.js');

const asked = process.argv.slice(2);
const names = asked.length
  ? asked
  : (await readdir(ROOT, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
let failed = false;
try {
  for (const name of names) {
    const dir = join(ROOT, name);
    const record = JSON.parse(await readFile(join(dir, 'conversion.json'), 'utf8'));
    const { width = 1440, height = 900 } = record;

    const designShot = join(OUT, `${name}-design.png`);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await page.goto(pathToFileURL(join(dir, 'design.html')).href, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    // The design at rest: its animations off, as the render is photographed once its motion has
    // settled. Otherwise the design is caught part way through every animation and the two pictures
    // are of different moments, which hides a real regression in an animated design's count.
    await page.addStyleTag({
      content: '*, *::before, *::after { animation: none !important; transition: none !important; }',
    });
    await page.screenshot({ path: designShot });

    // The theme on the template's root, as a space's theme is applied: the template file stays layout.
    const template = JSON.parse(await readFile(join(dir, 'template.json'), 'utf8'));
    const theme = JSON.parse(await readFile(join(dir, 'theme.json'), 'utf8'));
    const themed = join(OUT, `${name}-template.json`);
    await writeFile(themed, JSON.stringify({ ...template, theme }));
    const renderShot = join(OUT, `${name}-render.png`);
    execFileSync(
      'node',
      [WE_RENDER, themed, '--bare', '--viewport', `${width}x${height}`, '--scale', '2', '-o', renderShot],
      { stdio: 'pipe' },
    );

    const result = await diffImages(page, renderShot, designShot);
    await page.close();
    if (result.error) {
      console.log(`✗ ${name}: ${result.error}`);
      failed = true;
      continue;
    }
    const marked = join(OUT, `${name}-diff.png`);
    await writeFile(marked, Buffer.from(result.image, 'base64'));
    const accepted = record.accepted ?? 0;
    // A residual is accepted where it is, not only at its size: a regression elsewhere can lower the
    // total (text that grows can land nearer a taller row), so a difference outside `acceptedBox` fails.
    const within = (box, bound) =>
      !box || (bound && box[0] >= bound[0] && box[1] >= bound[1] && box[2] <= bound[2] && box[3] <= bound[3]);
    const strays = !within(result.box, record.acceptedBox);
    const bad = result.count > accepted || strays;
    const verdict = bad ? '✗' : '✓';
    if (bad) failed = true;
    console.log(
      `${verdict} ${name}: ${result.count} px differ (accepted ${accepted})` +
        (strays
          ? ` — outside the accepted region: [${result.box.join(', ')}] not within [${record.acceptedBox ?? ''}]`
          : '') +
        (!bad && result.count < accepted ? ' — fewer than recorded; lower `accepted`' : '') +
        (result.count ? `  →  ${marked}` : ''),
    );
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
