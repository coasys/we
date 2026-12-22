/**
 * What the browser tests do on the pages, for the tests that run the site against a real store: build the
 * site for it, read a QR code off a screen, and sign in to an app through the `/connect` popup.
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';

import { Ad4mClient } from '@coasys/ad4m';
import { type BrowserContext, expect, type Page } from '@playwright/test';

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

/** An app's page that has opened `/connect` and sent its request, naming no host, as coasys.app does today. */
export async function openConnect(context: BrowserContext) {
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
    (codeChallenge) =>
      (window as unknown as { sendRequest(o: object): void }).sendRequest({ codeChallenge, host: undefined }),
    codeChallenge,
  );
  /** Presses Connect; the answer the app gets. */
  const connect = async (): Promise<Answer> => {
    await popup.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect
      .poll(async () => (await messages()).some((m) => m.type === 'connected' || m.type === 'denied'), {
        timeout: 60_000,
      })
      .toBe(true);
    return (await messages()).at(-1)!;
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
  return { app, popup, verifier, connect, type, close };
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
