/**
 * The in-page sign-in against the real thing: a real identity-store, a real multi-user host, the
 * person's own executor with its custody channel, a holder acting as their desktop, and the web app
 * under Vite built for that store. Nothing under test is faked (`stack.ts`).
 *
 * The tests run one after the other and build on each other: the first makes the person, the
 * second links the browser, and so on. A failure in one fails the ones after it.
 */
import { Ad4mClient } from '@coasys/ad4m';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';

import {
  type App,
  appPort,
  type Executor,
  Holder,
  startApp,
  startExecutor,
  startStore,
  type Store,
  until,
} from './stack.ts';

test.describe.configure({ mode: 'serial' });

const HOST_NAME = 'Test Host';
const CUSTODY = crypto.randomUUID();

let store: Store;
let desktop: Executor;
let host: Executor;
let holder: Holder;
let app: App;
let keepalive: NodeJS.Timeout | undefined;
let context: BrowserContext;
let page: Page;

let did: string;
/** The session tokens the app presents to the host, read off its sockets: the page's own sign-in. */
const sockets: string[] = [];

/** The sockets to the host that carry a session token, newest last. */
const hostTokens = () =>
  sockets
    .filter((url) => url.startsWith(`ws://127.0.0.1:${host.port}`) && url.includes('token='))
    .map((url) => new URL(url).searchParams.get('token')!);

function watchSockets(target: Page) {
  target.on('websocket', (socket) => sockets.push(socket.url()));
}

/** The start screen's row for signing in from this browser. */
const thisBrowser = (target: Page) => target.getByRole('button', { name: /This browser/ });

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(10 * 60_000);
  const port = await appPort();
  store = await startStore(`http://localhost:${port}`);
  desktop = await startExecutor({ store, custodyCredential: CUSTODY });
  host = await startExecutor({ store, multiUser: true });
  app = await startApp(port, store);
  await host.admin.host.setPolicy({ signup: 'by_invite', displayName: HOST_NAME } as never);
  holder = new Holder();
  context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  page = await context.newPage();
  watchSockets(page);
});

// A failed step keeps what the processes said: the browser's trace does not hold it.
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  // What the person was looking at: the words on the page and a picture of it.
  if (page && !page.isClosed()) {
    await testInfo.attach('page text', {
      body: await page
        .locator('body')
        .innerText()
        .catch(() => ''),
      contentType: 'text/plain',
    });
    await testInfo.attach('page', {
      body: await page.screenshot().catch(() => Buffer.alloc(0)),
      contentType: 'image/png',
    });
  }
  const logs: [string, string | undefined][] = [
    ['host executor output', host?.log()],
    ['desktop executor output', desktop?.log()],
    ['identity store output', store?.log()],
    ['web app output', app?.log()],
    ['holder stderr', holder?.stderr.join('')],
  ];
  for (const [name, body] of logs) {
    if (body) await testInfo.attach(name, { body, contentType: 'text/plain' });
  }
});

test.afterAll(async () => {
  clearInterval(keepalive);
  await context?.close().catch(() => {});
  await holder?.stop().catch(() => {});
  await app?.stop().catch(() => {});
  await host?.stop().catch(() => {});
  await desktop?.stop().catch(() => {});
  await store?.stop().catch(() => {});
});

test('the holder joins the host by invite', async () => {
  await holder.send({ cmd: 'connect', url: desktop.url, token: CUSTODY, custody: true });
  did = (await holder.send<{ did: string }>({ cmd: 'create' })).did;
  // The custody channel closes after a minute of silence; the person's desktop keeps it busy.
  keepalive = setInterval(() => void holder.send({ cmd: 'record', did }).catch(() => {}), 10_000);

  const invite = await host.admin.host.createInvite(1, 'test');
  const opened = await holder.send<{ offerString: string }>({ cmd: 'open', did, store: store.url });
  const joined = await host.admin.host.join(did, opened.offerString, invite.secret);
  await holder.send({ cmd: 'waitClaim' });
  // The host's own device: it runs an executor, and says where (the holder's `address` field).
  await holder.send({ cmd: 'confirm', name: HOST_NAME, kind: 'community-host', address: host.url, keepMaster: false });
  await until(
    'the host to take the person in',
    async () => (await host.admin.host.joinStatus(joined.joinHandle)).state === 'active',
  );
});

