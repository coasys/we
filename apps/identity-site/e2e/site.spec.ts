import { expect, type Page, test } from '@playwright/test';

import { lowContrast, outOfPlace, phoneOptions } from './pages.ts';
import { SITE, startWorld, type World } from './servers.ts';

/** Set `SHOTS=<folder>` to keep a screenshot of each page. */
const shot = async (page: Page, name: string, fullPage = true) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage });
};

let world: World;
let problems: string[];
test.beforeEach(async ({ page }) => {
  world = await startWorld('dist-e2e');
  problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('request', (request) => {
    if (!/^(data|blob):/.test(request.url()) && !request.url().startsWith(SITE))
      problems.push(`asked ${request.url()}`);
  });
});
test.afterEach(async () => {
  await world.close();
});

/** Without movement, so that a test sees each end state at once. */
const still = (page: Page) => page.emulateMedia({ reducedMotion: 'reduce' });
/** What the practice list says, line by line. */
const lines = (page: Page) => page.locator('.log li > .unseen');
const devices = (page: Page) => page.locator('#you .slot.on > .unseen');
/** The keys that show as a line inside you, on the first screen. */
const keys = (page: Page) => page.locator('#you .key:not(.out)');
/** Takes out what is not shown, so that the checks of size and colour read only what a person sees. */
const onlyShown = (page: Page) =>
  page.evaluate(() => {
    for (const e of document.querySelectorAll('[hidden], .tape, .drained .copy:not(.empty)')) {
      if (getComputedStyle(e).display === 'none' || e.matches('.copy')) e.remove();
    }
    // You are a drawing, which the check of contrast cannot see: give its colour to the box around the text.
    for (const e of document.querySelectorAll<HTMLElement>('.copy:not(.empty) :is(.slab, h2)')) {
      e.style.backgroundColor = getComputedStyle(e.closest('.copy')!.querySelector('.solid')!).fill;
    }
  });
const press = async (page: Page, name: string) => {
  await page.getByRole('button', { name, exact: true }).first().focus();
  await page.keyboard.press('Enter');
};

test('a visitor reads the home page and goes on to create on the phone', async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You own your identity.');
  await expect(page.getByRole('link', { name: 'I have one' })).toHaveAttribute('href', '/restore');
  await expect(page.getByRole('link', { name: 'Built by Coasys' })).toHaveAttribute('href', 'https://coasys.org');
  await expect(page.getByRole('link', { name: 'How it works' }).first()).toHaveAttribute('href', '/how-it-works');
  await page.getByRole('link', { name: 'Create my ID' }).click();
  await expect(page.getByRole('heading', { name: 'Do this on your phone' })).toBeVisible();
  expect(problems).toEqual([]);
});

/** The keys in the vault of the master key; `put` seals something there first, as `/create` does. */
const vault = (page: Page, put = false) =>
  page.evaluate(
    (put) =>
      new Promise<number>((done, fail) => {
        const open = indexedDB.open('coasys-master-key', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('master');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const transaction = open.result.transaction('master', 'readwrite');
          const store = transaction.objectStore('master');
          if (put) store.put({ scid: 'test' }, 'current');
          const count = store.count();
          transaction.oncomplete = () => (open.result.close(), done(count.result));
        };
      }),
    put,
  );

test('a person who has an ID here goes to their own page, and never sees the visitor’s', async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(await vault(page, true)).toBe(1);
  let seen = false;
  await page.exposeFunction('visitor', () => (seen = true));
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      if (location.pathname !== '/') return;
      const look = () => {
        if (getComputedStyle(document.body).visibility === 'visible')
          void (window as unknown as { visitor(): void }).visitor();
        requestAnimationFrame(look);
      };
      look();
    }),
  );
  await page.goto(`${SITE}/`).catch(() => undefined);
  await page.waitForURL(`${SITE}/me/`);
  expect(seen).toBe(false);
});

