/**
 * "Link this browser" with a phone and a computer, each a browser of its own: the built site, a real
 * identity-store and a real host. In Chromium the phone reads the QR code with its camera: the picture of
 * the computer's screen is the camera's input. Elsewhere the phone opens the code's link, as its own
 * camera app does.
 *
 * `LINK_SHOTS` names a folder for a picture of every new screen, at phone and at desktop size.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createLog, masterWords } from '@coasys/identity-wasm';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import decodeQR from 'qr/decode.js';

import { loadWasm } from '../tests/wasm.ts';
import { buildSite, openConnect, picture, redeem } from './pages.ts';
import { type Program, startHost, startStore } from './programs.ts';
import { APP_ORIGIN, embedder, listen, PORTS, SITE, siteListener } from './servers.ts';

const { AD4M_IDENTITY_STORE, AD4M_EXECUTOR, LINK_SHOTS } = process.env;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const YEAR = 365 * 24 * 60 * 60 * 1000;

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.skip(
  !AD4M_IDENTITY_STORE || !AD4M_EXECUTOR,
  'set AD4M_IDENTITY_STORE and AD4M_EXECUTOR to the binaries of an ad4m build',
);

let dir = '';
/** What the phone's camera sees: Chromium reads this file each time a page opens the camera. */
let camera = '';
let store: Awaited<ReturnType<typeof startStore>>;
let host: Program;
let servers: http.Server[] = [];
let phoneBrowser: Browser;
let phone: BrowserContext;
let computer: BrowserContext;
let scid = '';

const log = async () =>
  (
    (await (await fetch(`${store.url}/v1/logs/${scid}`)).json()) as {
      events: { op: string; add?: { kind?: string }[] }[];
    }
  ).events;

test.beforeAll(async ({ browser }, info) => {
  test.setTimeout(300_000);
  dir = mkdtempSync(path.join(tmpdir(), 'identity-site-link-'));
  store = await startStore(AD4M_IDENTITY_STORE!, 4402, SITE);
  host = await startHost(AD4M_EXECUTOR!, 4403, store);
  const dist = path.join(dir, 'dist');
  buildSite(dist, store);
  servers = [
    await listen(PORTS.site, siteListener(dist)),
    await listen(PORTS.app, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
  ];
  computer = await browser.newContext({ viewport: DESKTOP });
  camera = path.join(dir, 'camera.y4m');
  showCamera({ size: 720, data: new Uint8ClampedArray(720 * 720 * 4).fill(200) });
  const chromium = info.project.name === 'chromium';
  // Chromium's camera is set at its start, and Playwright's default headless build has none.
  phoneBrowser = chromium
    ? await browser.browserType().launch({
        channel: 'chromium',
        args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${camera}`],
      })
    : browser;
  // `isMobile` is what a phone's Chromium says of itself; Firefox and WebKit are told by the user agent.
  phone = await phoneBrowser.newContext({
    viewport: PHONE,
    userAgent: IPHONE,
    ...(chromium ? { isMobile: true, permissions: ['camera'] } : {}),
  });

  // The person's identity exists already: its log is at the store, and the phone restores it from the words.
  loadWasm();
  const entropy = new Uint8Array(randomBytes(16));
  const made = createLog(entropy) as { scid: string; events: unknown[] };
  scid = made.scid;
  const put = await fetch(`${store.url}/v1/logs/${scid}/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ events: made.events }),
  });
  expect(put.ok, await put.text()).toBe(true);
  const page = await phone.newPage();
  await page.goto(`${SITE}/restore`);
  await page.getByLabel('Recovery phrase').fill(masterWords(entropy).join(' '));
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByText('Identity restored')).toBeVisible();
  await page.close();
});

