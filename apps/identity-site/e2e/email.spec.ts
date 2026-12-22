import type http from 'node:http';

import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { newPhone, shot } from './pages.ts';
import { captcha, listen, PORTS, SITE, startWorld, USED_EMAIL, type World } from './servers.ts';

/**
 * `/email`: the email check for the Coasys app, which opens it in the browser and waits on a port of the same
 * computer for the token.
 */
const DID = 'did:scid:coasys:1:QmRr6vq8rZSbrmxT9tpkFVuB3j4zt4vZTuJWMRbRNCPi2c';
const STATE = 'c3RhdGUtb2YtdGhlLWFwcA';
const APP = `http://127.0.0.1:${PORTS.native}/email`;

let world: World;
let app: http.Server;
let phone: BrowserContext;
let page: Page;
let problems: string[];
/** What the app on this computer was asked for. */
let answers: string[];
/** Every request that the page made to somewhere else than its own files. */
let asked: string[];

test.beforeEach(async ({ browser }) => {
  captcha.mode = 'token';
  world = await startWorld('dist-e2e');
  answers = [];
  app = await listen(PORTS.native, (request, response) => {
    if (!request.url!.startsWith('/favicon')) answers.push(request.url!);
    response.writeHead(200, { 'content-type': 'text/html' }).end('<h1>You can close this window</h1>');
  });
  phone = await newPhone(browser);
  page = await phone.newPage();
  problems = [];
  asked = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => {
    const { origin, pathname } = new URL(request.url());
    if (origin !== SITE || pathname.startsWith('/api/')) asked.push(request.url());
  });
});
test.afterEach(async () => {
  await phone.close();
  app.closeAllConnections();
  await new Promise((done) => app.close(done));
  await world.close();
});

const link = (over: Record<string, string> = {}) =>
  `${SITE}/email?${new URLSearchParams({ did: DID, state: STATE, return: APP, ...over }).toString()}`;
const press = (name: string) => page.getByRole('button', { name, exact: true }).click();
async function sendCode(address: string) {
  await expect(page.locator('.captcha [role=status]')).toHaveText('Check complete.');
  await page.getByLabel('Email address').fill(address);
  await press('Send me a code');
  await page.getByLabel('Code').fill('123456');
}

test('the app gets the token of the check, and nobody else does', async () => {
  await page.goto(link());
  await expect(page.getByRole('heading', { name: 'Are you setting up your ID in the Coasys app?' })).toBeVisible();
  await expect(page.getByText('Only go on if you are setting up your ID in the Coasys app now.')).toBeVisible();
  // Nothing of the link stays in the address, and nothing starts by itself.
  expect(new URL(page.url()).search).toBe('');
  await expect(page.locator('iframe')).toHaveCount(0);
  expect(asked).toEqual([]);
  await shot(page, '60-email-start');

  await press('Go on');
  await expect(page.locator('.captcha [role=status]')).toHaveText('Check complete.');
  await shot(page, '61-email-address');
  await page.getByLabel('Email address').fill('you@example.org');
  await press('Send me a code');
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  await shot(page, '62-email-code');
  // The page keeps nothing in this browser.
  expect(await page.evaluate(async () => [(await indexedDB.databases()).length, localStorage.length])).toEqual([0, 0]);
  await page.getByLabel('Code').fill('123456');
  await press('Continue');

  await expect(page.getByRole('heading', { name: 'You can close this window' })).toBeVisible();
  expect(answers).toEqual([`/email?state=${STATE}&token=e2e`]);
  expect(asked.filter((url) => url.includes('token=')).map((url) => new URL(url).origin)).toEqual([
    new URL(APP).origin,
  ]);
  expect(problems).toEqual([]);
});

test('a used address leads to another one, and Stop tells the app', async () => {
  await page.goto(link());
  await press('Go on');
  await sendCode(USED_EMAIL);
  await press('Continue');
  await expect(page.getByRole('heading', { name: 'This address belongs to another ID' })).toBeVisible();
  await expect(page.getByRole('link')).toHaveCount(0);
  await shot(page, '63-email-used');
  await press('Use another address');
  await expect(page.getByLabel('Email address')).toHaveValue('');
  expect(answers).toEqual([]);
  await press('Stop');
  await expect(page.getByRole('heading', { name: 'You can close this window' })).toBeVisible();
  expect(answers).toEqual([`/email?state=${STATE}&error=cancelled`]);
});

test('Stop on the first screen answers too', async () => {
  await page.goto(link());
  await press('Stop');
  await expect(page.getByRole('heading', { name: 'You can close this window' })).toBeVisible();
  expect(answers).toEqual([`/email?state=${STATE}&error=cancelled`]);
});

test('a link that would bring the token anywhere else does nothing', async () => {
  for (const address of [
    'https://evil.example/email',
    `http://localhost:${PORTS.native}/email`,
    `http://127.0.0.1:${PORTS.native}@evil.example/email`,
    `http://127.0.0.1:${PORTS.native}//evil.example/x`,
    'coasys://email',
  ]) {
    await page.goto(link({ return: address }));
    await expect(page.getByRole('heading', { name: 'This link does not work' }), address).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
  }
  await shot(page, '64-email-wrong-link');
  await page.goto(`${SITE}/email`);
  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  expect(asked).toEqual([]);
  expect(answers).toEqual([]);
});

test('a phone brings the token to the app’s address in the fragment, after a tap, and the page there drops it', async () => {
  const done = `${SITE}/email/done`;
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto(link({ return: done }));
  await press('Go on');
  await sendCode('you@example.org');
  await press('Continue');
  await expect(page.getByRole('heading', { name: 'Your email is checked' })).toBeVisible();
  const open = page.getByRole('link', { name: 'Open the Coasys app' });
  await expect(open).toHaveAttribute('href', `${done}#state=${STATE}&token=e2e`);
  await shot(page, '65-email-done');

  // No app takes the address here.
  await open.click();
  await expect(page.getByRole('heading', { name: 'Open the Coasys app' })).toBeVisible();
  expect(page.url()).toBe(`${done}/`);
  expect(await page.content()).not.toMatch(/e2e|c3RhdGU/);
  expect(
    await page.evaluate(async () => [(await indexedDB.databases()).length, localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0, 0]);
  expect(requests.some((url) => new URL(url).search.includes('token'))).toBe(false);
  await shot(page, '66-email-app-not-open');
  expect(answers).toEqual([]);
  expect(problems).toEqual([]);
});
