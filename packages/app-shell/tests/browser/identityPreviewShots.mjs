/**
 * Photographs the identity window's guardian screens (NOT CONNECTED: fixed test data) from the built
 * preview (`packages/identity-portal/preview`), served at `WE_PREVIEW_URL`. Run from `packages/app-shell`:
 *
 *   WE_PREVIEW_URL=http://127.0.0.1:8793 WE_BROWSER_SHOTS=<dir> node tests/browser/identityPreviewShots.mjs
 *
 * Each picture is `<file>.png`, at 1280px wide, and the script fails when the window shows nothing, the
 * failure screen, or a font that is not Glow's.
 */
import { chromium } from 'playwright-core';
import { chromePath } from '@we/e2e/env';
import { join } from 'node:path';

const url = process.env.WE_PREVIEW_URL ?? 'http://127.0.0.1:8793';
const dir = process.env.WE_BROWSER_SHOTS;
if (!dir) throw new Error('WE_BROWSER_SHOTS must name the folder for the pictures');

/** [file, preview screen, title the window must show]. */
const SHOTS = [
  ['05-guardians-choosing', 'choose', 'Choose your guardians'],
  ['05-guardians-choosing-refused', 'choose-refused', 'Choose your guardians'],
  ['05-guardians-queued', 'queued', 'Guardians change queued'],
  ['06-approve-request', 'request', 'Approve recovery for Dana?'],
  ['06-approve-approved', 'approved', 'Approved'],
  ['07-recover-start', 'recover-start', 'Recover my identity'],
  ['07-recover-waiting-approvals', 'recover-waiting', 'Waiting for your guardians'],
  ['07-recover-waiting-delay', 'recover-delay', 'Waiting time'],
  ['07-recover-new-words', 'recover-words', 'Save your recovery phrase'],
  ['07-recover-recovered', 'recovered', 'Identity recovered'],
  ['07-recover-cancelled', 'cancelled', 'Recovery cancelled'],
];

const browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
for (const [file, screen, title] of SHOTS) {
  await page.goto(`${url}/?screen=${screen}`);
  await page.waitForSelector('h1');
  await page.evaluate(() => document.fonts.ready);
  const seen = await page.textContent('h1');
  if (seen !== title) problems.push(`${screen}: the window says "${seen}", not "${title}"`);
  const font = await page.evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily);
  if (!/Bricolage/.test(font)) problems.push(`${screen}: font is ${font}, not Glow's`);
  await page.screenshot({ path: join(dir, `${file}-1280.png`) });
}
await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${SHOTS.length} pictures`);
