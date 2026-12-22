/**
 * The person's own hosts, from the first visit on: a phone makes an identity and joins two hosts, a computer
 * is linked and offers both by name. The built site, a real identity-store and real hosts; the phone and
 * the computer are browsers of their own.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import decodeQR from 'qr/decode.js';

import {
  buildSite,
  createIdentity,
  DESKTOP,
  newPhone,
  openConnect,
  picture,
  redeem,
  shot,
  typeWords,
} from './pages.ts';
import { startHost, startStore } from './programs.ts';
import { APP_ORIGIN, embedder, listen, PORTS, SITE, siteWithVouch, startCaptcha } from './servers.ts';

const { AD4M_IDENTITY_STORE, AD4M_EXECUTOR } = process.env;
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
    await startCaptcha(),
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

/** The next writes of the record from `context` fail as a lost network does, until the answer is called. */
async function losePuts(context: BrowserContext): Promise<() => Promise<void>> {
  const pattern = '**/v1/private/*';
  await context.route(pattern, (route) =>
    route.request().method() === 'PUT' ? route.abort('connectionfailed') : route.continue(),
  );
  return () => context.unroute(pattern);
}

/** The phone's own page, once it has loaded. */
async function me(): Promise<Page> {
  const page = await phone.newPage();
  await page.goto(`${SITE}/me`);
  await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 20_000 });
  return page;
}

/** The person's ID, as their page shows it. */
async function idOf(): Promise<string> {
  const page = await me();
  const id = (await page.locator('.identity').textContent())!.replaceAll(' ', '');
  await page.close();
  return id;
}

/** The line of a device on that page. */
const device = (page: Page, name: string | RegExp) => page.locator('button.item', { hasText: name });

async function remove(page: Page, name: string | RegExp): Promise<void> {
  await device(page, name).click();
  await page.getByRole('button', { name: 'Remove it' }).click();
  await expect(page.getByText('no longer counts as you')).toBeVisible({ timeout: 20_000 });
}

const radios = (page: Page) => page.getByRole('radio');

