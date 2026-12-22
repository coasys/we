/**
 * Signing in to a host through Coasys Connect, against the real thing at every step: the identity store
 * (with vouching on), the identity services that mail the email codes, the identity site that hosts the
 * Connect frame, a multi-user host, a person's own desktop executor with its custody service, a link
 * server, and the web app under Vite. Nothing under test is faked (`stack.ts` names the one stand-in,
 * the Connect registry, and why).
 *
 * The scenarios run one after the other and build on each other: the web-only person makes an identity,
 * is signed in to the host and makes a space; she comes back; a desktop person makes an identity of their
 * own and joins her space; and the refusals. A failure in one fails the ones after it.
 *
 * Every step leaves a full-page screenshot in `e2e-live/screenshots/<scenario>/<nn>-<step>.png` (a
 * gitignored folder) and in the Playwright report.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { Ad4mClient } from '@coasys/ad4m';
import { expect, type Page, test } from '@playwright/test';

import { createSpace, dismissNamePrompt, openSpace } from '../e2e/steps/space.mjs';
import {
  type App,
  appPort,
  checkLinkServer,
  Custody,
  type CustodyScreen,
  deviceKeys,
  type Executor,
  freePort,
  Holder,
  LINK_SERVER,
  readLog,
  scidOf,
  seedWithLinkServer,
  type Served,
  type Services,
  startApp,
  startExecutor,
  startRegistry,
  startServices,
  startSite,
  startStore,
  type Store,
  until,
  VOUCH_STORE_CREDENTIAL,
} from './stack.ts';

const HOST_NAME = 'Test Host';
const SHOTS = path.join(import.meta.dirname, 'screenshots');
/** Addresses on a reserved domain: nothing is mailed, the Worker writes the message to its log. */
const WEB_EMAIL = `web-${crypto.randomUUID().slice(0, 8)}@example.test`;
const DESKTOP_EMAIL = `desktop-${crypto.randomUUID().slice(0, 8)}@example.test`;
const DESKTOP_CUSTODY = crypto.randomUUID();
const PROBE_CUSTODY = crypto.randomUUID();

let services: Services;
let store: Store;
let registry: Served;
let site: Served;
let app: App;
let desktop: Executor;
let host: Executor;
let custody: Custody | undefined;

/** The web person's browser: one context, so what the identity site keeps for her survives a new page. */
let webContext: Awaited<ReturnType<import('@playwright/test').Browser['newContext']>>;
const sockets: string[] = [];

/** What the scenarios hand on. */
const state: {
  desktopDid?: string;
  scid?: string;
  words?: string[];
  devicesAfterFirstSignIn?: number;
  space?: string;
  webMessage?: string;
} = {};

/** The session tokens the app presents to the host, read off its sockets. */
const hostTokens = () =>
  sockets
    .filter((url) => url.startsWith(`ws://127.0.0.1:${host.port}`) && url.includes('token='))
    .map((url) => new URL(url).searchParams.get('token')!);

/** Which scid the frame writes a key log for: read off the store's append route, as the browser sends it. */
const appended: string[] = [];

function watch(page: Page) {
  page.on('websocket', (socket) => sockets.push(socket.url()));
  page.on('request', (request) => {
    const match = request.url().match(/\/v1\/logs\/([^/?]+)\/events/);
    if (request.method() === 'POST' && match && request.url().startsWith(store.url))
      appended.push(decodeURIComponent(match[1]));
  });
}

/** One screenshot per step: a full page, in the scenario's folder and in the report. */
class Shots {
  private n = 0;
  /** The identity site's popup while it is open: its steps are shot with the app's. */
  popup?: Page;
  constructor(private readonly scenario: string) {
    mkdirSync(path.join(SHOTS, scenario), { recursive: true });
  }
  async take(page: Page, step: string) {
    const name = `${String(++this.n).padStart(2, '0')}-${step}`;
    await this.shoot(page, name);
    if (this.popup && !this.popup.isClosed() && this.popup !== page) await this.shoot(this.popup, `${name}-popup`);
  }
  private async shoot(page: Page, name: string) {
    const file = path.join(SHOTS, this.scenario, `${name}.png`);
    const body = await page.screenshot({ fullPage: true, path: file });
    await test.info().attach(`${this.scenario}/${name}`, { body, contentType: 'image/png' });
  }
}

