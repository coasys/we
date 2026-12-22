import { expect, type Page, test } from '@playwright/test';

import { APP_ORIGIN, SITE, startWorld, STRANGER_ORIGIN, type World } from './servers.ts';

let world: World;
test.beforeEach(async () => {
  world = await startWorld('dist-e2e');
});
test.afterEach(async () => {
  await world.close();
});

type Logged = { origin: string; data: { type: string; [key: string]: unknown } };
const log = (page: Page) => page.evaluate(() => (window as unknown as { log: Logged[] }).log);

/** Opens the app's page, waits for the frame's `ready`, and sends the request. */
async function openApp(page: Page) {
  await page.goto(`${APP_ORIGIN}/`);
  await expect.poll(async () => (await log(page)).some((m) => m.data.type === 'ready' && m.origin === SITE)).toBe(true);
  await page.evaluate(() => (window as unknown as { sendRequest(): void }).sendRequest());
  return page.frameLocator('#f');
}

// The master-key signer is not in the site yet: the frame checks the request and answers that it cannot sign.
test('a registered app is shown to the person, and with no signer plugged in is denied', async ({ page }) => {
  const frame = await openApp(page);
  await expect(frame.getByText('Notes at ' + APP_ORIGIN + ' wants to connect')).toBeVisible();
  await expect(frame.getByText('Could not connect')).toBeVisible();
  await expect
    .poll(async () => (await log(page)).some((m) => m.data.type === 'denied'), { timeout: 20_000 })
    .toBe(true);
  const denied = (await log(page)).find((m) => m.data.type === 'denied')!;
  expect(denied.origin).toBe(SITE);
  expect(denied.data).toEqual({ type: 'denied', state: 'state-1', reason: 'no-signer' });
  // The frame offers no password, email or device-link field: the site holds no device key.
  expect(await frame.locator('input').count()).toBe(0);
});

test('a page that is not in the registry gets no answer and is not framed at all by the headers', async ({ page }) => {
  await page.goto(`${STRANGER_ORIGIN}/`);
  await page.waitForTimeout(1500);
  // frame-ancestors lists only the registered app origin: the frame never loads, so it never says `ready`.
  expect(await log(page)).toEqual([]);
});

test('the server sends the headers of _headers: /o cannot be framed and /connect can be, by the app only', async ({
  request,
}) => {
  const other = await request.get(`${SITE}/o`);
  expect(other.headers()['x-frame-options']).toBe('DENY');
  expect(other.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  const connect = await request.get(`${SITE}/connect`);
  expect(connect.headers()['x-frame-options']).toBeUndefined();
  expect(connect.headers()['content-security-policy']).toContain(`frame-ancestors ${APP_ORIGIN}`);
  expect(connect.headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'");
  expect(connect.headers()['referrer-policy']).toBe('no-referrer');
});