async function linkComputer(): Promise<void> {
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/link`);
  await expect(pc.locator('img.qr')).toBeVisible();
  const { size, data } = await picture(pc);
  const mobile = await phone.newPage();
  await mobile.goto(decodeQR({ width: size, height: size, data }));
  await mobile.getByRole('button', { name: 'Yes, it’s in front of me' }).click();
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await mobile.getByLabel('Code on the computer').fill((await pc.locator('.match').textContent())!);
  await mobile.getByRole('button', { name: 'Add this browser' }).click();
  await expect(mobile.getByText('Browser added')).toBeVisible({ timeout: 20_000 });
  await expect(mobile.getByRole('alert')).toHaveCount(0);
  await expect(pc.getByText('This browser is linked')).toBeVisible();
  await pc.close();
  await mobile.close();
}

test('a new identity stands when its list cannot be saved, and the next visit saves it', async () => {
  const back = await losePuts(phone);
  const page = await phone.newPage();
  await page.goto(`${SITE}/create`);
  words = await createIdentity(page, (name) =>
    shot(
      page,
      {
        email: '01-create-email',
        code: '02-create-code',
        words: '03-create-words',
        check: '04-create-check',
        ready: '05-create-ready',
      }[name]!,
    ),
  );
  await expect(page.getByText('not saved yet')).toBeVisible();
  await page.close();
  await back();

  const list = await me();
  await expect(list.getByText('This phone', { exact: true })).toBeVisible();
  await expect(list.getByRole('alert')).toHaveCount(0);
  await expect(list.locator('.strand li')).toHaveCount(2);
  await shot(list, '40-my-id-new');
  await list.close();
});

test('two hosts join the list by being used, one of them after its save failed', async () => {
  const first = await openConnect(phone);
  await expect(first.popup.getByText('You have no host yet')).toBeVisible({ timeout: 20_000 });
  await shot(first.popup, '10-sign-in-no-host');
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

  const list = await me();
  await expect(device(list, 'Garden')).toBeVisible();
  await expect(device(list, 'Attic')).toBeVisible();
  await expect(list.getByText(attic.url)).toBeVisible();
  await list.close();
});

test('no message of an app changes anything, or reaches a host, before the person presses Sign in', async () => {
  // The visit to their page also finishes what earlier ones owe; `/connect` would do that too.
  const scid = await idOf();
  const log = async () => (await fetch(`${store.url}/v1/logs/${scid}`)).text();
  const events = async () => (JSON.parse(await log()) as { events: unknown[] }).events;
  const before = await events();
  const writes: string[] = [];
  const watch = (request: { method(): string; url(): string }) =>
    !['GET', 'OPTIONS'].includes(request.method()) && writes.push(`${request.method()} ${request.url()}`);
  phone.on('request', watch);
  const { app, popup, connect, close } = await openConnect(phone);
  const sockets: string[] = [];
  popup.on('websocket', (socket) => sockets.push(socket.url()));
  await expect(radios(popup)).toHaveCount(2, { timeout: 20_000 });
  const shown = await popup.locator('main').innerHTML();
  await app.evaluate((attic) => {
    const { popup, sendRequest } = window as unknown as { popup: Window; sendRequest(over: object): void };
    sendRequest({
      state: 'again',
      host: attic,
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    });
    for (const type of ['approve', 'login', 'create', 'remove', 'restore', 'revoke', 'connected'])
      popup.postMessage({ type, state: 'state-1', host: attic, approved: true }, '*');
  }, attic.url);
  await popup.waitForTimeout(1000);
  expect(await popup.locator('main').innerHTML()).toBe(shown);
  expect(writes).toEqual([]);
  expect(sockets).toEqual([]);
  expect(await events()).toEqual(before);
  // The person's own click does what the first request asked.
  expect((await connect()).type).toBe('connected');
  phone.off('request', watch);
  await close();
});

test('a linked computer sees both hosts by name, signs in to one, and offers that one first', async () => {
  await linkComputer();
  const first = await openConnect(computer);
  await expect(radios(first.popup)).toHaveCount(2, { timeout: 20_000 });
  await expect(first.popup.getByText('Garden')).toBeVisible();
  await expect(first.popup.getByLabel('Host address')).toHaveCount(0);
  await shot(first.popup, '12-sign-in-pick-host');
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
  await shot(again.popup, '13-sign-in-other-address');
  await again.close();
});

test('a link with a real app’s origin and a thief’s host adds nothing: the person signs in at their own', async () => {
  const thief = cellar.url;
  const scid = await idOf();
  const ops = async () =>
    ((await (await fetch(`${store.url}/v1/logs/${scid}`)).json()) as { events: unknown[] }).events.length;
  const before = await ops();
  const page = await phone.newPage();
  const asked: string[] = [];
  page.on('request', (request) => request.url().startsWith(thief) && asked.push(request.url()));
  page.on('websocket', (socket) => socket.url().includes(new URL(thief).host) && asked.push(socket.url()));
  const link = new URLSearchParams({
    appId: 'app1',
    name: 'Coasys, your new home',
    description: `Sign in at ${thief}`,
    host: thief,
    origin: APP_ORIGIN,
    return: `${APP_ORIGIN}/x?y=1`,
    capabilities: JSON.stringify([{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }]),
    state: 'thief',
    codeChallenge: createHash('sha256').update('thief').digest('base64url'),
  });
  await page.goto(`${SITE}/connect?${link}`);
  await expect(page.getByRole('heading', { name: 'Sign in to Coasys?' })).toBeVisible({ timeout: 20_000 });
  await expect(radios(page)).toHaveCount(2);
  const text = await page.locator('body').textContent();
  for (const word of [thief, new URL(thief).host, 'new home']) expect(text).not.toContain(word);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Back at the page that the site lists for the app, signed in at a host of the person's own.
  await page.waitForURL(`${APP_ORIGIN}/#**`, { timeout: 30_000 });
  const answer = JSON.parse(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('coasys-connect')!) as {
    type: string;
    executor: string;
  };
  expect(answer.type).toBe('connected');
  expect([garden.url, attic.url]).toContain(answer.executor);
  expect(asked).toEqual([]);
  expect(await ops()).toBe(before);
  await page.close();
});

test('an app’s message with a host that is not the person’s own takes a step with its address, never one click', async () => {
  const thief = cellar.url;
  const scid = await idOf();
  const log = async () => (await fetch(`${store.url}/v1/logs/${scid}`)).json() as Promise<{ events: unknown[] }>;
  const before = (await log()).events.length;
  const { popup, close } = await openConnect(phone, thief);
  const sockets: string[] = [];
  popup.on('websocket', (socket) => sockets.push(socket.url()));
  await expect(popup.getByText('The app suggests this host. It is not in your list.')).toBeVisible({ timeout: 20_000 });
  await shot(popup, '17-app-suggests-a-host');
  await expect(popup.locator(`input[value="${thief}"]`)).not.toBeChecked();
  await popup.locator(`input[value="${thief}"]`).check();
  await popup.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(popup.getByRole('heading', { name: 'Add a new host?' })).toBeVisible();
  await expect(popup.locator('.address')).toHaveText(thief);
  await shot(popup, '18-new-host');
  // Whoever clicks on and on at one place does not get through.
  for (let i = 0; i < 3; i++) await popup.getByRole('button', { name: 'Add this host' }).click();
  await popup.waitForTimeout(500);
  await expect(popup.getByRole('heading', { name: 'Add a new host?' })).toBeVisible();
  expect(sockets).toEqual([]);
  expect((await log()).events).toHaveLength(before);
  await popup.getByRole('button', { name: 'Stop' }).click();
  await expect(popup.getByRole('heading', { name: 'Sign in to Coasys?' })).toBeVisible();
  await close();
});