test('devices are cut off and added by keyboard, and every drawing and the list follow', async ({ page }) => {
  await still(page);
  await page.goto(`${SITE}/`);
  await expect(devices(page)).toHaveText(['phone, counts as you', 'laptop, counts as you', 'server, counts as you']);
  await expect(keys(page)).toHaveCount(3);
  await press(page, 'Cut off phone');
  await expect(devices(page)).toHaveCount(2);
  await expect(keys(page)).toHaveCount(2);
  await expect(page.locator('#many .key:not(.out)')).toHaveCount(2);
  await expect(page.locator('.mini .dev')).toHaveCount(2);
  await expect(page.locator('#live')).toHaveText('Cut off phone');
  await press(page, 'Add a device');
  await expect(devices(page)).toHaveCount(3);
  // The new phone has a key of its own, not the one of the lost phone.
  await expect(page.locator('#you .slot.on').first()).not.toHaveClass(/k1/);
  await expect(lines(page)).toHaveText([
    'Added phone, signed by you',
    'Added laptop, signed by you',
    'Added server, signed by you',
    'Cut off phone, signed by you',
    'Added phone, signed by you',
  ]);
  expect(problems).toEqual([]);
});

test('everything is lost, and the 12 words bring you back', async ({ page }) => {
  await still(page);
  await page.goto(`${SITE}/`);
  await press(page, 'Lose everything');
  await expect(page.locator('#lose')).toHaveClass(/drained/);
  await expect(keys(page)).toHaveCount(0);
  await expect(devices(page)).toHaveCount(0);
  await page.locator('#lose').getByRole('button', { name: 'Use my 12 words' }).click();
  await expect(page.locator('#lose')).not.toHaveClass(/drained/);
  await expect(devices(page)).toHaveText(['phone, counts as you']);
  await expect(lines(page).nth(3)).toHaveText('Came back with 12 words, signed by you');
  expect(problems).toEqual([]);
});

test('a forged line is refused, and the copy is a practice list that no browser storage knows', async ({ page }) => {
  await still(page);
  await page.goto(`${SITE}/`);
  await expect(page.getByText('Practice list', { exact: true })).toBeVisible();
  await press(page, 'Fake a line');
  await expect(page.locator('#live')).toHaveText('The forged line is refused. You did not sign it.');
  await expect(lines(page)).toHaveCount(3);
  const [download] = await Promise.all([page.waitForEvent('download'), press(page, 'Keep a copy')]);
  expect(download.suggestedFilename()).toBe('practice-list.json');
  const stream = await download.createReadStream();
  const parts: Buffer[] = [];
  for await (const part of stream) parts.push(part as Buffer);
  const file = JSON.parse(Buffer.concat(parts).toString());
  expect(file.note).toContain('not an identity');
  expect(file.lines).toHaveLength(3);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(await vault(page)).toBe(0);
  // A visitor who has played stays a visitor.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('You own your identity.');
  expect(problems).toEqual([]);
});

test('a finger cuts a thread with a stroke across it, and a tap on a system changes nothing', async ({ browser }) => {
  const context = await browser.newContext(phoneOptions());
  const page = await context.newPage();
  await page.goto(`${SITE}/`);
  await expect(page.locator('#you .snip').first()).toBeVisible();
  const thread = (await page.locator('#you .t.a').nth(1).boundingBox())!;
  const y = thread.y + thread.height / 2;
  await page.mouse.move(thread.x - 26, y);
  await page.mouse.down();
  await page.mouse.move(thread.x + 14, y, { steps: 6 });
  await page.mouse.up();
  await expect(lines(page).last()).toHaveText('Cut off laptop, signed by you');
  await page.locator('.sys.now').scrollIntoViewIfNeeded();
  await page.locator('.sys.s5').click();
  await expect(page.locator('.sys.s5')).toHaveText('Later');
  await expect(lines(page)).toHaveCount(4);
  await context.close();
});

test('the page shows by itself what can be done, and stops at the first key', async ({ page }) => {
  await page.goto(`${SITE}/`);
  await expect(lines(page)).toHaveCount(4, { timeout: 10_000 });
  await page.keyboard.press('Shift');
  await expect(page.locator('.finger')).toHaveCount(0);
  await page.waitForTimeout(3500);
  await expect(lines(page)).toHaveCount(4);
  expect(problems).toEqual([]);
});

