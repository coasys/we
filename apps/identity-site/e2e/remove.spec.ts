/**
 * "Remove this ID from this phone": the way out for a person whose browser holds an ID they do not want there. The
 * built site and a real identity-store; the tabs are tabs of one browser.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { buildSite, createIdentity, newPhone, openConnect, shot, typeWords } from './pages.ts';
import { startStore } from './programs.ts';
import { embedder, listen, PORTS, SITE, siteWithVouch, startCaptcha } from './servers.ts';

const { AD4M_IDENTITY_STORE } = process.env;
test.describe.configure({ mode: 'serial', timeout: 120_000 });
test.skip(!AD4M_IDENTITY_STORE, 'set AD4M_IDENTITY_STORE to the binary of an ad4m build');

let dir = '';
let store: Awaited<ReturnType<typeof startStore>>;
let servers: http.Server[] = [];
let phone: BrowserContext;
let words: string[] = [];
let scid = '';

test.beforeAll(async ({ browser }) => {
  dir = mkdtempSync(path.join(tmpdir(), 'identity-site-remove-'));
  store = await startStore(AD4M_IDENTITY_STORE!, 4402, SITE);
  const dist = path.join(dir, 'dist');
  buildSite(dist, store);
  servers = [
    await startCaptcha(),
    await listen(PORTS.site, siteWithVouch(dist)),
    await listen(PORTS.app, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
  ];
  phone = await newPhone(browser);
});
test.afterAll(async () => {
  await phone?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await store?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Everything the site keeps in this browser. */
const leftovers = (page: Page) =>
  page.evaluate(async () => {
    const found: string[] = [...Object.keys(localStorage), ...Object.keys(sessionStorage)];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const slot of db.objectStoreNames) {
        const keys = await new Promise<IDBValidKey[]>((resolve) => {
          const request = db.transaction(slot).objectStore(slot).getAllKeys();
          request.onsuccess = () => resolve(request.result);
        });
        found.push(...keys.map((key) => `${name}/${slot}/${String(key)}`));
      }
      db.close();
    }
    return found;
  });
const ops = async () =>
  ((await (await fetch(`${store.url}/v1/logs/${scid}`)).json()) as { events: { op: string }[] }).events.map(
    (e) => e.op,
  );

async function me(): Promise<Page> {
  const page = await phone.newPage();
  await page.goto(`${SITE}/me`);
  await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 20_000 });
  return page;
}
/** From the first screen of the removal to its end. */
async function remove(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Remove this ID from this phone?' })).toBeVisible();
  await page.getByRole('button', { name: 'Go on' }).click();
  await page.getByRole('checkbox', { name: 'I have them' }).check();
  await page.getByRole('button', { name: 'Remove this ID' }).click();
  await expect(page.getByRole('heading', { name: 'Removed from this phone' })).toBeVisible({ timeout: 30_000 });
}

test('a person who wants a new ID where there is one gets to it, or to its removal', async () => {
  const page = await phone.newPage();
  await page.goto(`${SITE}/create`);
  words = await createIdentity(page);
  await page.goto(`${SITE}/create`);
  await expect(page.getByRole('heading', { name: 'You already have an ID here' })).toBeVisible();
  await shot(page, '09-create-already-here');
  await page.getByRole('link', { name: 'Open it' }).click();
  await page.waitForURL(`${SITE}/me/`);
  scid = (await page.locator('.identity').textContent({ timeout: 20_000 }))!.replaceAll(' ', '');
  await page.goto(`${SITE}/create`);
  await page.getByRole('link', { name: 'Use a different ID' }).click();
  await expect(page.getByRole('heading', { name: 'Remove this ID from this phone?' })).toBeVisible();
  // The address does not stay on the removal: a reload shows the page.
  expect(page.url()).toBe(`${SITE}/me/`);
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 20_000 });
  await page.close();
});

test('removing it offline erases this browser’s copy, and every open tab reacts', async () => {
  const [page, other] = [await me(), await me()];
  const scan = await phone.newPage();
  await scan.goto(`${SITE}/d`);
  await expect(scan.getByRole('button', { name: 'Scan the code' })).toBeVisible();
  const app = await openConnect(phone);
  await expect(app.popup.getByText('You have no host yet')).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => localStorage.setItem('coasys-used-hosts', '{"https://garden.example":1}'));
  expect((await leftovers(page)).sort()).toEqual([
    'coasys-master-key/master/current',
    'coasys-private-record/slot/current',
    'coasys-used-hosts',
  ]);
  const before = await ops();

  await page.locator('button.item', { hasText: 'This phone' }).click();
  await shot(page, '49-this-phone');
  await page.getByRole('button', { name: 'Remove this ID from this phone' }).click();
  await shot(page, '49a-remove-this-id');
  await page.getByRole('button', { name: 'Go on' }).click();
  await page.getByRole('button', { name: 'Remove this ID' }).click();
  await expect(page.getByRole('alert')).toContainText('Tick the first line');
  expect(await leftovers(page)).toHaveLength(3);
  await shot(page, '49b-remove-have-words');
  await phone.route(`${store.url}/**`, (route) => route.abort('connectionfailed'));
  await page.getByRole('checkbox', { name: 'I have them' }).check();
  await page.getByRole('button', { name: 'Remove this ID' }).click();
  await expect(page.getByRole('heading', { name: 'Removed from this phone' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('This phone stays in your list')).toBeVisible();
  await shot(page, '49c-removed');

  await other.waitForURL(`${SITE}/`);
  await expect(other.getByRole('heading', { level: 1 })).toContainText('You own your identity');
  await expect(scan.getByRole('heading', { name: 'First you need an ID' })).toBeVisible();
  await expect(app.popup.getByRole('heading', { name: 'This ID was removed' })).toBeVisible();
  // Nothing came back from any of the tabs.
  await page.waitForTimeout(500);
  expect(await leftovers(page)).toEqual([]);
  await phone.unroute(`${store.url}/**`);
  expect(await ops()).toEqual(before);
  await app.close();
  for (const tab of [page, other, scan]) await tab.close();
});

test('the same browser takes the ID back with its words, and lets go of its entry when it can', async () => {
  // A tab that is making another ID meanwhile is left alone.
  const maker = await phone.newPage();
  await maker.goto(`${SITE}/create`);
  await expect(maker.getByRole('heading', { name: 'What’s your email?' })).toBeVisible();

  const page = await phone.newPage();
  await page.goto(`${SITE}/restore`);
  await typeWords(page, words);
  await page.getByRole('button', { name: 'I still have it: keep both' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.goto(`${SITE}/me#remove`);
  await remove(page);
  await expect(page.getByText('stays in your list')).toHaveCount(0);
  expect((await ops()).at(-1)).toBe('revoke');
  expect(await leftovers(page)).toEqual([]);
  await expect(maker.getByRole('heading', { name: 'What’s your email?' })).toBeVisible();

  // And then an ID of its own.
  const other = await createIdentity(maker);
  expect(other).not.toEqual(words);
  await page.goto(`${SITE}/me`);
  await expect(page.locator('.identity')).toBeVisible({ timeout: 20_000 });
  expect((await page.locator('.identity').textContent())!.replaceAll(' ', '')).not.toBe(scid);
  await maker.close();
  await page.close();
});
