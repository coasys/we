/**
 * The person's own hosts, from the first visit on: a phone makes an identity and joins two hosts, a computer
 * is linked and offers both by name. The built site, a real identity-store and real hosts; the phone and
 * the computer are browsers of their own.
 *
 * `HOST_SHOTS` names a folder for a picture of every new screen, at phone and at desktop size.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import decodeQR from 'qr/decode.js';

import { buildSite, openConnect, picture, redeem } from './pages.ts';
import { startHost, startStore } from './programs.ts';
import { embedder, listen, PORTS, SITE, siteListener } from './servers.ts';

const { AD4M_IDENTITY_STORE, AD4M_EXECUTOR, HOST_SHOTS } = process.env;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const EVIL = '<img src=x onerror="window.pwned=1">\u202eCellar';

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(
  !AD4M_IDENTITY_STORE || !AD4M_EXECUTOR,
  'set AD4M_IDENTITY_STORE and AD4M_EXECUTOR to the binaries of an ad4m build',
);

let dir = '';
let store: Awaited<ReturnType<typeof startStore>>;
let garden: Awaited<ReturnType<typeof startHost>>;
let attic: Awaited<ReturnType<typeof startHost>>;
let cellar: Awaited<ReturnType<typeof startHost>>;
let servers: http.Server[] = [];
let phone: BrowserContext;
let computer: BrowserContext;
let words: string[] = [];
/** What any page of the site wrote to its console. */
const said: string[] = [];

/** The site, with the email check at `/api/vouch` that takes any code. */
function siteWithVouch(dist: string): http.RequestListener {
  const site = siteListener(dist);
  return (req, res) => {
    if (!req.url?.startsWith('/api/vouch/')) return site(req, res);
    const started = req.url.endsWith('/start');
    res
      .writeHead(started ? 202 : 200, { 'content-type': 'application/json' })
      .end(started ? '{}' : JSON.stringify({ token: 'e2e' }));
  };
}

/** A phone's browser. `isMobile` is what Chromium says of itself; Firefox is told by the user agent. */
const newPhone = (browser: Browser) =>
  browser.newContext({
    viewport: PHONE,
    userAgent: IPHONE,
    ...(test.info().project.name === 'chromium' ? { isMobile: true } : {}),
  });

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  dir = mkdtempSync(path.join(tmpdir(), 'identity-site-hosts-'));
  store = await startStore(AD4M_IDENTITY_STORE!, 4402, SITE);
  [garden, attic, cellar] = await Promise.all([
    startHost(AD4M_EXECUTOR!, 4403, store, 'Garden'),
    startHost(AD4M_EXECUTOR!, 4405, store, 'Attic'),
    startHost(AD4M_EXECUTOR!, 4407, store, EVIL),
  ]);
  const dist = path.join(dir, 'dist');
  buildSite(dist, store);
  servers = [
    await listen(PORTS.site, siteWithVouch(dist)),
    await listen(PORTS.app, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
  ];
  phone = await newPhone(browser);
  computer = await browser.newContext({ viewport: DESKTOP });
  for (const context of [phone, computer]) context.on('console', (message) => said.push(message.text()));
});

