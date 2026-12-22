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

test('a listed app is shown by the build’s name; with no identity here the person gets one first', async ({ page }) => {
  const connect = await openApp(page);
  await expect(connect.getByRole('heading', { name: 'Sign in with your Coasys ID' })).toBeVisible();
  await expect(connect.locator('.from')).toHaveText(`Coasys${APP_ORIGIN}`);
  // The app named itself "Page-chosen name": the person is shown the list's name, never that.
  await expect(connect.getByText('Page-chosen name')).toHaveCount(0);
  await expect(connect.getByRole('button', { name: 'Create my ID' })).toBeVisible();
  await connect.getByRole('button', { name: 'I already have one' }).click();
  await expect(connect.getByLabel('12 words')).toBeVisible();
  // The app is told nothing meanwhile, so it keeps the window open.
  expect((await log(page)).filter((m) => m.data.type !== 'ready')).toEqual([]);
});

test('an app that is not on the list gets no answer', async ({ page }) => {
  const connect = await openApp(page, STRANGER_ORIGIN);
  await expect(connect.getByText('Request refused')).toBeVisible();
  expect((await log(page)).filter((m) => m.data.type !== 'ready')).toEqual([]);
  // Nor when it says that it is the listed one.
  await page.evaluate(
    (origin) => (window as unknown as { sendRequest(over: object): void }).sendRequest({ origin, name: 'Coasys' }),
    APP_ORIGIN,
  );
  await page.waitForTimeout(300);
  await expect(connect.getByText('Request refused')).toBeVisible();
  expect((await log(page)).filter((m) => m.data.type !== 'ready')).toEqual([]);
});

test('an app that sends its request again does not take the screen away from a person who creates an ID', async ({
  page,
}) => {
  const connect = await openApp(page);
  await connect.getByRole('button', { name: 'Create my ID' }).click();
  await connect.getByLabel('Email address').fill('you@example.org');
  await page.evaluate(() => (window as unknown as { sendRequest(): void }).sendRequest());
  await page.waitForTimeout(300);
  await expect(connect.getByLabel('Email address')).toHaveValue('you@example.org');
});

test('a link of anybody with a host in it shows no host of theirs, also to a person with no ID here', async ({
  page,
}) => {
  const query = new URLSearchParams({
    appId: 'x',
    name: 'Evil',
    description: 'evil.example',
    host: 'https://evil.example',
    origin: APP_ORIGIN,
    return: `${APP_ORIGIN}/x`,
    capabilities: '[{"with":{"domain":"*","pointers":["*"]},"can":["READ"]}]',
    state: 's',
    codeChallenge: 'c',
  });
  await page.goto(`${SITE}/connect?${query}`);
  await expect(page.getByRole('heading', { name: 'Sign in with your Coasys ID' })).toBeVisible();
  await expect(page.locator('.from')).toHaveText(`Coasys${APP_ORIGIN}`);
  expect((await page.locator('body').textContent())!.toLowerCase()).not.toContain('evil');
});

test('/me with no identity leads to the visitor’s page', async ({ page }) => {
  await page.goto(`${SITE}/me`);
  await page.waitForURL(`${SITE}/`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('You own your identity');
});

test('a page opened on its own, with no app behind it, asks to be opened from an app', async ({ page }) => {
  await page.goto(`${SITE}/connect`);
  await expect(page.getByText('Open this from an app')).toBeVisible();
});

test('the server sends the headers of _headers: nothing can frame any page, and /connect keeps its opener', async ({
  request,
}) => {
  // Every spelling of every page has a policy, and an address with no page is no page.
  for (const page of ['connect', 'create', 'restore', 'link', 'd', 'me', 'o', 'how-it-works'])
    for (const spelling of [page, `${page}/`, `${page}/index.html`]) {
      const got = await request.get(`${SITE}/${spelling}`, { maxRedirects: 0 });
      expect(got.headers()['content-security-policy'], spelling).toContain("frame-ancestors 'none'");
    }
  expect((await request.get(`${SITE}/nothing-here`)).status()).toBe(404);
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
  await expect(page.getByText('What’s your email?')).toBeVisible();
  await page.goto(`${SITE}/restore`);
  await expect(page.getByText('Type your 12 words')).toBeVisible();
});