test('a store that is slow, or never answers, leaves nobody in front of a dead screen', async () => {
  const slow = await openConnect(computer);
  await expect(radios(slow.popup)).toHaveCount(2, { timeout: 20_000 });
  await slow.type(attic.url);
  await slow.popup.route('**/v1/logs/**', async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue().catch(() => undefined);
  });
  await slow.popup.getByRole('button', { name: 'Sign in', exact: true }).click();
  // The buttons are gone while it works, so nobody presses one twice.
  await expect(slow.popup.getByText(`Signing in at ${attic.url}`)).toBeVisible();
  await expect(slow.popup.getByRole('button')).toHaveCount(0);
  await expect.poll(async () => (await slow.messages()).at(-1)?.type, { timeout: 20_000 }).toBe('connected');
  await slow.close();

  const dead = await openConnect(computer);
  await expect(radios(dead.popup)).toHaveCount(2, { timeout: 20_000 });
  await dead.popup.route('**/v1/logs/**', () => undefined);
  await dead.popup.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dead.popup.getByRole('alert')).toHaveText('The identity store did not answer in time.', {
    timeout: 20_000,
  });
  await dead.popup.getByRole('button', { name: 'Back to the app' }).click();
  await expect.poll(async () => (await dead.messages()).at(-1)?.type).toBe('denied');
  await dead.close();
});

test('a removed host is gone from the computer’s list', async () => {
  const list = await me();
  await shot(list, '42-my-id');
  await device(list, 'Attic').click();
  await shot(list, '43-remove-device');
  await list.getByRole('button', { name: 'Keep it' }).click();
  await remove(list, 'Attic');
  await expect(list.getByText('You removed a device')).toBeVisible();
  await list.close();

  const only = await openConnect(computer);
  await expect(radios(only.popup)).toHaveCount(1, { timeout: 20_000 });
  await expect(only.popup.getByText('You sign in at this host:')).toBeVisible();
  await expect(only.popup.getByText('Attic')).toHaveCount(0);
  await shot(only.popup, '11-sign-in-one-host');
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

  const list = await me();
  const window = await openConnect(computer);
  await expect(radios(window.popup)).toHaveCount(2, { timeout: 20_000 });
  for (const page of [list, window.popup]) {
    await expect(page.getByText('onerror="window.pwned=1"').first()).toBeVisible();
    expect(await page.locator('main').textContent()).not.toContain('\u202e');
    await expect(page.locator('main img')).toHaveCount(0);
    expect(await page.evaluate(() => (globalThis as { pwned?: number }).pwned)).toBeUndefined();
  }
  await shot(window.popup, '14-sign-in-hostile-name');

  // An address that would travel in the clear is refused where the person can type one.
  await device(list, '<img').click();
  await list.getByRole('button', { name: 'Change its address' }).click();
  await list.getByLabel('Address').fill('http://host.example');
  await list.getByLabel('Name').fill('Cellar');
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(list.getByRole('alert')).toContainText('not a host address');
  await shot(list, '44-change-address');
  await list.getByLabel('Address').fill(cellar.url);
  await list.getByLabel('Name').fill('Cellar');
  await list.getByRole('button', { name: 'Save' }).click();
  await expect(device(list, 'Cellar')).toBeVisible({ timeout: 20_000 });
  await list.close();
  await window.close();
});

test('two tabs of the phone write at the same time and lose nothing', async () => {
  const [a, b] = await Promise.all([me(), me()]);
  const rename = async (page: Page, from: string, to: string) => {
    await device(page, from).click();
    await page.getByRole('button', { name: 'Change its address' }).click();
    await page.getByLabel('Name').fill(to);
    await page.getByRole('button', { name: 'Save' }).click();
  };
  await Promise.all([rename(a, 'Garden', 'Garden 2'), rename(b, 'Cellar', 'Cellar 2')]);
  for (const page of [a, b])
    await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 20_000 });
  await Promise.all([a.close(), b.close()]);
  const list = await me();
  await expect(device(list, 'Garden 2')).toBeVisible();
  await expect(device(list, 'Cellar 2')).toBeVisible();
  await list.close();
});

test('a new phone gets the list back with the words', async ({ browser }) => {
  const context = await newPhone(browser);
  const page = await context.newPage();
  await page.goto(`${SITE}/restore`);
  await typeWords(page, words);
  await page.getByRole('button', { name: 'I still have it: keep both' }).click();
  await expect(page.getByText('Welcome back')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto(`${SITE}/me`);
  await expect(device(page, 'Garden 2')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('This phone', { exact: true })).toHaveCount(1);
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

  const list = await me();
  await remove(list, /(Chrome|Firefox) on (Linux|macOS|Windows)/);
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
  await expect(told.popup.getByText('removed from your ID')).toBeVisible({ timeout: 20_000 });
  await expect(told.popup.getByRole('button', { name: 'Use my ID here' })).toBeVisible();
  await told.close();
});

test('no page wrote a name, an address or a key of the list to its console', () => {
  const text = said.join('\n');
  for (const secret of ['Garden', 'Attic', 'Cellar', garden.url, attic.url, cellar.url, ...words.map((w) => ` ${w} `)])
    expect(text).not.toContain(secret);
});
