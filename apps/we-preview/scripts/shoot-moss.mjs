/**
 * Experiment (SEMTREE-VIEW.md): photograph the semtree VIEW `Polls` drawn over a Moss tool
 * (`?backend=scope&scope=moss`), press Close on a poll, and check the Moss poll tool's own pool.
 *
 *   node scripts/shoot-moss.mjs [baseUrl] [outDir]
 */
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:3100';
const out = process.argv[3] ?? '.';
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
const logs = [];
page.on('console', (m) => logs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
await page.goto(`${base}/?backend=scope&scope=moss`);
const status = async (q) =>
  page.evaluate((q) => {
    const tool = window.__moss.pollTool;
    const rec = [...tool.pool.values()].find((r) => r.fields.get('question').values[0] === q);
    return rec.fields.get('status').values[0];
  }, q);
try {
  await page.getByText('Lunch at noon?').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Close' }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/semtree-view-polls-before.png` });
  const before = await status('Lunch at noon?');
  const card = page.locator('text=Lunch at noon?').locator('xpath=ancestor::*[.//we-button or .//button][1]');
  await card.getByRole('button', { name: 'Close' }).click();
  await page.waitForFunction(
    () => {
      const tool = window.__moss.pollTool;
      const rec = [...tool.pool.values()].find((r) => r.fields.get('question').values[0] === 'Lunch at noon?');
      return rec.fields.get('status').values[0] === 'closed';
    },
    null,
    { timeout: 10000 },
  );
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/semtree-view-polls-after-close.png` });
  const after = await status('Lunch at noon?');
  const invocations = await page.evaluate(() => window.__moss.pollTool.invocations);
  const buttons = await card.getByRole('button').allInnerTexts();
  console.log(JSON.stringify({ before, after, invocations, lunchButtonsAfter: buttons }, null, 1));
} catch (e) {
  await page.screenshot({ path: `${out}/semtree-view-polls-error.png` });
  console.log('FAILED', e.message);
  console.log(logs.slice(-40).join('\n'));
  process.exitCode = 1;
}
await browser.close();
