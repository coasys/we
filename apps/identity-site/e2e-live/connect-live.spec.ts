/**
 * The Connect flow against the real thing: a real identity-store, a real multi-user host executor,
 * the person's own executor with its custody channel, a holder acting as their desktop, the built
 * Connect site and the built web app, each on a local origin. The only stand-in is the registry,
 * a static answer in the real format (see `stack.ts`).
 *
 * The tests run one after the other and build on each other: the first makes the person, the
 * second links the browser, and so on. A failure in one fails the ones after it.
 */
import type { Server } from 'node:http';
import path from 'node:path';

import { Ad4mClient } from '@coasys/ad4m';
import { type Browser, type BrowserContext, expect, type Frame, type Page, test } from '@playwright/test';

import {
  APP_ORIGIN,
  appListener,
  buildSite,
  type Executor,
  Holder,
  registryListener,
  ROOT,
  SITE,
  siteServer,
  sleep,
  startExecutor,
  startStore,
  type Store,
  until,
  within,
} from './stack.ts';

test.describe.configure({ mode: 'serial' });

const HOST_NAME = 'Test Host';
const CUSTODY = crypto.randomUUID();

let store: Store;
let desktop: Executor;
let host: Executor;
let holder: Holder;
let servers: Server[] = [];
let keepalive: NodeJS.Timeout | undefined;
let context: BrowserContext;
let page: Page;

let did: string;
let browserKeyId: string;
/** The session token the app holds for the host, read off its socket: never stored by the app. */
let token: string;
const sockets: string[] = [];
/** The tokens whose socket the host has closed on the app. */
const closed = new Set<string>();

/**
 * The Connect frame. Connect mounts its iframe in a closed shadow root, which no selector reaches,
 * so the frame comes from the page's frame tree, by the site's address.
 */
const frame = (): Promise<Frame> =>
  until('the Connect frame', () => page.frames().find((f) => f.url().startsWith(SITE)));

/** What the host says to a person it does not know yet or no longer: the two words of the refusal. */
const refused = (error: unknown) => String((error as Error).message ?? error);

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  test.setTimeout(10 * 60_000);
  store = await startStore();
  desktop = await startExecutor({ store, custodyCredential: CUSTODY });
  host = await startExecutor({ store, multiUser: true });
  buildSite(store, 'dist-e2e-live');
  servers = [
    await registryListener(),
    await siteServer(path.join(ROOT, 'apps', 'identity-site', 'dist-e2e-live')),
    await appListener(path.join(ROOT, 'apps', 'we-web', 'dist')),
  ];
  await host.admin.host.setPolicy({ signup: 'by_invite', displayName: HOST_NAME } as never);
  holder = new Holder();
  context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  page = await context.newPage();
  page.on('websocket', (socket) => {
    sockets.push(socket.url());
    socket.on('close', () => closed.add(socket.url()));
  });
});

// A failed step keeps what the executors said: the browser's trace does not hold it.
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  for (const [name, executor] of [
    ['host', host],
    ['desktop', desktop],
  ] as const) {
    if (executor) await testInfo.attach(`${name} executor output`, { body: executor.log(), contentType: 'text/plain' });
  }
});

test.afterAll(async () => {
  clearInterval(keepalive);
  await context?.close().catch(() => {});
  await holder?.stop().catch(() => {});
  for (const server of servers) server.close();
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

test('"Link this browser", the holder accepts it, the picker lists the host and the app opens signed in', async () => {
  await page.goto(APP_ORIGIN);
  await page.getByText('Link this browser').first().click();
  await (await frame()).getByText('Link this browser').first().waitFor({ timeout: 60_000 });

  const html = await (await frame()).locator('body').innerHTML();
  const device = html.match(/coasys:device:1:[A-Za-z0-9_\-.]+/)?.[0];
  expect(device, 'the frame shows the device link').toBeTruthy();

  await holder.send({ cmd: 'scan', did, store: store.url, device });
  await holder.send({ cmd: 'waitClaim' });
  // The match code both sides show: the browser's frame has it, the holder confirms it.
  await expect((await frame()).getByText('Compare this code')).toBeVisible({ timeout: 60_000 });
  const confirmed = await holder.send<{ keyId: string }>({
    cmd: 'confirm',
    name: 'This browser',
    kind: 'browser',
    keepMaster: false,
  });
  browserKeyId = confirmed.keyId;

  await expect((await frame()).getByText('Choose where your Coasys is')).toBeVisible({ timeout: 60_000 });
  const entry = (await frame()).getByRole('button', { name: `${HOST_NAME} · Community host` });
  await expect(entry).toBeVisible();
  await entry.click();

  // Signed in: the app has a session with the host, and asks for a name.
  await expect(page.getByText('What should we call you?')).toBeVisible({ timeout: 60_000 });
  const socket = await until('the app to open its socket to the host', () =>
    sockets.find((url) => url.includes('token=')),
  );
  expect(socket.startsWith(`ws://127.0.0.1:${host.port}`)).toBe(true);
  token = new URL(socket).searchParams.get('token')!;
  expect(token.length).toBeGreaterThan(20);
  // The token is the host's own session for this person (their tenant on the host).
  expect((await new Ad4mClient(host.url, token).agent.me()).did).toMatch(/^did:/);
});

test('after a reload Connect goes straight to the host list and no token is stored', async () => {
  await page.reload();
  // The browser's key is in the frame's own vault: no code to scan again.
  await expect((await frame()).getByText('Choose where your Coasys is')).toBeVisible({ timeout: 60_000 });
  await expect((await frame()).getByRole('button', { name: `${HOST_NAME} · Community host` })).toBeVisible();

  const stored = await page.evaluate(async () => {
    const out: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    for (const { name } of (await indexedDB.databases?.()) ?? []) {
      if (!name) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      for (const storeName of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const all = db.transaction(storeName).objectStore(storeName).getAll();
          all.onsuccess = () => resolve(all.result);
          all.onerror = () => reject(all.error);
        });
        out.push(JSON.stringify(rows));
      }
      db.close();
    }
    return out.join('\n');
  });
  expect(stored).not.toContain(token);
  expect(stored.toLowerCase()).not.toContain('"token"');

  // And the sign-in that follows is the same: the host's name, one tap.
  await (await frame()).getByRole('button', { name: `${HOST_NAME} · Community host` }).click();
  await expect(page.getByText('What should we call you?')).toBeVisible({ timeout: 60_000 });
  const latest = [...sockets].reverse().find((url) => url.includes('token='))!;
  token = new URL(latest).searchParams.get('token')!;
});