/**
 * The person's click on the app's Connect entry. A browser keeps what the identity site stores for the
 * site that is on top, so the sign-in runs in the site as a window of its own that the app opens
 * (`window.opener`), not in a frame; the one-time code comes back to the app by `postMessage`.
 */
async function openConnect(page: Page, shots: Shots): Promise<Page> {
  const [popup] = await Promise.all([webContext.waitForEvent('page', { timeout: 60_000 }), connectEntry(page).click()]);
  await popup.waitForLoadState('domcontentloaded');
  expect(new URL(popup.url()).origin, 'the sign-in is on the identity site, in a top-level window').toBe(site.origin);
  expect(await popup.evaluate(() => window.opener !== null), 'the app opened it').toBe(true);
  shots.popup = popup;
  return popup;
}

/** Clicks the frame's one "Connect" consent button when it is asked for. */
async function approveIfAsked(surface: Page) {
  const button = surface.getByRole('button', { name: 'Connect', exact: true });
  if (await button.isVisible({ timeout: 3_000 }).catch(() => false)) await button.click();
}

/** The Connect entry on the app's start screen. */
const connectEntry = (page: Page) => page.getByRole('button', { name: /Link this browser|Connect|Sign in/i }).first();

test.beforeAll(async ({ browser }) => {
  test.setTimeout(15 * 60_000);
  const linkServer = await checkLinkServer();
  const [appPortNumber, sitePortNumber, registryPortNumber] = [await appPort(), await freePort(), await freePort()];
  const appOrigin = `http://localhost:${appPortNumber}`;
  services = await startServices();
  registry = await startRegistry(appOrigin, registryPortNumber);
  store = await startStore({ origins: [appOrigin, `http://127.0.0.1:${sitePortNumber}`], services });
  site = await startSite({ port: sitePortNumber, appOrigin, store, services, registry });
  desktop = await startExecutor({ store, custodyCredential: DESKTOP_CUSTODY });
  host = await startExecutor({ store, multiUser: true });
  // Anyone may join this host: the web-only person has no invite.
  await host.admin.host.setPolicy({ signup: 'anyone', displayName: HOST_NAME } as never);
  app = await startApp({
    port: appPortNumber,
    identityOrigin: site.origin,
    registryOrigin: registry.origin,
    storeOrigin: store.url,
    seed: seedWithLinkServer(linkServer),
  });
  webContext = await browser.newContext({ viewport: { width: 1200, height: 900 } });
});

