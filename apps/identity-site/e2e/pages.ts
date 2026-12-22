/**
 * What the browser tests do on the pages, for the tests that run the site against a real store: build the
 * site for it, read a QR code off a screen, and sign in to an app through the `/connect` popup.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { Ad4mClient } from '@coasys/ad4m';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

import { APP_ORIGIN, SITE } from './servers.ts';

/** Builds the site into `dist` for the store of this run. The email check is at the site's own address. */
export function buildSite(dist: string, store: { url: string; key: string }): void {
  execFileSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir'], {
    env: {
      ...process.env,
      COASYS_ENV: 'e2e',
      COASYS_E2E_ENDPOINTS: JSON.stringify({
        store: store.url,
        storeKey: `did:key:${store.key}`,
        identityServices: SITE,
      }),
    },
    stdio: 'pipe',
  });
}

/** What is wider than the screen, too small for a finger, or cut off. */
export const outOfPlace = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const wide = document.documentElement.clientWidth;
    const out: string[] = [];
    if (document.documentElement.scrollWidth > wide) out.push(`page ${document.documentElement.scrollWidth}`);
    for (const e of document.querySelectorAll<HTMLElement>(
      'main :is(a, button, input, textarea, h1, h2, p, li, strong, span), .head *, .foot a',
    )) {
      if (e.closest('.unseen, svg')) continue;
      const box = e.getBoundingClientRect();
      if (box.right > wide + 1 || box.left < -1) out.push(`outside: ${e.textContent}`);
      // A small mark whose whole line takes the tap counts with that line.
      const control =
        e.matches('a, button, input, textarea') && !e.closest('p, label:has([type=checkbox], [type=radio])');
      if (control && box.height < 44) out.push(`small: ${e.textContent}`);
    }
    for (const line of document.querySelectorAll('.strand .line')) {
      if (line.scrollHeight > line.clientHeight + 1) out.push(`cut: ${line.textContent}`);
    }
    return out;
  });

/** The texts that have less contrast than 4.5 to 1 with what is behind them. */
export const lowContrast = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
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
      if (!text || !e.getClientRects().length || e.closest('.unseen, .skip, svg')) continue;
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

export const PHONE = { width: 390, height: 844 };
export const DESKTOP = { width: 1280, height: 800 };
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

/** What a phone's browser is: `isMobile` is what Chromium says of itself, Firefox is told by the user agent. */
export const phoneOptions = () => ({
  viewport: PHONE,
  userAgent: IPHONE,
  ...(test.info().project.name === 'chromium' ? { isMobile: true, hasTouch: true } : {}),
});
export const newPhone = (browser: Browser): Promise<BrowserContext> => browser.newContext(phoneOptions());

/** Checks a screen as it is now: room and size from 320 px up, and contrast in both schemes. */
async function check(page: Page, name: string): Promise<void> {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await outOfPlace(page), `${name} at ${width}`).toEqual([]);
  }
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    expect(await lowContrast(page), `${name}, ${colorScheme}`).toEqual([]);
  }
}

/** Checks this screen, and with `SHOTS=<folder>` takes a picture of it, at phone and at desktop size, dark and light. */
export async function shot(page: Page, name: string): Promise<void> {
  const { SHOTS } = process.env;
  if (test.info().project.name !== 'chromium') return;
  const before = page.viewportSize()!;
  await check(page, name);
  if (!SHOTS) return page.setViewportSize(before);
  for (const colorScheme of ['dark', 'light'] as const) {
    mkdirSync(path.join(SHOTS, colorScheme), { recursive: true });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    for (const [size, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
      await page.setViewportSize(viewport);
      await page.screenshot({ path: path.join(SHOTS, colorScheme, `${name}-${size}.png`), fullPage: true });
    }
  }
  await page.setViewportSize(before);
}

/**
 * Goes through the create flow of `page`, from the email to the last screen, and answers the 12 words. These
 * stores ask for no email check and refuse a token they cannot redeem, so the token stays here.
 */
export async function createIdentity(page: Page, see: (name: string) => Promise<void> = async () => undefined) {
  await page.route('**/v1/logs/*/events', (route) => {
    const { events } = route.request().postDataJSON() as { events: unknown[] };
    return route.continue({ postData: JSON.stringify({ events }) });
  });
  await expect(page.getByRole('heading', { name: 'What’s your email?' })).toBeVisible();
  await see('email');
  await page.getByLabel('Email address').fill('you@example.org');
  await expect(page.getByText('Check complete.')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Enter the code' })).toBeVisible();
  await see('code');
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('ol.words li')).toHaveCount(12);
  await see('words');
  const words = await page.locator('ol.words li').allTextContents();
  await page.getByRole('button', { name: 'I wrote them down' }).click();
  for (const group of await page.locator('.pick').all()) {
    const position = Number(/\d+/.exec((await group.getAttribute('aria-label'))!)![0]);
    await group.getByRole('button', { name: words[position - 1], exact: true }).click();
  }
  await fitsLongWords(page);
  await see('check');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('heading', { name: 'Your ID is ready' })).toBeVisible({ timeout: 20_000 });
  await see('ready');
  await page.unroute('**/v1/logs/*/events');
  return words;
}

