import { expect, type Page, test } from '@playwright/test';

import { SITE, startWorld, type World } from './servers.ts';

/** Set `SHOTS=<folder>` to keep a screenshot of each page. */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

/** Puts a sealed master key in this browser the way `/create` leaves it; the home page reads only whose it is. */
const sealAnIdentity = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('coasys-master-key', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('master');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const write = open.result.transaction('master', 'readwrite');
          write.objectStore('master').put({ scid: 'did:scid:coasys:1:QmMine', index: 0 }, 'current');
          write.oncomplete = () => (open.result.close(), resolve());
        };
      }),
  );

let world: World;
let problems: string[];
test.beforeEach(async ({ page }) => {
  world = await startWorld('dist-e2e');
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => {
    if (!request.url().startsWith(SITE) && !request.url().startsWith('data:')) problems.push(`asked ${request.url()}`);
  });
});
test.afterEach(async () => {
  await world.close();
});

test('a visitor reads the home page and goes on to create on the phone', async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One identity. You hold the keys.');
  await expect(page.getByText('This is your ID')).toBeHidden();
  await expect(page.getByRole('link', { name: 'I already have one' })).toHaveAttribute('href', '/restore');
  await page.getByRole('link', { name: 'Create my ID' }).first().click();
  await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('a person whose identity is in this browser lands on their own page', async ({ page }) => {
  await page.goto(`${SITE}/how-it-works`);
  await sealAnIdentity(page);
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your Coasys ID is in this browser.');
  await expect(page.locator('#own-did')).toHaveText('did:scid:coasys:1:QmMine');
  await expect(page.getByRole('link', { name: 'Open Coasys' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create my ID' })).toHaveCount(0);
  await shot(page, 'own-page');
  expect(problems).toEqual([]);
});

test('/connect shows no visitor page', async ({ page }) => {
  await page.goto(`${SITE}/connect`);
  await expect(page.getByRole('heading', { name: 'Open Coasys on your phone' })).toBeVisible();
  await expect(page.getByText('You hold the keys')).toHaveCount(0);
});

test('the example log goes back in time, by its slider and by its lines, with the keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${SITE}/`);
  const devices = page.locator('.devices li');
  await expect(devices).toHaveText(['Laptop', 'New phone']);
  await page.getByLabel('Go back in time').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(devices).toHaveText(['Laptop']);
  await expect(page.getByText('These counted as Mira then')).toBeVisible();
  await page.getByRole('button', { name: 'Adds her laptop' }).focus();
  await page.keyboard.press('Enter');
  await expect(devices).toHaveText(['Phone', 'Laptop']);
  await expect(page.getByLabel('Go back in time')).toHaveValue('1');
  expect(problems).toEqual([]);
});

test('changing a line breaks the chain, and putting it back mends it', async ({ page }) => {
  await page.goto(`${SITE}/how-it-works`);
  const verdict = page.locator('.verdict');
  await expect(verdict).toContainText('Every line fits.');
  const second = page.locator('.ledger li').nth(1);
  const before = await second.locator('span').textContent();
  await page.getByRole('button', { name: 'Change line 1' }).click();
  await expect(verdict).toContainText('The chain is broken. Line 1 now has another fingerprint, but line 2');
  await expect(second).toContainText('Adds a stranger’s laptop');
  expect(await second.locator('span').textContent()).not.toBe(before);
  await shot(page, `how-it-works-broken-${test.info().project.name}`, false);
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(verdict).toContainText('Every line fits.');
  await expect(second.locator('span')).toHaveText(before ?? '');
  expect(problems).toEqual([]);
});

test('a film plays in the page from this site, with its captions, and closes by Escape', async ({ page }) => {
  await page.goto(`${SITE}/`);
  await page.getByRole('link', { name: 'See it happen' }).click();
  const film = page.getByRole('dialog', { name: 'Film: Your 12 words' });
  await expect(film).toBeVisible();
  const video = film.locator('video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0].cues?.length ?? 0)).toBe(6);
  await expect(film.locator('[aria-live]')).toContainText('you write 12 words on paper');
  await shot(page, `film-${test.info().project.name}`, false);
  await page.keyboard.press('Escape');
  await expect(film).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'See it happen' })).toBeFocused();
  expect(problems).toEqual([]);
});

test('a person who asked for less motion starts the film and sees the whole log at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${SITE}/`);
  await expect(page.locator('.strand .later')).toHaveCount(0);
  await page.getByRole('link', { name: 'One you' }).click();
  const film = page.getByRole('dialog');
  await page.waitForTimeout(500);
  expect(await film.locator('video').evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await film.getByRole('button', { name: 'Play' }).click();
  await expect(film.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('nothing is wider than the screen and every control is big enough, from 320 px up', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const route of ['/', '/how-it-works']) {
      await page.goto(`${SITE}${route}`);
      await expect(page.locator('.strand > svg')).toBeVisible();
      const wrong = await page.evaluate(() => {
        const wide = document.documentElement.clientWidth;
        const out: string[] = [];
        if (document.documentElement.scrollWidth > wide) out.push(`page ${document.documentElement.scrollWidth}`);
        for (const e of document.querySelectorAll<HTMLElement>(
          'main:not([hidden]) :is(a, button, input, h1, h2, p, li, strong, span), .head *, .foot a',
        )) {
          if (e.closest('.unseen, svg')) continue;
          const box = e.getBoundingClientRect();
          if (box.right > wide + 1 || box.left < -1) out.push(`outside: ${e.textContent}`);
          const control = e.matches('a, button, input') && !e.closest('p');
          if (control && box.height < 44) out.push(`small: ${e.textContent}`);
        }
        for (const line of document.querySelectorAll('.strand .line')) {
          if (line.scrollHeight > line.clientHeight + 1) out.push(`cut: ${line.textContent}`);
        }
        return out;
      });
      expect(wrong, `${route} at ${width}`).toEqual([]);
    }
  }
});

for (const scheme of ['dark', 'light'] as const) {
  test(`every text has the contrast it needs (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    for (const route of ['/', '/how-it-works']) {
      await page.goto(`${SITE}${route}`);
      await expect(page.locator('.strand > svg')).toBeVisible();
      const low = await page.evaluate(() => {
        const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const over = (colour: string, under: string) => {
          paint.fillStyle = under;
          paint.fillRect(0, 0, 1, 1);
          paint.fillStyle = colour;
          paint.fillRect(0, 0, 1, 1);
          return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
        };
        const light = (rgb: number[]) =>
          rgb
            .map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const page = getComputedStyle(document.documentElement).backgroundColor;
        const out: string[] = [];
        for (const e of document.querySelectorAll<HTMLElement>('body *')) {
          const text = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
          if (!text || !e.getClientRects().length || e.closest('.film, .unseen, .skip, svg')) continue;
          let under = page;
          let opacity = 1;
          const parents: Element[] = [];
          for (let p: Element | null = e; p; p = p.parentElement) parents.unshift(p);
          for (const p of parents) {
            const style = getComputedStyle(p);
            opacity *= Number(style.opacity);
            under = `rgb(${over(style.backgroundColor, under).join(',')})`;
          }
          const back = over(under, under);
          const front = over(getComputedStyle(e).color, under).map((v, i) => v * opacity + back[i] * (1 - opacity));
          const [a, b] = [light(front), light(back)].sort((x, y) => y - x);
          if ((a + 0.05) / (b + 0.05) < 4.5)
            out.push(`${((a + 0.05) / (b + 0.05)).toFixed(1)} ${e.textContent?.trim().slice(0, 40)}`);
        }
        return out;
      });
      expect(low, route).toEqual([]);
    }
  });
}

test.describe('without a script', () => {
  test.use({ javaScriptEnabled: false });

  test('both pages can be read, and offer nothing that needs one', async ({ page }) => {
    await page.goto(`${SITE}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('likely Holochain')).toBeVisible();
    await expect(page.getByText('It joins your keys in AD4M')).toBeVisible();
    await expect(page.getByText('Your Coasys ID is in this browser')).toBeHidden();
    await expect(page.getByRole('slider')).toBeHidden();
    await shot(page, `no-script-home-${test.info().project.name}`);
    await page.goto(`${SITE}/how-it-works`);
    await expect(page.getByText('the chain breaks and every reader refuses the log')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Change line 1' })).toBeHidden();
    // A film's link opens the file, and the file's own policy lets it play.
    await page.getByRole('link', { name: 'The same in pictures' }).click();
    await page.waitForURL(/\/assets\/film-3-[^/]+\.mp4$/);
    await expect(page.locator('video')).toBeVisible();
    await page.waitForTimeout(500);
    expect(problems.filter((p) => p.includes('Content Security Policy'))).toEqual([]);
  });
});

test('takes the pictures of both pages', async ({ page, isMobile }) => {
  test.skip(!process.env.SHOTS || isMobile || test.info().project.name !== 'chromium', 'only with SHOTS');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const [device, width, height] of [
      ['desktop', 1440, 900],
      ['phone', 390, 844],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const [name, route] of [
        ['home', '/'],
        ['how-it-works', '/how-it-works'],
      ]) {
        await page.goto(`${SITE}${route}`);
        await expect(page.locator('.strand > svg')).toBeVisible();
        for (const picture of await page.locator('img').all()) await picture.scrollIntoViewIfNeeded();
        await page.evaluate(() => scrollTo(0, 0));
        await shot(page, `${name}-${device}-${colorScheme}`);
        await shot(page, `${name}-${device}-${colorScheme}-first-screen`, false);
      }
    }
  }
});