test('changing a line breaks the list, and putting it back mends it', async ({ page }) => {
  await page.goto(`${SITE}/how-it-works`);
  const verdict = page.locator('.verdict');
  await expect(verdict).toHaveText('Every line fits.');
  const second = page.locator('.chain li').nth(1);
  const before = await second.locator('.line span').textContent();
  await page.getByRole('button', { name: 'Change line 2' }).click();
  await expect(verdict).toHaveText('Line 3 still names the old fingerprint. Every reader refuses this list.');
  await expect(second).toContainText('A stranger’s laptop joins');
  expect(await second.locator('.line span').textContent()).not.toBe(before);
  await shot(page, `how-it-works-broken-${test.info().project.name}`, false);
  await page.getByRole('button', { name: 'Put it back' }).click();
  await expect(verdict).toHaveText('Every line fits.');
  await expect(second.locator('.line span')).toHaveText(before ?? '');
  expect(problems).toEqual([]);
});

test('nothing is wider than the screen and every control is big enough, from 320 px up', async ({ page }) => {
  await still(page);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [route, ready] of [
      ['/', '.snip'],
      ['/how-it-works', '.fits .i'],
    ]) {
      await page.goto(`${SITE}${route}`);
      await expect(page.locator(ready).first()).toBeVisible();
      await onlyShown(page);
      expect(await outOfPlace(page), `${route} at ${width}`).toEqual([]);
    }
  }
});

test('no drawing lies over a headline', async ({ page }) => {
  await still(page);
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${SITE}/`);
    await expect(page.locator('.snip').first()).toBeVisible();
    for (const headline of await page.getByRole('heading').all()) {
      const onTop = await headline.evaluate((e) => {
        e.scrollIntoView({ block: 'center', behavior: 'instant' });
        const { left, top, width, height } = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
      expect(onTop, `${await headline.textContent()} at ${width}`).toBe(true);
    }
  }
});

test('on the first screen no button lies on a device, on a low phone and on a tall one', async ({ page }) => {
  await still(page);
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 664],
    [390, 844],
    [844, 390],
    [1280, 720],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${SITE}/`);
    await expect(page.locator('.snip').first()).toBeVisible();
    const covered = await page.evaluate(() => {
      const boxes = (selector: string) =>
        [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
      const over = (a: DOMRect, b: DOMRect) =>
        a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const drawn = boxes('#you .dev');
      return boxes('.dock, #you .snip, #you .add').filter((button) => drawn.some((device) => over(button, device)))
        .length;
    });
    expect(covered, `${width}x${height}`).toBe(0);
  }
});

for (const scheme of ['dark', 'light'] as const) {
  test(`every text has the contrast it needs (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.goto(`${SITE}/how-it-works`);
    await expect(page.locator('.fits .i').first()).toBeVisible();
    expect(await lowContrast(page), 'how it works').toEqual([]);
    await page.getByRole('button', { name: 'Change line 2' }).click();
    await expect(page.locator('.verdict.bad')).toBeVisible();
    expect(await lowContrast(page), 'how it works, broken').toEqual([]);
    await page.goto(`${SITE}/`);
    await expect(page.locator('.snip').first()).toBeVisible();
    await press(page, 'Lose everything');
    await expect(page.locator('#lose')).toHaveClass(/drained/);
    await onlyShown(page);
    expect(await lowContrast(page), 'home, all lost').toEqual([]);
    await page.reload();
    await expect(page.locator('.snip').first()).toBeVisible();
    await onlyShown(page);
    expect(await lowContrast(page), 'home').toEqual([]);
  });
}

test.describe('without a script', () => {
  test.use({ javaScriptEnabled: false });

  test('both pages can be read, and offer nothing that needs one', async ({ page }) => {
    await page.goto(`${SITE}/`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText('Coasys hosts it.')).toBeVisible();
    await expect(page.getByText('Not built yet.')).toBeVisible();
    await expect(page.locator('.sys.now')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    await shot(page, `no-script-home-${test.info().project.name}`);
    await page.goto(`${SITE}/how-it-works`);
    await expect(page.getByText('every reader refuses the list')).toBeVisible();
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(problems.filter((p) => p.includes('Content Security Policy'))).toEqual([]);
  });
});

test('takes the pictures of both pages', async ({ page, isMobile }) => {
  test.skip(!process.env.SHOTS || isMobile || test.info().project.name !== 'chromium', 'only with SHOTS');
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
        await expect(page.locator('.snip, .fits .i').first()).toBeVisible();
        await shot(page, `${name}-${device}-${colorScheme}`);
        await shot(page, `${name}-${device}-${colorScheme}-first-screen`, false);
      }
    }
  }
});
