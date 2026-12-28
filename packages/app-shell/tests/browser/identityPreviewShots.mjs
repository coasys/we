/**
 * Photographs the identity window's guardian screens (NOT CONNECTED: fixed test data) from the built
 * preview (`packages/identity-portal/preview`), served at `WE_PREVIEW_URL`. Run from `packages/app-shell`:
 *
 *   WE_PREVIEW_URL=http://127.0.0.1:8793 WE_BROWSER_SHOTS=<dir> node tests/browser/identityPreviewShots.mjs
 *
 * Each picture is `<file>.png` at 1280px wide and `<file>-390.png` at 390px wide, and the script fails when the window shows nothing, the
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
  ['06-approve-request', 'request', 'Approve recovery for Ana?'],
  ['06-approve-approved', 'approved', 'Approved'],
  ['07-recover-start', 'recover-start', 'Recover my identity'],
  ['07-recover-waiting-approvals', 'recover-waiting', 'Waiting for your guardians'],
  ['07-recover-waiting-delay', 'recover-delay', 'Waiting time'],
  ['07-recover-new-words', 'recover-words', 'Save your recovery phrase'],
  ['07-recover-recovered', 'recovered', 'Identity recovered'],
  ['07-recover-cancelled', 'cancelled', 'Recovery cancelled'],
  // The screens the custody service adds on the Electron app.
  ['08-guardians-handovers', 'queued-handovers', 'Guardians change queued'],
  ['08-guardian-enter-share', 'enter-share', 'Keep a guardian code'],
  ['08-guardian-share-kept', 'share-kept', 'Code kept'],
  ['08-guardian-enter-ask', 'enter-ask', 'Enter their ask'],
  ['08-guardian-approval-code', 'approved-code', 'Approved'],
  ['08-recover-enter-identity', 'enter-identity', 'Recover my identity'],
  ['08-recover-waiting-entry', 'recover-waiting-entry', 'Waiting for your guardians'],
];

const browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox'] });
const problems = [];
for (const width of [1280, 390])
  for (const [file, screen, title] of SHOTS) {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 720 } });
    await page.goto(`${url}/?screen=${screen}`);
    await page.waitForSelector('h1');
    await page.evaluate(() => document.fonts.ready);
    const seen = await page.textContent('h1');
    if (seen !== title) problems.push(`${screen}: the window says "${seen}", not "${title}"`);
    const font = await page.evaluate(() => getComputedStyle(document.querySelector('h1')).fontFamily);
    if (!/Bricolage/.test(font)) problems.push(`${screen}: font is ${font}, not Glow's`);
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
      problems.push(`${screen} at ${width}: overflows`);
    await page.screenshot({ path: join(dir, `${file}${width === 390 ? '-390' : ''}.png`), fullPage: true });
    await page.close();
  }
await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${SHOTS.length * 2} pictures`);