test.afterAll(async ({ browser }) => {
  await phone?.close();
  if (phoneBrowser !== browser) await phoneBrowser?.close();
  await computer?.close();
  for (const server of servers) {
    server.closeAllConnections();
    server.close();
  }
  await host?.stop();
  await store?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function shot(page: Page, name: string): Promise<void> {
  if (!LINK_SHOTS || test.info().project.name !== 'chromium') return;
  mkdirSync(LINK_SHOTS, { recursive: true });
  const before = page.viewportSize()!;
  for (const [size, viewport] of Object.entries({ phone: PHONE, desktop: DESKTOP })) {
    await page.setViewportSize(viewport);
    await page.screenshot({ path: path.join(LINK_SHOTS, `${name}-${size}.png`), fullPage: true });
  }
  await page.setViewportSize(before);
}

/** The computer's page with its QR code on the screen. */
async function showCode(page: Page): Promise<void> {
  await page.goto(`${SITE}/link`);
  await expect(page.locator('img.qr')).toBeVisible();
}

/** Puts `seen` in front of the phone's camera, as a raw video of one frame. */
function showCamera({ size, data }: { size: number; data: Uint8ClampedArray }): void {
  const luma = Buffer.alloc(size * size);
  for (let i = 0; i < luma.length; i++)
    luma[i] = 16 + ((data[i * 4] * 66 + data[i * 4 + 1] * 129 + data[i * 4 + 2] * 25) >> 8);
  const colour = Buffer.alloc((size * size) / 2, 128);
  const header = Buffer.from(`YUV4MPEG2 W${size} H${size} F10:1 Ip A1:1 C420jpeg\nFRAME\n`);
  writeFileSync(camera, Buffer.concat([header, luma, colour]));
}

/** The phone scans the code on the computer's screen, and is past the warning. */
async function scan(pc: Page): Promise<Page> {
  const seen = await picture(pc);
  const page = await phone.newPage();
  if (test.info().project.name === 'chromium') {
    showCamera(seen);
    await page.goto(`${SITE}/d`);
    await expect(page.getByText('ANOTHER computer')).toBeVisible();
    await expect(page.getByText('only signs you in on web pages')).toBeVisible();
    await shot(page, '10-phone-intro');
    await page.getByRole('button', { name: 'Scan the code' }).click();
  } else {
    await page.goto(decodeQR({ width: seen.size, height: seen.size, data: seen.data }));
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  await expect(page.getByText('Check the computer')).toBeVisible({ timeout: 30_000 });
  return page;
}

/** Sets this page's clock ahead, now and after a reload. (`page.clock` would move every page of the browser.) */
async function ahead(page: Page, ms: number): Promise<void> {
  const shift = (by: number) => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + by;
  };
  await page.addInitScript(shift, ms);
  await page.evaluate(shift, ms);
}

const codeOn = async (pc: Page) => (await pc.locator('.match').textContent())!;

/** The whole link up to the code: both pages, and the code the computer shows. */
async function toCode(): Promise<{ pc: Page; mobile: Page; code: string }> {
  const pc = await computer.newPage();
  await showCode(pc);
  const mobile = await scan(pc);
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await expect(mobile.getByLabel('Code on the computer')).toBeVisible();
  return { pc, mobile, code: await codeOn(pc) };
}

/** Links the computer, whatever state it was in. */
async function link(): Promise<void> {
  const { pc, mobile, code } = await toCode();
  await mobile.getByLabel('Code on the computer').fill(code);
  await mobile.getByRole('button', { name: 'Link this computer' }).click();
  await expect(mobile.getByText('Computer linked')).toBeVisible();
  await expect(pc.getByText('This browser is linked')).toBeVisible();
  // The log marks the key as a browser's: a host takes no native login from it.
  expect((await log()).at(-1)).toMatchObject({ op: 'add', add: [{ kind: 'browser' }] });
  await pc.close();
  await mobile.close();
}

test('an app on a computer that is not linked leads to the link page', async () => {
  const app = await computer.newPage();
  await app.goto(`${APP_ORIGIN}/`);
  const [popup] = await Promise.all([
    app.waitForEvent('popup'),
    app.evaluate(() => (window as unknown as { openConnect(): void }).openConnect()),
  ]);
  await expect(popup.getByText('Open Coasys on your phone')).toBeVisible();
  await shot(popup, '01-connect-not-linked');
  await popup.getByRole('link', { name: 'Link this computer' }).click();
  await expect(popup.locator('img.qr')).toBeVisible();
  await expect(popup.getByText('Waiting for your phone…')).toBeVisible();
  await app.close();
  await popup.close();
});

test('the phone’s start page leads to the scan page and the list', async () => {
  const page = await phone.newPage();
  await page.goto(`${SITE}/`);
  await expect(page.getByRole('link', { name: 'Your devices' })).toBeVisible();
  await shot(page, '10c-phone-start');
  await page.getByRole('link', { name: 'Link a computer' }).click();
  await expect(page.getByText('ANOTHER computer')).toBeVisible();
  await page.close();
});

test('a new host needs the phone: the linked computer says so, and signs in once the phone has', async () => {
  await link();
  const before = (await log()).length;
  const early = await openConnect(computer);
  await expect(early.popup.getByText('You have no host yet')).toBeVisible();
  await early.type(host.url);
  const refused = await early.connect();
  expect(refused.type).toBe('denied');
  expect(refused.reason).toContain('Sign in to it once on your phone');
  expect(await log()).toHaveLength(before);
  await shot(early.popup, '03-connect-new-host');
  await early.close();

  const onPhone = await openConnect(phone);
  await onPhone.type(host.url);
  const joined = await onPhone.connect();
  expect(joined.type, joined.reason).toBe('connected');
  await onPhone.close();

  // The computer now offers the host by itself.
  const first = await openConnect(computer);
  await expect(first.popup.getByRole('radio', { name: 'Test Host' })).toBeChecked();
  const answer = await first.connect();
  expect(answer, answer.reason).toMatchObject({ type: 'connected', did: `did:scid:coasys:1:${scid}` });
  const { info, session } = await redeem(answer, first.verifier);
  // A person on someone else's host is a tenant, never its operator.
  expect(session.role).toBe('tenant');
  expect(info.scid).toBe(`did:scid:coasys:1:${scid}`);
  expect(info.keyId).toMatch(/^d\d+$/);
  // The app's own origin has nothing of the key.
  expect(await first.app.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toEqual([]);
  await first.close();
});

test('the key on the computer cannot be exported', async () => {
  const page = await computer.newPage();
  await page.goto(`${SITE}/link`);
  await expect(page.getByText('This browser is linked')).toBeVisible();
  const kept = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('coasys-browser-key');
      request.onsuccess = () => resolve(request.result);
    });
    const key = await new Promise<{ sign: CryptoKeyPair }>((resolve) => {
      const request = db.transaction('key').objectStore('key').get('current');
      request.onsuccess = () => resolve(request.result);
    });
    db.close();
    const exported = await crypto.subtle.exportKey('pkcs8', key.sign.privateKey).then(
      () => true,
      () => false,
    );
    return { extractable: key.sign.privateKey.extractable, exported };
  });
  expect(kept).toEqual({ extractable: false, exported: false });
  await page.close();
});

