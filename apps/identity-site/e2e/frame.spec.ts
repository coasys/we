import { expect, type Page, test } from '@playwright/test';

import { APP_ORIGIN, SITE, startWorld, STRANGER_ORIGIN, type World } from './servers.ts';

let world: World;
test.beforeEach(async ({ context }) => {
  world = await startWorld('dist-e2e');
  // These tests ride a desktop browser with no sealed master key: the development switch keeps
  // `/connect` from showing the "open this on your phone" guidance a computer gets (`device.spec.ts`).
  await context.addInitScript(() => window.localStorage.setItem('coasys-any-device', '1'));
});
test.afterEach(async () => {
  await world.close();
});

type Logged = { origin: string; data: { type: string; [key: string]: unknown } };
const log = (page: Page) => page.evaluate(() => (window as unknown as { log: Logged[] }).log);

/** Opens the app's page, opens `/connect` as its popup, waits for `ready`, and sends the request. */
async function openApp(page: Page, origin = APP_ORIGIN) {
  await page.goto(`${origin}/`);
  const popup = page.waitForEvent('popup');
  await page.evaluate(() => (window as unknown as { openConnect(): void }).openConnect());
  const connect = await popup;
  await expect.poll(async () => (await log(page)).some((m) => m.data.type === 'ready' && m.origin === SITE)).toBe(true);
  await page.evaluate(() => (window as unknown as { sendRequest(): void }).sendRequest());
  return connect;
}

test('a listed app is shown to the person by the build’s name; with no identity here the sign-in is denied', async ({
  page,
}) => {
  const connect = await openApp(page);
  await expect(connect.getByText(`Coasys at ${APP_ORIGIN} wants to connect`)).toBeVisible();
  // The app named itself "Page-chosen name": the person is shown the list's name, never that.
  await expect(connect.getByText('Page-chosen name')).toHaveCount(0);
  // The app named the host, so there is no field: no password, email or key to type.
  expect(await connect.locator('input').count()).toBe(0);
  await connect.getByRole('button', { name: 'Connect' }).click();
  await expect(connect.getByRole('link', { name: 'Link this computer' })).toBeVisible();
  await expect
    .poll(async () => (await log(page)).some((m) => m.data.type === 'denied'), { timeout: 20_000 })
    .toBe(true);
  const denied = (await log(page)).find((m) => m.data.type === 'denied')!;
  expect(denied.origin).toBe(SITE);
  expect(denied.data.state).toBe('state-1');
  expect(denied.data.reason).toContain('no identity in this browser');
});

test('an app that is not on the list gets no answer', async ({ page }) => {
  const connect = await openApp(page, STRANGER_ORIGIN);
  await expect(connect.getByText('Request refused')).toBeVisible();
  expect((await log(page)).filter((m) => m.data.type !== 'ready')).toEqual([]);
});

test('a page opened on its own, with no app behind it, asks to be opened from an app', async ({ page }) => {
  await page.goto(`${SITE}/connect`);
  await expect(page.getByText('Open from an app')).toBeVisible();
});

test('the server sends the headers of _headers: nothing can frame any page, and /connect keeps its opener', async ({
  request,
}) => {
  const other = await request.get(`${SITE}/o`);
  expect(other.headers()['x-frame-options']).toBe('DENY');
  expect(other.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const connect = await request.get(`${SITE}/connect`);
  expect(connect.headers()['x-frame-options']).toBe('DENY');
  expect(connect.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(connect.headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(connect.headers()['cross-origin-opener-policy']).toBe('unsafe-none');
  expect(connect.headers()['referrer-policy']).toBe('no-referrer');
});

test('the create and restore pages load and start their first step', async ({ page }) => {
  await page.goto(`${SITE}/create`);
  await expect(page.getByText('Write down your recovery phrase')).toBeVisible();
  await expect(page.locator('li')).toHaveCount(12);
  await page.goto(`${SITE}/restore`);
  await expect(page.getByText('Restore your identity')).toBeVisible();
});
