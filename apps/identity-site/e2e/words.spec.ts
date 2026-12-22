/**
 * What a person does with their 12 words, from the first visit on: an app sends a phone that has no ID, the
 * person creates one and is signed in at the app; the phone is lost, and a new one locks it out; the key is
 * changed again on purpose, with the page closed in the middle; the key log is saved and checked. The built
 * site, a real identity-store and a real host; each phone and the computer are browsers of their own.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { APP_ORIGIN, embedder, listen, PORTS, SITE, siteWithVouch, startCaptcha, USED_EMAIL } from './servers.ts';

const { AD4M_IDENTITY_STORE, AD4M_EXECUTOR } = process.env;

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(
  !AD4M_IDENTITY_STORE || !AD4M_EXECUTOR,
  'set AD4M_IDENTITY_STORE and AD4M_EXECUTOR to the binaries of an ad4m build',
);

let dir = '';
let store: Awaited<ReturnType<typeof startStore>>;
let host: Awaited<ReturnType<typeof startHost>>;
let servers: http.Server[] = [];
/** The phone that gets lost, the one that takes over, and the computer. */
let lost: BrowserContext;
let phone: BrowserContext;
let computer: BrowserContext;
let words: string[] = [];
let scid = '';
/** The key log as the lost phone knew it. */
let before = '';
const said: string[] = [];

const logText = async () => (await fetch(`${store.url}/v1/logs/${scid}`)).text();
const ops = async () => (JSON.parse(await logText()) as { events: { op: string }[] }).events.map((event) => event.op);