// A failed step keeps what the processes said: the browser's trace does not hold it.
test.afterEach(async ({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  const logs: [string, string | undefined][] = [
    ['host executor output', host?.log()],
    ['desktop executor output', desktop?.log()],
    ['identity store output', store?.log()],
    ['identity services output', services?.log()],
    ['web app output', app?.log()],
    ['custody stderr', custody?.stderr.join('')],
  ];
  for (const [name, body] of logs) {
    if (body) await testInfo.attach(name, { body, contentType: 'text/plain' });
  }
  for (const [index, page] of (webContext?.pages() ?? []).entries()) {
    if (page.isClosed()) continue;
    await testInfo.attach(`page ${index} text`, {
      body: await page
        .locator('body')
        .innerText()
        .catch(() => ''),
      contentType: 'text/plain',
    });
  }
});

test.afterAll(async () => {
  await webContext?.close().catch(() => {});
  await custody?.stop().catch(() => {});
  await app?.stop().catch(() => {});
  await site?.stop().catch(() => {});
  await registry?.stop().catch(() => {});
  await host?.stop().catch(() => {});
  await desktop?.stop().catch(() => {});
  await store?.stop().catch(() => {});
  await services?.stop().catch(() => {});
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// a. A person with no desktop or phone app: the identity is made on the site, in the browser
// ───────────────────────────────────────────────────────────────────────────────────────────────
test.describe('the people, one after the other', () => {
  test.describe.configure({ mode: 'serial' });

  // c1. A person with a desktop app: the custody service makes the identity, with the email step. It
  // needs nothing the web person does, so it runs first and answers for itself.
  test('c1. a desktop person makes an identity through the first run, with the email check', async () => {
    custody = new Custody(desktop, DESKTOP_CUSTODY);
    const made = await custody.createIdentity({
      email: DESKTOP_EMAIL,
      codeFor: (email) => services.codeFor(email),
    });
    expect(made.screens, 'the first run asked for the email and its code').toEqual(
      expect.arrayContaining(['enter-email', 'enter-email-code']),
    );
    expect(made.did).toMatch(/^did:/);
    state.desktopDid = made.did;
    const log = await readLog(store, scidOf(made.did));
    expect(log.vouched, 'the store admitted the desktop identity with a note').toBe(true);
    expect(log.note, 'the log carries the vouching note').toBeTruthy();
  });

  test('a. a web-only person makes an identity on the site, picks the host, and is signed in', async () => {
    const shots = new Shots('a-web-only-person');
    const page = await webContext.newPage();
    watch(page);

    await page.goto(app.origin);
    await shots.take(page, 'app-start');

    const surface = await openConnect(page, shots);
    await expect(surface.getByText(/wants to connect to your Coasys/)).toBeVisible();
    await shots.take(page, 'connect-window');
    await approveIfAsked(surface);

    // Create identity: the site makes the 12 words and shows them.
    await surface.getByRole('button', { name: /create.*identity/i }).click();
    const words = await until('the 12 words to be shown', async () => {
      const found = (await surface.locator('ol li').allInnerTexts()).map((text) =>
        text.replace(/^\s*\d+[.)]?\s*/, '').trim(),
      );
      return found.length === 12 && found.every(Boolean) ? found : undefined;
    });
    expect(new Set(words).size, 'twelve words').toBeGreaterThan(8);
    state.words = words;
    await shots.take(page, 'twelve-words');
    await surface
      .getByRole('button', { name: /written|continue|next/i })
      .first()
      .click();

    // Confirm: the page asks for some of them by position.
    const asked = surface.getByRole('textbox', { name: /word\s*#?\s*\d+/i });
    await expect(asked.first()).toBeVisible();
    for (let i = 0; i < (await asked.count()); i++) {
      const label = (await asked.nth(i).getAttribute('aria-label')) ?? (await asked.nth(i).evaluate((el) => el.id));
      const position = Number(label.match(/(\d+)/)?.[1]);
      await asked.nth(i).fill(words[position - 1]);
    }
    await shots.take(page, 'confirm-words');
    await surface
      .getByRole('button', { name: /confirm|continue|next/i })
      .first()
      .click();

    // The email check: the address, then the code the services mailed (to their log).
    await surface.getByRole('textbox', { name: /email/i }).fill(WEB_EMAIL);
    await shots.take(page, 'email');
    await surface
      .getByRole('button', { name: /send|continue|next/i })
      .first()
      .click();
    const code = await services.codeFor(WEB_EMAIL);
    await surface.getByRole('textbox', { name: /code/i }).fill(code);
    await shots.take(page, 'email-code');
    await surface
      .getByRole('button', { name: /verify|continue|next|confirm/i })
      .first()
      .click();

    // The identity is published: the store admits the new log, with the vouching note.
    const scid = await until('the site to publish the key log', () => appended[0], 60_000);
    state.scid = scid;
    const log = await until('the store to hold the log', () => readLog(store, scid));
    expect(log.vouched, 'the store admitted the log with a vouching note').toBe(true);
    expect(log.note, 'the log carries the note').toBeTruthy();
    const before = deviceKeys(log).length;
    await shots.take(page, 'identity-published');

    // Pick the host on this computer: the site adds a device key the host makes and keeps.
    const address = surface.getByRole('textbox', { name: /host|address/i });
    if (await address.count()) {
      await address.first().fill(host.url);
      await surface
        .getByRole('button', { name: /add|continue|next|connect/i })
        .first()
        .click();
    } else {
      await surface
        .getByRole('button', { name: new RegExp(HOST_NAME) })
        .first()
        .click();
    }
    await shots.take(page, 'host-picked');
    await approveIfAsked(surface);

    // The host's device is in the key log, and the host's executor holds that key.
    const added = await until(
      'a device key of the host in the key log',
      async () => {
        const keys = deviceKeys(await readLog(store, scid));
        return keys.length > before ? keys : undefined;
      },
      120_000,
    );
    state.devicesAfterFirstSignIn = added.length;

    // Back in the app, signed in: its socket carries a session token for the host.
    const token = await until('the app to open its socket to the host', () => hostTokens().at(-1), 120_000);
    expect(token.length).toBeGreaterThan(20);
    const session = new Ad4mClient(host.url, token);
    try {
      expect((await session.agent.me()).did).toMatch(/^did:/);
      const mine = (await session.identity.devices()).find((d: { thisDevice: boolean }) => d.thisDevice);
      expect(mine, "the session's tenant has a device key").toBeTruthy();
      expect(
        added.map((k) => k.sign),
        "the host's device key is one the key log lists",
      ).toContain(mine!.sign);
      await shots.take(page, 'signed-in');

      // A space and a message, through the screen.
      await dismissNamePrompt(page, 'Web Person');
      state.space = await createSpace(page, { client: session }, 'Allotment');
      state.webMessage = `hello from the web ${crypto.randomUUID().slice(0, 6)}`;
      await shots.take(page, 'space-created');
      const box = page.getByPlaceholder('Write a message…').first();
      await box.fill(state.webMessage);
      await box.press('Enter');
      await expect(page.getByText(state.webMessage).first()).toBeVisible({ timeout: 60_000 });
      await shots.take(page, 'message-posted');
    } finally {
      session.close();
    }
    // The window has done its part: it closed itself, and the app is the person's only page.
    await until('the identity site window to close', () => surface.isClosed() || undefined, 60_000);
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // b. Coming back to the site: the sealed master key signs in again
  // ───────────────────────────────────────────────────────────────────────────────────────────────
  test('b. the returning web person signs in again with no new device', async () => {
    const shots = new Shots('b-returning-web-person');
    const tokens = hostTokens().length;
    const page = await webContext.newPage();
    watch(page);
    await page.goto(app.origin);
    await shots.take(page, 'app-start');

    const surface = await openConnect(page, shots);
    await shots.take(page, 'connect-window');
    await approveIfAsked(surface);
    await expect(surface.getByRole('button', { name: /create.*identity/i })).toHaveCount(0);

    await until('a new session with the host', () => hostTokens().length > tokens, 120_000);
    await expect(page.getByText(/What should we call you\?|Feed/).first()).toBeVisible({ timeout: 60_000 });
    await until('the identity site window to close', () => surface.isClosed() || undefined, 60_000);
    await shots.take(page, 'signed-in-again');
    expect(deviceKeys(await readLog(store, state.scid!)).length, 'no device was added').toBe(
      state.devicesAfterFirstSignIn,
    );
  });

  // ───────────────────────────────────────────────────────────────────────────────────────────────
  // c. A person with a desktop app: the custody service makes the identity, with the email step
  // ───────────────────────────────────────────────────────────────────────────────────────────────
  test('c2. the desktop person joins the space, and they see each other', async () => {
    const shots = new Shots('c-desktop-person-space');
    expect(state.desktopDid, 'the desktop person made an identity (c1)').toBeTruthy();

    // The desktop person opens the app on their own executor and joins the web person's space.
    // The app takes a session an embedding host hands it, as the desktop shell does (`__WE_AD4M_SESSION`).
    const desk = await webContext.browser()!.newContext({ viewport: { width: 1200, height: 900 } });
    await desk.addInitScript(
      ([url, token]) => {
        (window as unknown as { __WE_AD4M_SESSION: unknown }).__WE_AD4M_SESSION = { url, token };
      },
      [desktop.url, desktop.adminCredential],
    );
    try {
      const page = await desk.newPage();
      await desktop.admin.neighbourhood.joinFromUrl(state.space!);
      await openSpace(page, app, state.space!);
      await shots.take(page, 'space-opened');
      await expect(page.getByText(state.webMessage!).first()).toBeVisible({ timeout: 120_000 });
      await shots.take(page, 'sees-the-web-message');

      const deskMessage = `hello from the desktop ${crypto.randomUUID().slice(0, 6)}`;
      const box = page.getByPlaceholder('Write a message…').first();
      await box.fill(deskMessage);
      await box.press('Enter');
      await expect(page.getByText(deskMessage).first()).toBeVisible({ timeout: 60_000 });
      await shots.take(page, 'message-posted');

      // And the web person, still in her own page, sees it.
      const web = webContext.pages().find((p) => p.url().startsWith(app.origin))!;
      await expect(web.getByText(deskMessage).first()).toBeVisible({ timeout: 120_000 });
      await shots.take(web, 'web-person-sees-the-desktop-message');
    } finally {
      await desk.close();
    }
  });
});

// ───────────────────────────────────────────────────────────────────────────────────────────────
// d. What is refused
// ───────────────────────────────────────────────────────────────────────────────────────────────
test.describe('d. refusals', () => {
  // Each refusal is its own claim: one red says nothing of the others, so they run whatever came before.
  test.describe.configure({ mode: 'default' });

  test('the store refuses a new key log with no vouching token', async () => {
    // A third executor, for the test holder: the identity client that publishes with no email check.
    const probe = await startExecutor({ store, custodyCredential: PROBE_CUSTODY });
    const holder = new Holder();
    try {
      await holder.send({ cmd: 'connect', url: probe.url, token: PROBE_CUSTODY, custody: true });
      await expect(holder.send({ cmd: 'create' })).rejects.toThrow(/vouch-required|403/);
    } finally {
      await holder.stop().catch(() => {});
      await probe.stop().catch(() => {});
    }
    // And on the store's own route, with the answer's name: no events, no token.
    const response = await fetch(`${store.url}/v1/logs/zNotALog/events`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ events: [] }),
    });
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  test('the host refuses user.create and user.login: the email and password RPC is gone', async () => {
    const anonymous = new Ad4mClient(host.url);
    try {
      await expect(anonymous.agent.createUser('someone@example.test', 'a-password-1234')).rejects.toThrow();
      await expect(anonymous.agent.loginUser('someone@example.test', 'a-password-1234')).rejects.toThrow();
    } finally {
      anonymous.close();
    }
  });

  test('a native login statement signed by the master key is refused by the host', async () => {
    // The statement is `client: native`, signed by the identity's master key rather than a device key:
    // only a device key logs in. Deriving the master key from the 12 words and signing needs functions
    // that `@coasys/identity-wasm` does not export yet, so this step is red until it does.
    const wasm = await import('@coasys/identity-wasm');
    const have = Object.keys(wasm).sort();
    const needed = ['masterFromWords', 'signKeyStatement'].filter((name) => !have.includes(name));
    expect(
      needed,
      `@coasys/identity-wasm lacks the exports that derive the master key from the words and sign a statement (it has: ${have.join(', ')})`,
    ).toEqual([]);
    const anonymous = new Ad4mClient(host.url);
    try {
      const challenge = await anonymous.agent.sessionChallenge();
      const proof = await (wasm as unknown as Record<string, (...args: unknown[]) => unknown>).signKeyStatement(
        state.words,
        {
          client: { kind: 'native' },
          executor: challenge.executor,
          challenge: challenge.challenge,
          audience: host.url,
        },
      );
      await expect(anonymous.agent.loginWithKey(proof as never, { appId: 'we-live' } as never)).rejects.toThrow();
    } finally {
      anonymous.close();
    }
  });

  test('a second identity for the same email gets 409 already-vouched', async () => {
    // An address of its own, so this holds whatever the journeys above did: the first identity is
    // vouched (the store redeems its token, as it does when it admits a log), then a second asks.
    const email = `twice-${crypto.randomUUID().slice(0, 8)}@example.test`;
    const did = () => `did:scid:coasys:1:z${crypto.randomUUID().replaceAll('-', '')}`;
    const [first, second] = [did(), did()];
    const post = (route: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${services.url}/api/vouch/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    const verify = async (who: string) => {
      expect((await post('email/start', { email, did: who })).status).toBe(202);
      return post('email/verify', { email, did: who, code: await services.codeFor(email) });
    };

    const token = ((await (await verify(first)).json()) as { token: string }).token;
    const redeemed = await post('redeem', { token, did: first }, { authorization: `Bearer ${VOUCH_STORE_CREDENTIAL}` });
    expect(redeemed.status).toBe(200);

    const refused = await verify(second);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: 'already-vouched' });
  });
});

export type { CustodyScreen };
export { LINK_SERVER };