test('the phone removes the computer: it cannot sign in, and is asked to link again', async () => {
  const page = await phone.newPage();
  await page.goto(`${SITE}/browsers`);
  const entry = page.getByRole('button', { name: /^Remove .* on / });
  await expect(entry).toBeVisible();
  await shot(page, '20-phone-browsers');
  await entry.click();
  await expect(page.getByText('It can no longer sign in as you.')).toBeVisible();
  await shot(page, '21-phone-remove');
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('was removed.')).toBeVisible();
  await shot(page, '22-phone-removed');
  await page.close();
  expect((await log()).at(-1)!.op).toBe('revoke');

  const removed = await openConnect(computer);
  await expect(removed.popup.getByText('removed from your identity')).toBeVisible({ timeout: 20_000 });
  await expect(removed.popup.getByRole('link', { name: 'Link this computer' })).toBeVisible();
  await shot(removed.popup, '05-connect-removed');
  await removed.close();
});

test('every screen of a link, both sides', async () => {
  const pc = await computer.newPage();
  await showCode(pc);
  await shot(pc, '02-computer-code');
  const mobile = await scan(pc);
  await expect(pc.getByText('Is this your identity?')).toBeVisible();
  // Both screens name the same identity, whole.
  expect(await pc.locator('.identity').textContent()).toBe(await mobile.locator('.identity').textContent());
  expect((await pc.locator('.identity').textContent())!.replaceAll(' ', '')).toBe(scid);
  await shot(pc, '06-computer-identity');
  await shot(mobile, '12-phone-check');
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await expect(mobile.getByLabel('Code on the computer')).toBeVisible();
  await shot(pc, '07-computer-match-code');
  await expect(mobile.getByText('only signs you in on web pages')).toBeVisible();
  await shot(mobile, '13-phone-type-code');
  expect(await mobile.locator('main').textContent()).not.toContain(await codeOn(pc));
  await mobile.getByLabel('Code on the computer').fill(await codeOn(pc));
  await mobile.getByRole('button', { name: 'Link this computer' }).click();
  await expect(mobile.getByText('Computer linked')).toBeVisible();
  await expect(pc.getByText('This browser is linked')).toBeVisible();
  await shot(mobile, '14-phone-linked');
  await shot(pc, '08-computer-linked');
  await mobile.close();

  // A link has no end date: a year with no use changes nothing.
  await ahead(pc, YEAR);
  await pc.reload();
  await expect(pc.getByText('This browser is linked')).toBeVisible();
  // The next tests start from a computer that is not linked.
  await pc.getByRole('button', { name: 'Unlink' }).click();
  await expect(pc.getByText('This browser is unlinked')).toBeVisible();
  await pc.close();
});