test.beforeAll(async ({ browser }) => {
  test.setTimeout(300_000);
  dir = mkdtempSync(path.join(tmpdir(), 'identity-site-words-'));
  store = await startStore(AD4M_IDENTITY_STORE!, 4402, SITE);
  host = await startHost(AD4M_EXECUTOR!, 4403, store, 'Garden');
  const dist = path.join(dir, 'dist');
  buildSite(dist, store);
  servers = [
    await startCaptcha(),
    await listen(PORTS.site, siteWithVouch(dist)),
    await listen(PORTS.app, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
  ];
  lost = await newPhone(browser);
  phone = await newPhone(browser);
  computer = await browser.newContext({ viewport: DESKTOP });
  for (const context of [lost, phone, computer]) context.on('console', (message) => said.push(message.text()));
});

test.afterAll(async () => {
  for (const context of [lost, phone, computer]) await context?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await host?.stop();
  await store?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function me(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${SITE}/me`);
  await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 30_000 });
  return page;
}

/** Ticks what stays, on the screen that asks, and goes on. */
async function keepOnly(page: Page, ...names: (string | RegExp)[]): Promise<void> {
  await expect(page.getByRole('heading', { name: 'What do you still have?' })).toBeVisible({ timeout: 20_000 });
  for (const name of names) await page.getByRole('checkbox', { name }).check();
}

test('an address that has an ID already is said so before any word is shown', async () => {
  const page = await lost.newPage();
  await page.goto(`${SITE}/create`);
  await page.getByLabel('Email address').fill(USED_EMAIL);
  await expect(page.getByText('Check complete.')).toBeVisible();
  await page.getByRole('button', { name: 'Send me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'This address belongs to another ID' })).toBeVisible();
  await expect(page.locator('.words')).toHaveCount(0);
  await shot(page, '06-create-used-address');
  await page.close();
});

test('an app sends a phone with no ID: the person creates one there and is signed in at the app', async () => {
  const { popup, connect, type, verifier, close } = await openConnect(lost);
  await expect(popup.getByRole('heading', { name: 'Sign in with your Coasys ID' })).toBeVisible();
  await shot(popup, '07-from-an-app');
  await popup.getByRole('button', { name: 'Create my ID' }).click();
  words = await createIdentity(popup);
  // The app is named above every step.
  await expect(popup.locator('.from')).toContainText(APP_ORIGIN);
  await shot(popup, '08-from-an-app-ready');
  await popup.getByRole('button', { name: 'Go on to Coasys' }).click();
  await expect(popup.getByRole('heading', { name: 'Sign in to Coasys?' })).toBeVisible({ timeout: 20_000 });
  await type(host.url);
  const answer = await connect();
  expect(answer.type, answer.reason).toBe('connected');
  scid = answer.did.split(':').at(-1)!;
  const { info } = await redeem(answer, verifier);
  expect(info.scid).toBe(answer.did);
  await shot(popup, '15-signed-in');
  await close();
});

test('a computer is linked to the phone that will be lost', async () => {
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/link`);
  await expect(pc.locator('img.qr')).toBeVisible();
  const { size, data } = await picture(pc);
  const mobile = await lost.newPage();
  await mobile.goto(decodeQR({ width: size, height: size, data }));
  await mobile.getByRole('button', { name: 'Yes, it’s in front of me' }).click();
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await mobile.getByLabel('Code on the computer').fill((await pc.locator('.match').textContent())!);
  await mobile.getByRole('button', { name: 'Add this browser' }).click();
  await expect(pc.getByText('This browser is linked')).toBeVisible({ timeout: 20_000 });
  await expect(mobile.getByText('Browser added')).toBeVisible({ timeout: 20_000 });
  await expect(mobile.getByRole('alert')).toHaveCount(0);
  await pc.close();
  await mobile.close();
  before = await logText();
});

test('a new phone locks the lost one out with the 12 words, and keeps the host and the computer', async () => {
  const page = await phone.newPage();
  await page.goto(`${SITE}/restore`);
  await shot(page, '50-restore-words');
  await typeWords(page, words);
  await expect(page.getByRole('heading', { name: 'Where is your old phone?' })).toBeVisible({ timeout: 20_000 });
  await shot(page, '51-restore-old-phone');
  await page.getByRole('button', { name: 'It’s lost or stolen: lock it out' }).click();
  await keepOnly(page, /Garden/, /(Chrome|Firefox) on/);
  await shot(page, '52-restore-what-stays');
  await page.getByRole('button', { name: 'Lock out the rest' }).click();
  await expect(page.getByRole('heading', { name: 'The old phone is locked out' })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByText(host.url)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await shot(page, '53-restore-locked-out');
  // The change and the end of the old phone, then the new phone's own entry.
  expect((await ops()).slice(-3)).toEqual(['rotate', 'revoke', 'add']);
  await page.getByRole('link', { name: 'See my ID' }).click();
  await expect(page.getByText('You changed your key')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('button.item', { hasText: 'Garden' })).toBeVisible();
  await shot(page, '42b-my-id-after-lock-out');
  await page.close();

  // What stayed works: the new phone and the computer sign in at the same host.
  for (const context of [phone, computer]) {
    const window = await openConnect(context);
    await expect(window.popup.getByRole('radio', { name: 'Garden' })).toBeChecked({ timeout: 30_000 });
    const answer = await window.connect();
    expect(answer.type, answer.reason).toBe('connected');
    await window.close();
  }
});

test('the lost phone can no longer sign in, link or write, also when it is shown the old key log', async () => {
  const own = await lost.newPage();
  await own.goto(`${SITE}/me`);
  await expect(own.getByRole('heading', { name: 'This browser no longer holds your ID' })).toBeVisible({
    timeout: 20_000,
  });
  await shot(own, '48-locked-out-phone');
  await own.close();
  const told = await openConnect(lost);
  await told.type(host.url);
  const refused = await told.connect();
  expect(refused.type).toBe('denied');
  expect(refused.reason).toBe('old-key');
  expect(refused.said).toContain('old key');
  await told.close();

  // Its thief serves it yesterday's log, so the page signs whatever it is asked to.
  const now = await logText();
  const answers: { call: string; status: number }[] = [];
  lost.on('response', (r) => {
    const call = `${r.request().method()} ${new URL(r.url()).pathname}`;
    if (r.url().startsWith(store.url) && !call.startsWith('OPTIONS')) answers.push({ call, status: r.status() });
  });
  await lost.route(`${store.url}/v1/logs/**`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          contentType: 'application/json',
          body: before,
          headers: { 'access-control-allow-origin': SITE },
        })
      : route.continue(),
  );
  // Sign in: the host reads the log itself.
  const fooled = await openConnect(lost);
  await fooled.type(host.url);
  expect((await fooled.connect()).type).toBe('denied');
  await fooled.close();

  // Link a computer: the store takes no offer of an old master key.
  const other = await computer.browser()!.newContext({ viewport: DESKTOP });
  const pc = await other.newPage();
  await pc.goto(`${SITE}/link`);
  await expect(pc.locator('img.qr')).toBeVisible();
  const { size, data } = await picture(pc);
  const mobile = await lost.newPage();
  await mobile.goto(decodeQR({ width: size, height: size, data }));
  await mobile.getByRole('button', { name: 'Yes, it’s in front of me' }).click();
  await expect(mobile.getByRole('heading', { name: 'Not linked' })).toBeVisible({ timeout: 30_000 });
  await mobile.close();
  await other.close();

  // Remove the host, and rename it: neither the log nor the list takes a write.
  const page = await lost.newPage();
  await page.goto(`${SITE}/me`);
  await page
    .locator('button.item', { hasText: /Garden|A device/ })
    .first()
    .click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Remove it' }).click();
  await expect(page.getByRole('heading', { name: 'Could not remove it' })).toBeVisible({ timeout: 20_000 });
  await page.close();
  await lost.unroute(`${store.url}/v1/logs/**`);

  const taken = answers.filter(({ call, status }) => !call.includes('/v1/logs/') && status < 400);
  expect(taken, 'the store answered nothing that the lost phone signed').toEqual([]);
  expect(answers.some(({ call, status }) => call.startsWith('POST /v1/offers') && status >= 400)).toBe(true);
  expect(answers.some(({ call, status }) => /^POST \/v1\/logs/.test(call) && status >= 400)).toBe(true);
  expect(answers.some(({ call, status }) => call.includes('/v1/private/') && status >= 400)).toBe(true);
  expect(JSON.parse(await logText())).toMatchObject({ events: (JSON.parse(now) as { events: unknown[] }).events });
});