test('"This browser" is linked by the holder, the match codes agree, the person picks the host and is signed in', async () => {
  await page.goto(app.origin);
  await thisBrowser(page).click();

  // The link dialog shows the device string to scan.
  const dialog = page.locator('[data-we-connect]');
  const code = dialog.locator('code');
  await expect(code).toBeVisible({ timeout: 60_000 });
  const device = (await code.textContent())?.trim();
  expect(device, 'the dialog shows the device string').toMatch(/^coasys:device:1:[A-Za-z0-9_\-.]+$/);

  await holder.send({ cmd: 'scan', did, store: store.url, device });
  const claim = await holder.send<{ matchCode: string }>({ cmd: 'waitClaim' });
  expect(claim.matchCode, 'the holder computes a match code').toBeTruthy();

  // The code both sides show: the page's dialog has the same one the holder computed.
  const match = page.locator('[data-we-match]');
  await expect(match).toBeVisible({ timeout: 60_000 });
  const shown = (await match.textContent())!;
  const squash = (text: string) => text.replace(/\s+/g, '');
  expect(squash(shown)).toBe(squash(String(claim.matchCode)));
  await holder.send({ cmd: 'confirm', name: 'This browser', kind: 'browser', keepMaster: false });

  // The devices of the person: the host is listed by its name, and picking it signs in to it.
  const entry = page.locator('[data-we-device]', { hasText: HOST_NAME });
  await expect(entry).toBeVisible({ timeout: 60_000 });
  await entry.click();

  // Signed in: the app has a session with the host, and asks for a name.
  await expect(page.getByText('What should we call you?')).toBeVisible({ timeout: 60_000 });
  const token = (await until('the app to open its socket to the host', () => hostTokens().at(-1))) as string;
  expect(token.length).toBeGreaterThan(20);
  // The token is the host's own session for this person (their tenant on the host).
  const session = new Ad4mClient(host.url, token);
  try {
    expect((await session.agent.me()).did).toMatch(/^did:/);
  } finally {
    session.close();
  }
});

test('after a reload the browser signs in to the same device without a prompt', async () => {
  const before = hostTokens().length;
  const prompts: string[] = [];
  await page.exposeFunction('weSawPrompt', (what: string) => prompts.push(what));
  await page.addInitScript(() => {
    // Any link or device dialog, however briefly it is on the page.
    new MutationObserver(() => {
      const found = document.querySelector('[data-we-connect], [data-we-device]');
      if (found) (window as unknown as { weSawPrompt(what: string): void }).weSawPrompt(found.outerHTML.slice(0, 80));
    }).observe(document, { childList: true, subtree: true });
  });
  await page.reload();

  await expect(page.getByText('What should we call you?')).toBeVisible({ timeout: 60_000 });
  await until('a new session with the host', () => hostTokens().length > before);
  expect(prompts, 'no link or device dialog was shown').toEqual([]);
});

test('Cancel on the link dialog returns to the choice with the reason', async ({ browser }) => {
  // Another browser profile: this one has no key linked to the person yet.
  const fresh = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const other = await fresh.newPage();
  try {
    await other.goto(app.origin);
    await thisBrowser(other).click();
    const dialog = other.locator('[data-we-connect]');
    await expect(dialog.locator('code')).toBeVisible({ timeout: 60_000 });
    await dialog.locator('[data-we-cancel]').click();

    await expect(other.getByText('Linking was cancelled')).toBeVisible({ timeout: 30_000 });
    await expect(dialog).toHaveCount(0);
    await expect(thisBrowser(other)).toBeVisible();
  } finally {
    await fresh.close();
  }
});