test('the web session has no operator role', async () => {
  await page.getByText('Not now').first().click();
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await expect(page.getByText('Edit profile').first()).toBeVisible();
  await expect(page.getByText('Sign-ups')).toHaveCount(0);
  await expect(page.getByText('People', { exact: true })).toHaveCount(0);

  // The host's own refusal, not only a hidden control: an operator call with the session's token.
  const session = new Ad4mClient(host.url, token);
  const error = await session.host.tenants().then(
    () => undefined,
    (e: unknown) => refused(e),
  );
  expect(error, 'the host refuses an operator call on a person session').toMatch(/Admin credential required/);
});

test('removing the browser device ends the session', async () => {
  test.setTimeout(5 * 60_000);
  const session = () => new Ad4mClient(host.url, token);
  expect((await session().agent.me()).did).toMatch(/^did:/);

  const revoked = await holder.send({ cmd: 'revoke', did, keyIds: [browserKeyId] });
  expect(revoked).toBeTruthy();

  // A host rereads the person's log after a minute at most when the person next comes to it (and
  // every five minutes on its own); the person's desktop signing in is that next time.
  await sleep(65_000);
  const challenge = await host.admin.agent.sessionChallenge();
  const proof = await desktop.admin.agent.signSessionStatement({
    v: 1,
    purpose: 'login',
    executor: challenge.executor,
    audience: host.url,
    challenge: challenge.challenge,
    client: { kind: 'native' },
    issuedAt: Math.floor(Date.now() / 1000),
  } as never);
  const login = await host.admin.agent.loginWithKey(
    proof as never,
    {
      appName: 'desktop',
      appDesc: 'desktop',
      appDomain: 'coasys.org',
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    } as never,
  );
  expect(login.token).toBeTruthy();

  const ended = await until(
    'the host to refuse the removed browser',
    async () => {
      const client = session();
      try {
        await within(Promise.resolve(client.agent.me()), 5_000, 'agent.me');
        return undefined;
      } catch (error) {
        return refused(error);
      } finally {
        client.close();
      }
    },
    60_000,
  );
  expect(ended).toMatch(/Unauthorized/);

  // The app notices: the host closes the socket it held with that session.
  const mine = [...sockets].reverse().find((url) => url.includes('token='))!;
  await until('the app to lose its connection to the host', () => closed.has(mine), 30_000);

  // And nothing signs it back in: the next visit is signed out. Its key is gone from the person's
  // record, so the store refuses it and Connect says so, instead of offering the host list.
  await page.reload();
  await expect(page.getByText('Could not reach your data')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Connect refused: store answered 403')).toBeVisible();
  await expect(page.getByText('What should we call you?')).toHaveCount(0);
});

test('adding a host by address with an email is refused on an invite-only host', async ({ browser }) => {
  const fresh = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  const other = await fresh.newPage();
  try {
    await other.goto(APP_ORIGIN);
    await other.getByLabel('Host address').first().fill(host.url);
    await other.getByRole('button', { name: 'Add host' }).first().click();
    // The host's own sign-in page is the app's, not Connect's: an email, then the account's password.
    await other.getByLabel(/email/i).first().fill('someone@example.com');
    await other
      .getByRole('button', { name: /create|continue|next/i })
      .first()
      .click();
    const password = other.locator('input[type="password"]');
    await password.nth(0).fill('correct horse battery');
    await password.nth(1).fill('correct horse battery');
    await other
      .getByRole('button', { name: /create account|create/i })
      .first()
      .click();
    await expect(other.getByText(/signups-closed/)).toBeVisible({
      timeout: 30_000,
    });
  } finally {
    await fresh.close();
  }
});
