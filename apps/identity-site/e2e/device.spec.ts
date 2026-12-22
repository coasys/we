import { expect, type Page, test } from '@playwright/test';

import { SITE, startWorld, type World } from './servers.ts';

/** Set `SHOTS=<folder>` to keep a screenshot of each screen. */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
};

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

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
    await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
    await expect(page.locator('p.link')).toHaveText(`${SITE}/create`);
    const qr = page.locator('img.qr');
    await expect(qr).toBeVisible();
    // The image is drawn: a data: SVG the policy allows, and it has loaded.
    expect(await qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    await expect(page.getByRole('link', { name: 'Link this computer' })).toHaveAttribute('href', '/link');
    await expect(page.getByText('Write down your recovery phrase')).toHaveCount(0);
    await shot(page, 'computer-first-screen');
  });

  test('/restore and / say the same', async ({ page }) => {
    for (const route of ['/restore', '/']) {
      await page.goto(`${SITE}${route}`);
      await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
    }
  });

  test('/connect with no sealed master key shows the same guidance, not a failure', async ({ page }) => {
    await page.goto(`${SITE}/connect`);
    await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
    await expect(page.locator('p.link')).toHaveText(`${SITE}/`);
  });

  test('the development switch shows create, and keeps it for the next page', async ({ page }) => {
    await page.goto(`${SITE}/create?coasys-any-device=1`);
    await expect(page.getByText('Write down your recovery phrase')).toBeVisible();
    await page.goto(`${SITE}/restore`);
    await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
    await shot(page, 'restore-with-switch');
    await page.goto(`${SITE}/restore?coasys-any-device=0`);
    await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
  });
});

test.describe('on a phone', () => {
  test.use({ userAgent: IPHONE, isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('/create makes an identity without the switch', async ({ page }) => {
    await page.goto(`${SITE}/create`);
    await expect(page.getByText('Write down your recovery phrase')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toHaveCount(0);
    await shot(page, 'phone-create');
  });

  test('/ offers create and restore', async ({ page }) => {
    await page.goto(`${SITE}/`);
    await expect(page.getByRole('link', { name: 'Create an identity' })).toHaveAttribute('href', '/create');
    await expect(page.getByRole('link', { name: 'Restore an identity' })).toHaveAttribute('href', '/restore');
    await shot(page, 'phone-home');
  });
});
