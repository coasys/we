import { type BrowserContext, expect, type Page, test } from '@playwright/test';

import { newPhone, shot } from './pages.ts';
import { captcha, PORTS, SITE, startWorld, type World } from './servers.ts';

/**
 * The captcha on the email step: a frame of a page on another origin (`servers.ts` stands in for the widget page and
 * for the services that check its token).
 */
const CAPTCHA = `http://127.0.0.1:${PORTS.captcha}`;

let world: World;
let phone: BrowserContext;
let page: Page;
let problems: string[];
/** What the site sent with each request for a code. */
let sent: { captcha?: { token: string; nonce: string } }[];

test.beforeEach(async ({ browser }) => {
  captcha.mode = 'token';
  world = await startWorld('dist-e2e');
  phone = await newPhone(browser);
  page = await phone.newPage();
  problems = [];
  sent = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => request.url().endsWith('/email/start') && sent.push(request.postDataJSON()));
});
test.afterEach(async () => {
  await phone.close();
  await world.close();
});

const send = () => page.getByRole('button', { name: 'Send me a code' });
const line = () => page.locator('.captcha [role=status]');

test('a code mail takes a solved check, and each further mail a new one', async () => {
  await page.goto(`${SITE}/create`);
  await expect(line()).toHaveText('Check complete.');
  expect(problems, 'the policy lets this frame in, and nothing is blocked').toEqual([]);
  await page.getByLabel('Email address').fill('you@example.org');
  await send().click();
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  // A code by hand of the person needs no check: the frame is gone.
  await expect(page.locator('iframe')).toHaveCount(0);

  await page.getByRole('button', { name: 'I got no code' }).click();
  await expect(page.getByLabel('Email address')).toHaveValue('you@example.org');
  await expect(line()).toHaveText('Check complete.');
  await send().click();
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  const [one, two] = sent.map((body) => body.captcha!);
  expect(one.token).not.toBe(two.token);
  expect(one.nonce).toMatch(/^[\w-]{22}$/);
  expect(one.nonce).not.toBe(two.nonce);
});

test('without the check nothing is sent, and the person is led to it', async () => {
  captcha.mode = 'interactive';
  await page.goto(`${SITE}/create`);
  await expect(line()).toHaveText('Please confirm that you are human, in the frame above.');
  await shot(page, '01a-create-captcha');
  await page.getByLabel('Email address').fill('you@example.org');
  await send().click();
  await expect(line()).toHaveText('First complete the check above.');
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME');
  expect(sent).toEqual([]);
  await page.frameLocator('iframe').getByRole('button', { name: 'I am human' }).click();
  await expect(line()).toHaveText('Check complete.');
  await expect(page.getByLabel('Email address')).toHaveValue('you@example.org');
  await send().click();
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
});

test('a check that does not load says so; the services still send nothing without one', async () => {
  captcha.mode = 'blocked';
  await page.goto(`${SITE}/create`);
  await expect(page.getByText('The check could not load.')).toBeVisible({ timeout: 15_000 });
  await shot(page, '01b-create-captcha-blocked');
  await page.getByLabel('Email address').fill('you@example.org');
  await send().click();
  await expect(page.getByRole('alert')).toHaveText('The check was not done. Try it again.');
  expect(sent).toHaveLength(1);
  expect(sent[0].captcha).toBeUndefined();
  await expect(page.getByText('The check could not load.')).toBeVisible({ timeout: 15_000 });
  captcha.mode = 'token';
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(line()).toHaveText('Check complete.');
});

test('the page of the check learns no address and no ID, and cannot reach into the site', async () => {
  await page.goto(`${SITE}/create`);
  await expect(line()).toHaveText('Check complete.');
  const frame = page.frames().find((f) => f.url().startsWith(CAPTCHA))!;
  expect(await frame.evaluate(() => origin)).toBe(CAPTCHA);
  const reach = await frame.evaluate(() => {
    try {
      return parent.document.title;
    } catch (failure) {
      return (failure as Error).name;
    }
  });
  expect(reach).toBe('SecurityError');
  // Another page on that origin, or another window, cannot hand in a token: only this frame can.
  await page.evaluate(() =>
    window.postMessage({ source: 'coasys-captcha', v: 1, type: 'error', code: 'load', binding: 'x' }, '*'),
  );
  await expect(line()).toHaveText('Check complete.');
});

test('the check works in every page where a person can create an ID', async () => {
  // `/d` has the step in its place; `/connect` has it when an app sends the person (`words.spec.ts`).
  await page.goto(`${SITE}/d`);
  await page.getByRole('button', { name: 'Create my ID' }).click();
  await expect(line()).toHaveText('Check complete.');
  expect(problems).toEqual([]);
});
