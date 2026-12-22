/**
 * "Link this browser" with a phone and a computer, each a browser of its own: the built site, a real
 * identity-store and a real host. In Chromium the phone reads the QR code with its camera: the picture of
 * the computer's screen is the camera's input. Elsewhere the phone opens the code's link, as its own
 * camera app does.
 */
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createLog, masterWords } from '@coasys/identity-wasm';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import decodeQR from 'qr/decode.js';

import { loadWasm } from '../tests/wasm.ts';
import { buildSite, DESKTOP, openConnect, phoneOptions, picture, redeem, shot, typeWords } from './pages.ts';
import { type Program, startHost, startStore } from './programs.ts';
import { APP_ORIGIN, embedder, listen, PORTS, SITE, siteListener } from './servers.ts';

const { AD4M_IDENTITY_STORE, AD4M_EXECUTOR } = process.env;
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
  phone = await phoneBrowser.newContext({
    ...phoneOptions(),
    ...(chromium ? { permissions: ['camera'] } : {}),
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
  await typeWords(page, masterWords(entropy));
  await page.getByRole('button', { name: 'I still have it: keep both' }).click();
  await expect(page.getByText('Welcome back')).toBeVisible();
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
    await expect(page.getByText('on web pages only')).toBeVisible();
    await shot(page, '31-phone-add-computer');
    await page.getByRole('button', { name: 'Scan the code' }).click();
  } else {
    await page.goto(decodeQR({ width: seen.size, height: seen.size, data: seen.data }));
    await page.getByRole('button', { name: 'Yes, it’s in front of me' }).click();
  }
  await expect(page.getByText('Look at the computer')).toBeVisible({ timeout: 30_000 });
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

/** On the phone's own page: removes every linked computer. */
async function removeComputers(): Promise<void> {
  const page = await phone.newPage();
  await page.goto(`${SITE}/me`);
  await expect(page.getByRole('heading', { name: 'These count as you' })).toBeVisible({ timeout: 20_000 });
  const entry = page.getByRole('button', { name: /(Chrome|Firefox|Safari) on (Linux|macOS|Windows)/ });
  while (await entry.count()) {
    await entry.first().click();
    await page.getByRole('button', { name: 'Remove it' }).click();
    await expect(page.getByText('no longer counts as you')).toBeVisible({ timeout: 20_000 });
  }
  await page.close();
}

/** Links the computer, whatever state it was in. */
async function link(): Promise<void> {
  const { pc, mobile, code } = await toCode();
  await mobile.getByLabel('Code on the computer').fill(code);
  await mobile.getByRole('button', { name: 'Add this computer' }).click();
  await expect(mobile.getByText('Computer added')).toBeVisible();
  await expect(pc.getByText('This computer is linked')).toBeVisible();
  // The log marks the key as a browser's: a host takes no native login from it.
  expect((await log()).at(-1)).toMatchObject({ op: 'add', add: [{ kind: 'browser' }] });
  await pc.close();
  await mobile.close();
}

test('an app on a computer that is not linked: the computer is linked in the app’s window, which then goes on', async () => {
  const connect = await openConnect(computer);
  await expect(connect.popup.locator('img.qr')).toBeVisible();
  await expect(connect.popup.locator('.from')).toContainText(APP_ORIGIN);
  await shot(connect.popup, '21-app-on-a-computer');
  const mobile = await scan(connect.popup);
  await connect.popup.getByRole('button', { name: 'Yes, it is mine' }).click();
  await mobile.getByLabel('Code on the computer').fill(await codeOn(connect.popup));
  await mobile.getByRole('button', { name: 'Add this computer' }).click();
  await expect(mobile.getByText('Computer added')).toBeVisible();
  await expect(connect.popup.getByRole('heading', { name: 'Sign in to Coasys?' })).toBeVisible({ timeout: 20_000 });
  await connect.close();
  await mobile.close();
});

test('a person’s own page leads to the scan page, on the phone and not on the computer', async () => {
  const page = await phone.newPage();
  await page.goto(`${SITE}/`);
  await page.waitForURL(`${SITE}/me/`);
  await page.getByRole('link', { name: 'Add a computer' }).click();
  await expect(page.getByText('ANOTHER computer')).toBeVisible();
  await page.close();

  // A linked computer has the same page, which only reads.
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/`);
  await pc.waitForURL(`${SITE}/me/`);
  await expect(pc.getByText('This computer', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(pc.getByRole('link', { name: 'Add a computer' })).toHaveCount(0);
  await expect(pc.getByText('To add or remove a device, use your phone.')).toBeVisible();
  await shot(pc, '41-my-id-on-a-computer');
  await pc.getByRole('button', { name: 'This computer' }).click();
  await shot(pc, '47-unlink-computer');
  await pc.getByRole('button', { name: 'Unlink it' }).click();
  await expect(pc.getByText('This computer is unlinked')).toBeVisible();
  await pc.close();
  // The phone takes the key that is erased there off the list.
  await removeComputers();
});

test('a new host needs the phone: the linked computer says so, and signs in once the phone has', async () => {
  await link();
  const before = (await log()).length;
  const early = await openConnect(computer);
  await expect(early.popup.getByText('You have no host yet')).toBeVisible();
  await early.type(host.url);
  const refused = await early.connect();
  expect(refused.type).toBe('denied');
  expect(refused.reason).toBe('host-unknown');
  expect(refused.said).toContain('Sign in to it once on your phone');
  expect(await log()).toHaveLength(before);
  await shot(early.popup, '24-sign-in-computer-new-host');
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
  await expect(page.getByText('This computer is linked')).toBeVisible();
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
  await removeComputers();
  expect((await log()).at(-1)!.op).toBe('revoke');

  const removed = await openConnect(computer);
  await expect(removed.popup.getByText('removed from your ID')).toBeVisible({ timeout: 20_000 });
  await expect(removed.popup.getByRole('button', { name: 'Link this computer' })).toBeVisible();
  await shot(removed.popup, '28-computer-removed');
  await removed.close();
});

test('every screen of a link, both sides', async () => {
  const pc = await computer.newPage();
  await showCode(pc);
  await shot(pc, '22-link-computer-code');
  const mobile = await scan(pc);
  await expect(pc.getByText('Is this your ID?')).toBeVisible();
  // Both screens name the same identity, whole.
  expect(await pc.locator('.identity').textContent()).toBe(await mobile.locator('.identity').textContent());
  expect((await pc.locator('.identity').textContent())!.replaceAll(' ', '')).toBe(scid);
  await shot(pc, '23-link-is-this-your-id');
  await shot(mobile, '33-phone-look-at-computer');
  await pc.getByRole('button', { name: 'Yes, it is mine' }).click();
  await expect(mobile.getByLabel('Code on the computer')).toBeVisible();
  await expect(pc.locator('.match')).toBeVisible();
  await shot(pc, '25-link-match-code');
  await expect(mobile.getByText('on web pages only')).toBeVisible();
  await shot(mobile, '34-phone-type-code');
  expect(await mobile.locator('main').textContent()).not.toContain(await codeOn(pc));
  await mobile.getByLabel('Code on the computer').fill(await codeOn(pc));
  await mobile.getByRole('button', { name: 'Add this computer' }).click();
  await expect(mobile.getByText('Computer added')).toBeVisible();
  await expect(pc.getByText('This computer is linked')).toBeVisible();
  await shot(mobile, '35-phone-computer-added');
  await shot(pc, '26-computer-linked');
  await mobile.close();

  // A link has no end date: a year with no use changes nothing.
  await ahead(pc, YEAR);
  await pc.reload();
  await expect(pc.getByText('This computer is linked')).toBeVisible();
  // The next tests start from a computer that is not linked.
  await pc.getByRole('button', { name: 'Unlink this computer' }).click();
  await expect(pc.getByText('This computer is unlinked')).toBeVisible();
  await pc.close();
});

test('a wrong code links nothing and cannot be tried again', async () => {
  const before = (await log()).length;
  const { pc, mobile, code } = await toCode();
  await mobile.getByLabel('Code on the computer').fill(code === 'AAA AAA' ? 'BBB BBB' : 'AAA AAA');
  await mobile.getByRole('button', { name: 'Add this computer' }).click();
  await expect(mobile.getByText('That was not the code on the computer')).toBeVisible();
  await expect(mobile.locator('input')).toHaveCount(0);
  await expect(pc.getByText('Your phone did not approve')).toBeVisible({ timeout: 15_000 });
  await shot(mobile, '36-phone-wrong-code');
  await shot(pc, '27a-computer-refused');
  expect(await log()).toHaveLength(before);
  await pc.close();
  await mobile.close();
});

test('cancelling on the phone deletes the offer, and the computer hears of it', async () => {
  const { pc, mobile } = await toCode();
  await mobile.getByRole('button', { name: 'Cancel' }).click();
  await expect(mobile.getByText('Linking cancelled')).toBeVisible();
  await expect(pc.getByText('Your phone did not approve')).toBeVisible({ timeout: 15_000 });
  await shot(mobile, '37-phone-cancelled');
  await pc.close();
  await mobile.close();
});

test('a code runs out on the computer, and the right code is refused on the phone when it is late', async () => {
  const before = (await log()).length;
  const pc = await computer.newPage();
  await showCode(pc);
  await ahead(pc, 301_000);
  await expect(pc.getByText('This code ran out')).toBeVisible({ timeout: 20_000 });
  await shot(pc, '27b-computer-code-ran-out');
  await pc.close();

  const { pc: other, mobile, code } = await toCode();
  await ahead(mobile, 181_000);
  await mobile.getByLabel('Code on the computer').fill(code);
  await mobile.getByRole('button', { name: 'Add this computer' }).click();
  await expect(mobile.getByText('The code ran out')).toBeVisible();
  await shot(mobile, '38-phone-code-ran-out');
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
  await expect(page.getByText('Is the computer in front of you?')).toBeVisible();
  await expect(page.getByText('ANOTHER computer')).toBeVisible();
  expect(page.url()).toBe(`${SITE}/d/`);
  await shot(page, '32-phone-opened-by-camera-app');
  await page.waitForTimeout(500);
  expect(offers).toEqual([]);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.locator('input')).toHaveCount(0);
  await pc.close();
  await page.close();
});

test('a phone with no identity cannot approve', async ({ browser }) => {
  const context = await browser.newContext(phoneOptions());
  const page = await context.newPage();
  await page.goto(`${SITE}/d`);
  await expect(page.getByText('First you need an ID')).toBeVisible();
  await shot(page, '30-phone-no-id-yet');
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
  await shot(page, '31a-phone-camera');
  const track = await video.evaluateHandle((v: HTMLVideoElement) => (v.srcObject as MediaStream).getTracks()[0]);
  await page.getByRole('button', { name: 'Cancel' }).click();
  expect(await track.evaluate((t) => t.readyState), 'the camera is off after Cancel').toBe('ended');

  await phone.clearPermissions();
  await page.getByRole('button', { name: 'Scan the code' }).click();
  await expect(page.getByText('The camera is blocked')).toBeVisible();
  await shot(page, '31b-phone-camera-blocked');
  await phone.grantPermissions(['camera']);
  await page.close();
});

test('a linked browser can unlink itself, and a page with the master key needs no link', async () => {
  await link();
  const pc = await computer.newPage();
  await pc.goto(`${SITE}/link`);
  await pc.getByRole('button', { name: 'Unlink this computer' }).click();
  await expect(pc.getByText('This computer is unlinked')).toBeVisible();
  await shot(pc, '27c-computer-unlinked');
  await pc.reload();
  await expect(pc.locator('img.qr')).toBeVisible();
  await pc.getByRole('button', { name: 'Cancel' }).click();
  await expect(pc.getByText('Linking cancelled')).toBeVisible();
  await shot(pc, '27d-computer-cancelled');
  await pc.close();

  const page = await phone.newPage();
  await page.goto(`${SITE}/link`);
  await expect(page.getByText('Your ID is already here')).toBeVisible();
  await shot(page, '39-link-page-on-the-phone');
  await page.close();
});
