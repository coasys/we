/**
 * Experiment (REAL-MOSS-DEMO.md): drive the REAL Moss app over its DevTools port.
 *   node scripts/moss-cdp.mjs shot <out.png>             screenshot of Moss's main window
 *   node scripts/moss-cdp.mjs frames                      list frames (Moss main UI + tool iframes)
 *   node scripts/moss-cdp.mjs eval '<js>' [frameUrlPart]  run js in Moss main UI (or a tool frame)
 *   node scripts/moss-cdp.mjs click '<css or text=..>' [frameUrlPart]
 * CDP=http://127.0.0.1:9333 by default.
 */
import { chromium } from 'playwright-core';

const browser = await chromium.connectOverCDP(process.env.CDP ?? 'http://127.0.0.1:9333');
const pages = browser.contexts().flatMap((c) => c.pages());
const page = pages.find((p) => p.url().startsWith('http://localhost:5173')) ?? pages[0];
const [cmd, a, b] = process.argv.slice(2);
const frame = (part) => (part ? page.frames().find((f) => f.url().includes(part)) : page.mainFrame());
try {
  if (cmd === 'resize') {
    // Electron does not expose Browser.setWindowBounds; resize the window from Moss's own renderer.
    await page.evaluate(([w, h]) => window.resizeTo(w, h), [+a, +b]);
    await page.waitForTimeout(500);
    console.log(await page.evaluate(() => [innerWidth, innerHeight]));
  } else if (cmd === 'shot') await page.screenshot({ path: a });
  else if (cmd === 'xy') await page.mouse.click(+a, +b);
  else if (cmd === 'frames') for (const f of page.frames()) console.log(f.url().slice(0, 160));
  else if (cmd === 'eval') console.log(JSON.stringify(await frame(b).evaluate(a), null, 1));
  else if (cmd === 'click') await frame(b).locator(a).first().click({ timeout: 10000 });
  else if (cmd === 'text') console.log((await frame(a).locator('body').innerText()).slice(0, 3000));
} finally {
  // connectOverCDP: close() only disconnects; Moss keeps running.
  await browser.close();
}