test.afterAll(async () => {
  await phone?.close();
  await computer?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await Promise.all([garden?.stop(), attic?.stop(), cellar?.stop()]);
  await store?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function shot(page: Page, name: string): Promise<void> {
  if (!HOST_SHOTS || test.info().project.name !== 'chromium') return;
  mkdirSync(HOST_SHOTS, { recursive: true });
  const before = page.viewportSize()!;
  for (const [size, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(HOST_SHOTS, `${name}-${size}.png`), fullPage: true });
  }
  await page.setViewportSize(before);
}

/** The next writes of the record from `context` fail as a lost network does, until the answer is called. */
async function losePuts(context: BrowserContext): Promise<() => Promise<void>> {
  const pattern = '**/v1/private/*';
  await context.route(pattern, (route) =>
    route.request().method() === 'PUT' ? route.abort('connectionfailed') : route.continue(),
  );
  return () => context.unroute(pattern);
}

/** "Your devices" on the phone, once it has loaded. */
async function devices(): Promise<Page> {
  const page = await phone.newPage();
  await page.goto(`${SITE}/browsers`);
  await expect(page.getByRole('heading', { name: 'Hosts' })).toBeVisible({ timeout: 20_000 });
  return page;
}

const radios = (page: Page) => page.getByRole('radio');

async function linkComputer(): Promise<void> {
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/link`);
  await expect(pc.locator('img.qr')).toBeVisible();
  const { size, data } = await picture(pc);
  const mobile = await phone.newPage();
  await mobile.goto(decodeQR({ width: size, height: size, data }));
  await mobile.getByRole('button', { name: 'Continue' }).click();
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await mobile.getByLabel('Code on the computer').fill((await pc.locator('.match').textContent())!);
  await mobile.getByRole('button', { name: 'Link this computer' }).click();
  await expect(mobile.getByText('it sees your hosts by name')).toBeVisible({ timeout: 20_000 });
  await shot(mobile, '05-phone-linked');
  await expect(pc.getByText('This browser is linked')).toBeVisible();
  await pc.close();
  await mobile.close();
}

test('a new identity stands when its list cannot be saved, and the next visit saves it', async () => {
  const back = await losePuts(phone);
  const page = await phone.newPage();
  // This store asks for no email check and refuses a token it cannot redeem, so the token stays here.
  await page.route('**/v1/logs/*/events', (route) => {
    const { events } = route.request().postDataJSON() as { events: unknown[] };
    return route.continue({ postData: JSON.stringify({ events }) });
  });
  await page.goto(`${SITE}/create`);
  await expect(page.locator('ol.words li')).toHaveCount(12);
  words = await page.locator('ol.words li').allTextContents();
  await page.getByRole('button', { name: 'Continue' }).click();
  for (const label of await page.locator('label').all()) {
    const position = Number(/\d+/.exec((await label.textContent())!)![0]);
    await label.locator('input').fill(words[position - 1]);
  }
  await page.getByRole('button', { name: 'Check' }).click();
  await page.getByLabel('Email').fill('a@example.org');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('You are all set')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('not saved yet')).toBeVisible();
  await shot(page, '01-phone-created-list-later');
  await page.close();
  await back();

  const list = await devices();
  await expect(list.getByText('This phone')).toBeVisible();
  await expect(list.getByRole('alert')).toHaveCount(0);
  await expect(list.getByText('Safari on iOS')).toBeVisible();
  await shot(list, '02-phone-devices-empty');
  await list.close();
});

test('two hosts join the list by being used, one of them after its save failed', async () => {
  const first = await openConnect(phone);
  await expect(first.popup.getByText('You have no host yet')).toBeVisible({ timeout: 20_000 });
  await shot(first.popup, '03-phone-connect-no-host');
  await first.type(garden.url);
  const one = await first.connect();
  expect(one.type, one.reason).toBe('connected');
  await first.close();

  const back = await losePuts(phone);
  const second = await openConnect(phone);
  await expect(second.popup.getByText('Garden')).toBeVisible({ timeout: 20_000 });
  await second.type(attic.url);
  const two = await second.connect();
  expect(two.type, two.reason).toBe('connected');
  await second.close();
  await back();

  const list = await devices();
  await expect(list.getByText('Garden')).toBeVisible();
  await expect(list.getByText('Attic')).toBeVisible();
  await expect(list.getByText(attic.url)).toBeVisible();
  await list.close();
});

test('a linked computer sees both hosts by name, signs in to one, and offers that one first', async () => {
  await linkComputer();
  const first = await openConnect(computer);
  await expect(radios(first.popup)).toHaveCount(2, { timeout: 20_000 });
  await expect(first.popup.getByText('Garden')).toBeVisible();
  await expect(first.popup.getByLabel('Host address')).toHaveCount(0);
  await shot(first.popup, '06-computer-pick-host');
  await first.popup.getByRole('radio', { name: 'Garden' }).check();
  const answer = await first.connect();
  expect(answer, answer.reason).toMatchObject({ type: 'connected', executor: garden.url });
  expect((await redeem(answer, first.verifier)).session.role).toBe('tenant');
  await first.close();

  const again = await openConnect(computer);
  await expect(radios(again.popup)).toHaveCount(2, { timeout: 20_000 });
  await expect(radios(again.popup).first()).toBeChecked();
  await expect(again.popup.locator('.choices label').first()).toContainText('Garden');
  await again.popup.getByRole('button', { name: 'Use another address' }).click();
  await expect(again.popup.getByLabel('Host address')).toBeVisible();
  await shot(again.popup, '07-computer-other-address');
  await again.close();
});

test('a removed host is gone from the computer’s list', async () => {
  const list = await devices();
  await shot(list, '08-phone-devices');
  await list.getByRole('button', { name: 'Remove Attic' }).click();
  await shot(list, '09-phone-remove-host');
  await list.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(list.getByText('Attic was removed.')).toBeVisible({ timeout: 20_000 });
  await list.close();

  const only = await openConnect(computer);
  await expect(radios(only.popup)).toHaveCount(1, { timeout: 20_000 });
  await expect(only.popup.getByText('You sign in to this host:')).toBeVisible();
  await expect(only.popup.getByText('Attic')).toHaveCount(0);
  await shot(only.popup, '10-computer-one-host');
  // Its address still works by hand only for a host that knows the person, and this one no longer does.
  await only.type(attic.url);
  expect((await only.connect()).type).toBe('denied');
  await only.close();
});

test('a host’s name is only text, on the phone and on the computer', async () => {
  const join = await openConnect(phone);
  await join.type(cellar.url);
  const answer = await join.connect();
  expect(answer.type, answer.reason).toBe('connected');
  await join.close();

  const list = await devices();
  const window = await openConnect(computer);
  await expect(radios(window.popup)).toHaveCount(2, { timeout: 20_000 });
  for (const page of [list, window.popup]) {
    await expect(page.getByText('onerror="window.pwned=1"')).toBeVisible();
    expect(await page.locator('main').textContent()).not.toContain('\u202e');
    await expect(page.locator('main img')).toHaveCount(0);
    expect(await page.evaluate(() => (globalThis as { pwned?: number }).pwned)).toBeUndefined();
  }
  await shot(window.popup, '11-computer-hostile-name');

  // An address that would travel in the clear is refused where the person can type one.
  await list.getByRole('button', { name: /^Change: <img/ }).click();
  await list.getByLabel('Address').fill('http://host.example');
  await list.getByLabel('Name').fill('Cellar');
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('alert')).toContainText('not a host address');
  await shot(list, '12-phone-change-host');
  await list.getByLabel('Address').fill(cellar.url);
  await list.getByLabel('Name').fill('Cellar');
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('button', { name: 'Remove Cellar' })).toBeVisible({ timeout: 20_000 });
  await list.close();
  await window.close();
});

test('two tabs of the phone write at the same time and lose nothing', async () => {
  const [a, b] = await Promise.all([devices(), devices()]);
  const rename = async (page: Page, from: string, to: string) => {
    await page.getByRole('button', { name: `Change: ${from}` }).click();
    await page.getByLabel('Name').fill(to);
    await page.getByRole('button', { name: 'Save' }).click();
  };
  await Promise.all([rename(a, 'Garden', 'Garden 2'), rename(b, 'Cellar', 'Cellar 2')]);
  for (const page of [a, b])
    await expect(page.getByRole('heading', { name: 'Hosts' })).toBeVisible({ timeout: 20_000 });
  await Promise.all([a.close(), b.close()]);
  const list = await devices();
  await expect(list.getByRole('button', { name: 'Remove Garden 2' })).toBeVisible();
  await expect(list.getByRole('button', { name: 'Remove Cellar 2' })).toBeVisible();
  await list.close();
});

test('a new phone gets the list back with the words', async ({ browser }) => {
  const context = await newPhone(browser);
  const page = await context.newPage();
  await page.goto(`${SITE}/restore`);
  await page.getByLabel('Recovery phrase').fill(words.join(' '));
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Identity restored')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto(`${SITE}/browsers`);
  await expect(page.getByText('Garden 2')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('This phone')).toHaveCount(1);
  await context.close();
});

test('a removed computer cannot read the list, even when it is shown an old key log', async () => {
  // The log as the computer last saw it, before the removal.
  const url = `${store.url}/v1/logs/`;
  let before = '';
  await computer.route(`${url}**`, async (route) => {
    const response = await route.fetch();
    before = await response.text();
    await route.fulfill({ response, body: before });
  });
  const seen = await openConnect(computer);
  await expect(radios(seen.popup)).toHaveCount(2, { timeout: 20_000 });
  await seen.close();
  expect(before).toContain('"events"');
  await computer.unroute(`${url}**`);

  const list = await devices();
  await list.getByRole('button', { name: /^Remove (Chrome|Firefox) on / }).click();
  await list.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(list.getByText('was removed.')).toBeVisible({ timeout: 20_000 });
  await list.close();

  // The computer is shown the log from before, so its page goes on as if it were linked.
  await computer.route(`${url}**`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: before,
      headers: { 'access-control-allow-origin': SITE },
    }),
  );
  const answers: number[] = [];
  computer.on('response', (r) => void (r.url().includes('/v1/private/') && answers.push(r.status())));
  const fooled = await openConnect(computer);
  await expect(fooled.popup.getByText('did not load')).toBeVisible({ timeout: 20_000 });
  expect(answers).toEqual([403]);
  await expect(radios(fooled.popup)).toHaveCount(0);
  await fooled.close();
  await computer.unroute(`${url}**`);

  const told = await openConnect(computer);
  await expect(told.popup.getByText('removed from your identity')).toBeVisible({ timeout: 20_000 });
  await expect(told.popup.getByRole('link', { name: 'Link this computer' })).toBeVisible();
  await shot(told.popup, '13-computer-removed');
  await told.close();
});

test('no page wrote a name, an address or a key of the list to its console', () => {
  const text = said.join('\n');
  for (const secret of ['Garden', 'Attic', 'Cellar', garden.url, attic.url, cellar.url, ...words.map((w) => ` ${w} `)])
    expect(text).not.toContain(secret);
});
