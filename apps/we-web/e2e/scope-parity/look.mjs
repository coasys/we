/**
 * One look at the app on the harness's stage: `node look.mjs <who> <backend> <path> [actions.json]`.
 * Opens the app as that account with `?backend=`, runs the actions (click/fill/press/wait/goto by
 * role and name), then writes a screenshot and the aria snapshot to `$WE_PARITY_SHOTS/<tag>.*`.
 * A driver for finding the way through the UI; `click-through.e2e.mjs` is the journey itself.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import * as h from '@we/e2e';

const [who, backend, path = '/', actionsFile, tag = `${who}-${backend}`] = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.WE_PARITY_STATE ?? '/tmp/we-parity-state.json', 'utf8'));
const SHOTS = process.env.WE_PARITY_SHOTS ?? '/tmp/we-parity-shots';
const account = state.accounts[who];

const browser = await h.launchBrowser();
const dev = await h.device(browser, state.executor, account, { name: who });
await dev.context.addInitScript((b) => localStorage.setItem('we.backend', b), backend);
const page = await dev.tab('main');
const actions = actionsFile ? JSON.parse(readFileSync(actionsFile, 'utf8')) : [];
let failed;
try {
  await page.goto(`${state.app.url}${path}`);
  await page.waitForTimeout(Number(process.env.WE_PARITY_SETTLE ?? 15000));
  for (const a of actions) {
    const loc = a.role
      ? page.getByRole(a.role, { name: a.name, exact: a.exact ?? false }).nth(a.nth ?? 0)
      : a.text
        ? page.getByText(a.text, { exact: a.exact ?? false }).nth(a.nth ?? 0)
        : a.css
          ? page.locator(a.css).nth(a.nth ?? 0)
          : null;
    if (a.do === 'click') await loc.click({ timeout: a.timeout ?? 20000, ...(a.button ? { button: a.button } : {}) });
    else if (a.do === 'hover') await loc.hover({ timeout: a.timeout ?? 20000 });
    else if (a.do === 'fill') await loc.fill(a.value, { timeout: a.timeout ?? 20000 });
    else if (a.do === 'type') await loc.pressSequentially(a.value, { timeout: a.timeout ?? 20000, delay: 30 });
    else if (a.do === 'press') await page.keyboard.press(a.key);
    else if (a.do === 'wait') await page.waitForTimeout(a.ms);
    else if (a.do === 'waitFor') await loc.waitFor({ timeout: a.timeout ?? 60000 });
    else if (a.do === 'goto') await page.goto(`${state.app.url}${a.path}`);
    else if (a.do === 'shot') await page.screenshot({ path: join(SHOTS, `${a.tag}.png`) });
  }
} catch (error) {
  failed = error;
}
await page.screenshot({ path: join(SHOTS, `${tag}.png`) });
writeFileSync(
  join(SHOTS, `${tag}.aria.txt`),
  await page
    .locator('body')
    .ariaSnapshot()
    .catch((e) => String(e)),
);
writeFileSync(join(SHOTS, `${tag}.log.txt`), dev.logs.join('\n'));
await browser.close();
if (failed) {
  console.error('FAILED', failed.message.split('\n')[0]);
  process.exit(1);
}
console.log('OK', tag);
