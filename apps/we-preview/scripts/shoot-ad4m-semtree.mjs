/**
 * Experiment (REAL-MOSS-DEMO.md): the semtree VIEW `Polls` on a REAL AD4M executor. Opens the preview
 * URL from `ad4m-demo-executor.mjs`, photographs it, presses Close on the first open poll, and checks
 * that the perspective's own data flipped (read back through a separate Ad4mClient query).
 *
 *   node scripts/shoot-ad4m-semtree.mjs /tmp/ad4m-demo.json <outDir>
 */
import { readFileSync } from 'node:fs';

import { chromium } from 'playwright-core';

const info = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/ad4m-demo.json', 'utf8'));
const out = process.argv[3] ?? '.';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
try {
  await page.goto(info.preview);
  await page.getByText('votes').first().waitFor({ timeout: 120_000 });
  await page.getByRole('button', { name: 'Close' }).first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/real-moss-6-ad4m-polls.png` });
  const before = await page.locator('body').innerText();
  const closes = await page.getByRole('button', { name: 'Close' }).count();
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.waitForFunction(
    (n) => [...document.querySelectorAll('button')].filter((b) => b.textContent?.trim() === 'Close').length < n,
    closes,
    { timeout: 60_000 },
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/real-moss-7-ad4m-after-close.png` });
  const after = await page.locator('body').innerText();
  const links = await page.evaluate(async () => {
    const a = window.__ad4m;
    const all = await a.perspective.get({});
    return all
      .filter((l) => /status/i.test(l.data.predicate ?? ''))
      .map((l) => `${l.data.source} ${l.data.predicate} ${l.data.target} by ${l.author}`);
  });
  console.log('BEFORE\n' + before.slice(0, 600) + '\nAFTER\n' + after.slice(0, 600));
  console.log('PERSPECTIVE status links:\n' + links.join('\n'));
} catch (e) {
  console.log('FAIL', e.message);
  await page.screenshot({ path: `${out}/real-moss-ad4m-fail.png` });
} finally {
  console.log(
    logs
      .filter((l) => /error|ad4m demo|warn/i.test(l))
      .slice(0, 30)
      .join('\n'),
  );
  await browser.close();
}