test('a key change goes on after the page was closed in the middle, without the words', async () => {
  const start = await me(phone);
  await start.locator('button.item', { hasText: 'Your 12 words' }).click();
  await shot(start, '45-your-12-words');
  await start.getByRole('link', { name: 'Change my key with my 12 words' }).click();
  await expect(start.getByRole('heading', { name: 'Change your key with your 12 words' })).toBeVisible();
  const rotated = (await ops()).filter((op) => op === 'rotate').length;

  // The network ends just before the change arrives.
  const append = `${store.url}/v1/logs/*/events`;
  await phone.route(append, (route) => route.abort('connectionfailed'));
  await typeWords(start, words, 'Continue');
  // The person keeps the host, and lets the computer go.
  await keepOnly(start, /Garden/);
  await start.getByRole('button', { name: 'Lock out the rest' }).click();
  await expect(start.getByRole('heading', { name: 'Your key is not changed yet' })).toBeVisible({ timeout: 40_000 });
  await shot(start, '54-change-not-finished');
  await start.close();
  expect((await ops()).filter((op) => op === 'rotate')).toHaveLength(rotated);

  const still = await phone.newPage();
  await still.goto(`${SITE}/`);
  await expect(still.getByRole('heading', { name: 'Your key change is not finished' })).toBeVisible({
    timeout: 40_000,
  });
  await phone.unroute(append);
  await still.getByRole('button', { name: 'Try again' }).click();
  await expect(still.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 40_000 });
  expect((await ops()).filter((op) => op === 'rotate')).toHaveLength(rotated + 1);
  await expect(still.getByText('You changed your key')).toHaveCount(2);
  await expect(still.locator('button.item', { hasText: 'Garden' })).toBeVisible();
  await expect(still.locator('button.item', { hasText: /(Chrome|Firefox) on/ })).toHaveCount(0);
  await still.close();

  const again = await openConnect(phone);
  await expect(again.popup.getByRole('radio', { name: 'Garden' })).toBeChecked({ timeout: 30_000 });
  expect((await again.connect()).type).toBe('connected');
  await again.close();
  const out = await openConnect(computer);
  await expect(out.popup.getByText('removed from your ID')).toBeVisible({ timeout: 20_000 });
  await out.close();
});

test('a saved key log verifies, and a changed one does not', async () => {
  const page = await me(phone);
  await page.locator('button.item', { hasText: 'Save my key log' }).click();
  await expect(page.getByText('It cannot bring your ID back yet')).toBeVisible();
  await shot(page, '46-save-key-log');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Save the file' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`coasys-key-log-${scid}.json`);
  const file = path.join(dir, 'saved.json');
  await download.saveAs(file);
  await page.getByLabel('Your saved file').setInputFiles(file);
  await expect(page.getByText('This file is good.')).toBeVisible();
  await expect(page.getByText(`It has ${(await ops()).length} lines`)).toBeVisible();
  await shot(page, '46a-key-log-good');

  const text = readFileSync(file, 'utf8');
  for (const word of ['Garden', host.url]) expect(text).not.toContain(word);
  const changed = path.join(dir, 'changed.json');
  writeFileSync(changed, text.replace('"op":"revoke"', '"op":"unlink"'));
  expect(readFileSync(changed, 'utf8')).not.toBe(text);
  await page.getByLabel('Your saved file').setInputFiles(changed);
  await expect(page.getByRole('alert')).toContainText('changed or damaged');
  await shot(page, '46b-key-log-changed');
  await page.close();
});

test('no page wrote its words, a name or an address to its console', () => {
  const text = said.join('\n');
  for (const secret of ['Garden', host.url]) expect(text).not.toContain(secret);
  // Neighbours of the paper: the browser's own messages have words such as "load" and "resource", which can be of the 12.
  for (const [i, word] of words.slice(1).entries())
    expect(text).not.toMatch(new RegExp(`\\b${words[i]}\\W+(?:\\d+\\W+)?${word}\\b`));
});