/** The widest words of the list fit their buttons on the narrowest screen, whatever words this phrase has. */
async function fitsLongWords(page: Page): Promise<void> {
  const before = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const cut = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('.pick button')!;
    const own = button.textContent;
    const wide = ['mushroom', 'mosquito', 'swimming', 'wrestler', 'mountain', 'category'].filter((word) => {
      button.textContent = word;
      return button.scrollWidth > button.clientWidth;
    });
    button.textContent = own;
    return wide;
  });
  expect(cut).toEqual([]);
  await page.setViewportSize(before);
}

/** Types the 12 words on `/restore` or in its place, up to the first question. */
export async function typeWords(page: Page, words: string[], submit = 'Bring my ID back'): Promise<void> {
  await page.getByLabel('12 words').fill(words.join(' '));
  await page.getByRole('button', { name: submit }).click();
}

/** What a camera in front of the computer sees: the pixels of the QR code on its screen. */
export async function picture(page: Page): Promise<{ size: number; data: Uint8ClampedArray }> {
  const png = (await page.locator('img.qr').screenshot()).toString('base64');
  const canvas = await page.context().newPage();
  const { size, data } = await canvas.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const element = document.createElement('canvas');
    element.width = element.height = 720;
    const context = element.getContext('2d')!;
    context.fillStyle = '#ccc';
    context.fillRect(0, 0, 720, 720);
    context.drawImage(image, 60, 60, 600, 600);
    return { size: 720, data: [...context.getImageData(0, 0, 720, 720).data] };
  }, png);
  await canvas.close();
  return { size, data: Uint8ClampedArray.from(data) };
}

export type Answer = { type: string; code: string; executor: string; did: string; reason?: string };

/** An app's page that has opened `/connect` and sent its request, naming no host unless `host` says so, as coasys.app does today. */
export async function openConnect(context: BrowserContext, host?: string) {
  const app = await context.newPage();
  await app.goto(`${APP_ORIGIN}/`);
  const [popup] = await Promise.all([
    app.waitForEvent('popup'),
    app.evaluate(() => (window as unknown as { openConnect(): void }).openConnect()),
  ]);
  const messages = () =>
    app.evaluate(() => (window as unknown as { log: { data: Answer }[] }).log.map(({ data }) => data));
  await expect.poll(async () => (await messages()).some((m) => m.type === 'ready')).toBe(true);
  const verifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(verifier).digest('base64url');
  await app.evaluate(
    ([codeChallenge, host]) =>
      (window as unknown as { sendRequest(o: object): void }).sendRequest({ codeChallenge, host }),
    [codeChallenge, host] as const,
  );
  /**
   * Presses Sign in, says yes to a new host where the page asks, and reads why it did not work before it goes back to the
   * app. The answer the app gets, with what the person read.
   */
  const connect = async (): Promise<Answer & { said: string }> => {
    await popup.getByRole('button', { name: 'Sign in', exact: true }).click();
    const back = popup.getByRole('button', { name: 'Back to the app' });
    const add = popup.getByRole('checkbox', { name: 'I know this address' });
    let said = '';
    await expect
      .poll(
        async () => {
          // The page may go on between the look and the press: then the press fails soon, and the next look sees it.
          const soon = { timeout: 1000 };
          if (await add.isVisible()) {
            await add
              .check(soon)
              .then(() => popup.getByRole('button', { name: /^(Add this host|Go on)$/ }).click(soon))
              .catch(() => undefined);
          } else if (await back.isVisible()) {
            said = (await popup.locator('main').textContent())!;
            await back.click();
          }
          return (await messages()).some((m) => m.type === 'connected' || m.type === 'denied');
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    return { ...(await messages()).at(-1)!, said };
  };
  /** Goes on with a typed address, whatever the window offers. */
  const type = async (address: string): Promise<void> => {
    const field = popup.getByLabel('Host address');
    const other = popup.getByRole('button', { name: 'Use another address' });
    await expect(field.or(other)).toBeVisible({ timeout: 20_000 });
    if (await other.isVisible()) await other.click();
    await field.fill(address);
  };
  const close = async () => {
    await popup.close();
    await app.close();
  };
  return { app, popup, verifier, messages, connect, type, close };
}

/** The session the app gets for its code, as the host describes it. The app's page only ever holds this. */
export async function redeem(answer: Answer, verifier: string) {
  const anonymous = new Ad4mClient(answer.executor);
  const session = await anonymous.agent.redeemCode(answer.code, verifier);
  anonymous.close();
  const client = new Ad4mClient(answer.executor, session.token);
  const info = await client.agent.currentSession();
  client.close();
  return { session, info };
}