test('a wrong code links nothing and cannot be tried again', async () => {
  const before = (await log()).length;
  const { pc, mobile, code } = await toCode();
  await mobile.getByLabel('Code on the computer').fill(code === 'AAA AAA' ? 'BBB BBB' : 'AAA AAA');
  await mobile.getByRole('button', { name: 'Link this computer' }).click();
  await expect(mobile.getByText('That was not the code on the computer')).toBeVisible();
  await expect(mobile.locator('input')).toHaveCount(0);
  await expect(pc.getByText('Your phone did not approve')).toBeVisible({ timeout: 15_000 });
  await shot(mobile, '15-phone-wrong-code');
  await shot(pc, '09a-computer-refused');
  expect(await log()).toHaveLength(before);
  await pc.close();
  await mobile.close();
});

test('cancelling on the phone deletes the offer, and the computer hears of it', async () => {
  const { pc, mobile } = await toCode();
  await mobile.getByRole('button', { name: 'Cancel' }).click();
  await expect(mobile.getByText('Linking cancelled')).toBeVisible();
  await expect(pc.getByText('Your phone did not approve')).toBeVisible({ timeout: 15_000 });
  await shot(mobile, '16-phone-cancelled');
  await pc.close();
  await mobile.close();
});

test('a code runs out on the computer, and the right code is refused on the phone when it is late', async () => {
  const before = (await log()).length;
  const pc = await computer.newPage();
  await showCode(pc);
  await ahead(pc, 301_000);
  await expect(pc.getByText('This code ran out')).toBeVisible({ timeout: 20_000 });
  await shot(pc, '09b-computer-expired');
  await pc.close();

  const { pc: other, mobile, code } = await toCode();
  await ahead(mobile, 181_000);
  await mobile.getByLabel('Code on the computer').fill(code);
  await mobile.getByRole('button', { name: 'Link this computer' }).click();
  await expect(mobile.getByText('The code ran out')).toBeVisible();
  await shot(mobile, '17-phone-expired');
  expect(await log()).toHaveLength(before);
  await other.close();
  await mobile.close();
});

test('a link the phone’s own camera opened waits for the person, and is not in the address after', async () => {
  const pc = await computer.newPage();
  await showCode(pc);
  const seen = await picture(pc);
  const page = await phone.newPage();
  const offers: string[] = [];
  page.on('request', (r) => r.url().includes('/v1/offers') && offers.push(r.url()));
  await page.goto(decodeQR({ width: seen.size, height: seen.size, data: seen.data }));
  await expect(page.getByText('Link a computer?')).toBeVisible();
  await expect(page.getByText('ANOTHER computer')).toBeVisible();
  expect(page.url()).toBe(`${SITE}/d`);
  await shot(page, '11-phone-opened-by-camera-app');
  await page.waitForTimeout(500);
  expect(offers).toEqual([]);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('input')).toHaveCount(0);
  await pc.close();
  await page.close();
});

test('a phone with no identity cannot approve', async ({ browser }) => {
  const context = await browser.newContext({ viewport: PHONE });
  const page = await context.newPage();
  await page.goto(`${SITE}/d`);
  await expect(page.getByText('No identity on this device')).toBeVisible();
  await shot(page, '18-phone-no-identity');
  await context.close();
});

test('the scan page shows the camera, waits, and says what to do when the camera is blocked', async () => {
  test.skip(test.info().project.name !== 'chromium', 'only Chromium has a camera to test with');
  showCamera({ size: 720, data: new Uint8ClampedArray(720 * 720 * 4).fill(200) });
  const page = await phone.newPage();
  await page.goto(`${SITE}/d`);
  await page.getByRole('button', { name: 'Scan the code' }).click();
  const video = page.locator('video');
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0);
  await shot(page, '10a-phone-camera');
  const track = await video.evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getTracks()[0]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await track.evaluate((t) => t.readyState), 'the camera is off after Cancel').toBe('ended');

  await phone.clearPermissions();
  await page.getByRole('button', { name: 'Scan the code' }).click();
  await expect(page.getByText('The camera is blocked')).toBeVisible();
  await shot(page, '10b-phone-camera-blocked');
  await phone.grantPermissions(['camera']);
  await page.close();
});

test('a linked browser can unlink itself, and a page with the master key needs no link', async () => {
  await link();
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/link`);
  await pc.getByRole('button', { name: 'Unlink' }).click();
  await expect(pc.getByText('This browser is unlinked')).toBeVisible();
  await shot(pc, '08a-computer-unlinked');
  await pc.reload();
  await expect(pc.locator('img.qr')).toBeVisible();
  await pc.getByRole('button', { name: 'Cancel' }).click();
  await expect(pc.getByText('Linking cancelled')).toBeVisible();
  await shot(pc, '09c-computer-cancelled');
  await pc.close();

  const page = await phone.newPage();
  await page.goto(`${SITE}/link`);
  await expect(page.getByText('Your identity is here')).toBeVisible();
  await shot(page, '19-link-page-with-master-key');
  await page.close();
});
