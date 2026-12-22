import { expect, test } from '@playwright/test';

import { newPhone, shot } from './pages.ts';
import { SITE, startWorld, type World } from './servers.ts';

let world: World;
test.beforeEach(async () => {
  world = await startWorld('dist-e2e');
});
test.afterEach(async () => {
  await world.close();
});

test.describe('on a computer', () => {
  test('/create says to open Coasys on the phone, with a QR code of the page address', async ({ page }) => {
    await page.goto(`${SITE}/create`);
    await expect(page.getByRole('heading', { name: 'Do this on your phone' })).toBeVisible();
    await expect(page.locator('.address')).toHaveText(`${SITE}/create`);
    const qr = page.locator('img.qr');
    await expect(qr).toBeVisible();
    // The image is drawn: a data: SVG the policy allows, and it has loaded.
    expect(await qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(page.getByRole('link', { name: 'Link this computer' })).toHaveAttribute('href', '/link');
    await expect(page.getByText('What’s your email?')).toHaveCount(0);
    await shot(page, '20-computer-open-on-phone');
  });

  test('/restore says the same', async ({ page }) => {
    await page.goto(`${SITE}/restore`);
    await expect(page.getByRole('heading', { name: 'Do this on your phone' })).toBeVisible();
  });

  test('the development switch shows create, and keeps it for the next page', async ({ page }) => {
    await page.goto(`${SITE}/create?coasys-any-device=1`);
    await expect(page.getByText('What’s your email?')).toBeVisible();
    await page.goto(`${SITE}/restore`);
    await expect(page.getByRole('heading', { name: 'Do this on your phone' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Bring my ID back' })).toBeVisible();
    await page.goto(`${SITE}/restore?coasys-any-device=0`);
    await expect(page.getByRole('heading', { name: 'Do this on your phone' })).toBeVisible();
  });
});

test('on a phone /create starts with the email, without the switch', async ({ browser }) => {
  const phone = await newPhone(browser);
  const page = await phone.newPage();
  await page.goto(`${SITE}/create`);
  await expect(page.getByRole('heading', { name: 'What’s your email?' })).toBeVisible();
  await expect(page.locator('.words')).toHaveCount(0);
  await phone.close();
});

test('/o hands a link to the app and says what to do when nothing opens', async ({ page }) => {
  // The browser's try at `coasys://` keeps the page from ever counting as loaded.
  await page.goto(`${SITE}/o#offer-token`, { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: 'Opening the Coasys app' })).toBeVisible();
  expect(await page.locator('body').textContent()).not.toContain('offer-token');
  await shot(page, '29-open-the-app');
});
