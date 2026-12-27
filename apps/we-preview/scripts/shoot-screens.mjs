/**
 * Take a built-in bundle's pictures: the pages a card offering it shows, drawn from a fixture.
 *
 * ```sh
 * pnpm --filter @we/app-preview dev                                  # the preview, on :3100
 * pnpm --filter @we/app-preview shoot:screens -- --bundle coasys-next
 * pnpm --filter @we/app-preview shoot:screens -- --bundle coasys-next --base http://localhost:3113
 * ```
 *
 * Writes `bundles/<bundle>/screens.json` and a picture beside it for each page, in the shape an
 * example's pictures take (`bundles/examples/<id>/`). The shell's build reads them onto the bundle
 * as `screens` (`generateBundleRegistry.mjs`), and a card offering the bundle shows the first.
 *
 * What each bundle is drawn from lives in {@link BUNDLES} below: the fixture, the app it is drawn
 * inside, and the pages, each opened by pressing the row of that name as a person would. The route
 * written down is wherever that press led within the space, read from the address rather than written here, so it
 * stays true when a template's routes change.
 *
 * Pictures are WebP at 1×, as the examples' are: a card draws them a few hundred pixels wide, and
 * a 2× PNG would be ten times the bytes for nothing anyone sees. Converted in the page, on a canvas,
 * because the box has neither ImageMagick nor `sharp`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../../..');

/** Each bundle with pictures: what it is drawn from, and the pages, in the order a card shows them. */
const BUNDLES = {
  'coasys-next': {
    fixture: 'coasys-next',
    app: 'coasys-next--app',
    pages: [
      { page: 'Feed', press: 'Feed' },
      { page: 'Canvas', press: 'Canvas' },
      { page: 'Board', press: 'Board' },
    ],
  },
};

const WIDTH = 1440;
const HEIGHT = 900;

function parseArgs(argv) {
  const args = { base: 'http://localhost:3100', wait: 2500 };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split('=');
    const value = () => inline ?? argv[++i];
    if (flag === '--bundle') args.bundle = value();
    else if (flag === '--base') args.base = value();
    else if (flag === '--wait') args.wait = Number(value());
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const plan = BUNDLES[args.bundle];
if (!plan) {
  console.error(`--bundle is one of: ${Object.keys(BUNDLES).join(', ')}`);
  process.exit(1);
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const query = new URLSearchParams({ fixture: plan.fixture, app: plan.app });
  await page.goto(`${args.base}/?${query}`);
  // Up once the first page's row is there to press.
  await page.getByText(plan.pages[0].press, { exact: true }).first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(args.wait);

  const dir = resolve(repoRoot, 'bundles', args.bundle);
  await mkdir(dir, { recursive: true });
  const screens = [];
  for (const { page: name, press } of plan.pages) {
    await page.getByText(press, { exact: true }).first().click();
    await page.waitForTimeout(args.wait);
    // Off whatever was pressed, so no row is drawn hovered.
    await page.mouse.move(WIDTH - 1, HEIGHT - 1);
    await page.waitForTimeout(300);
    const png = await page.screenshot();
    const webp = await page.evaluate(async (b64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', 0.86).split(',')[1];
    }, png.toString('base64'));
    const file = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-desktop.webp`;
    await writeFile(resolve(dir, file), Buffer.from(webp, 'base64'));
    // Within the space, as an example's routes are: the fixture's space id is nothing a card needs.
    const route = new URL(page.url()).pathname.replace(/^\/space\/[^/]+/, '') || '/';
    screens.push({ file, route, page: name, device: 'desktop', width: WIDTH, height: HEIGHT });
    console.log(`${file} — ${name}, ${route}`);
  }
  await writeFile(resolve(dir, 'screens.json'), `${JSON.stringify(screens, null, 2)}\n`);
  console.log(`bundles/${args.bundle}/screens.json — ${screens.length} picture(s)`);
} finally {
  await browser.close();
}
