/**
 * A person on a test node, signed in and on WE's own app, with direct messages switched on: what
 * `messages.e2e.mjs` starts from, and what `people.mjs` opens for someone to try by hand.
 */
import * as h from '@we/e2e';

import { dismissNamePrompt } from './space.mjs';

/**
 * The account's app becomes WE's own, the one with Messages: chosen in Settings, as a person does.
 * The build's seed may start people in another app.
 */
export async function useWeApp(page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Apps & templates' }).click();
  await page.getByRole('button', { name: 'Toggle options' }).first().click();
  await page.getByRole('option', { name: /^WE\b/ }).first().click();
  // The chosen app is written to the agent's own data before the chrome swaps over.
  await h.sleep(3_000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Messages', exact: true }).first().waitFor({ timeout: 60_000 });
}

/**
 * A new account on `executor` named `name`, on a device of its own in `browser`, with one tab open on
 * the app at `appUrl`. `opened` collects the device, so the caller can close it, and a failed step
 * can capture its tabs.
 */
export async function openPerson({ browser, executor, appUrl, name, opened, viewport }) {
  const account = await h.signUp(executor, `${name.toLowerCase()}@test.com`);
  const device = await h.device(browser, executor, account, { name, viewport });
  opened.push(device);
  // This node carries letters; WE offers them only where told so (`directMessagesSwitchedOn`).
  await device.context.addInitScript(() => localStorage.setItem('we:direct-messages', 'on'));
  const page = await device.tab('app');
  await page.goto(appUrl);
  await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page, name);
  await useWeApp(page);
  return { name, account, page };
}
