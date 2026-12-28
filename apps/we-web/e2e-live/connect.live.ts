/**
 * Signing in to a host through Coasys Connect, against the real thing at every step: the identity store
 * (with vouching on), the identity services that mail the email codes, the identity site (`/create` and the
 * `/connect` popup), a multi-user host, a person's own desktop executor with its custody service, a link
 * server, and the web app under Vite. Nothing under test is faked.
 *
 * The scenarios run one after the other and build on each other: the web-only person makes an identity,
 * is signed in to the host and makes a space; she comes back; a desktop person makes an identity of their
 * own and joins her space; and the refusals. A failure in one fails the ones after it.
 *
 * Every step leaves a full-page screenshot in `e2e-live/screenshots/<scenario>/<nn>-<step>.png` (a
 * gitignored folder) and in the Playwright report.
 */
import { mkdirSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { Ad4mClient, LinkQuery } from '@coasys/ad4m';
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
  listen,
  loadForgery,
  offerServerLinkLanguage,
  readLog,
  refusalOf,
  scidOf,
  seedWithLinkServer,
  type Served,
  SERVER_LINK_LANGUAGE,
  type Services,
  startApp,
  startExecutor,
  startServices,
  startSite,
  startStore,
  startUniverse,
  type Store,
  type Universe,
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
let universe: Universe;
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

/** Which scid the site writes a key log for: read off the store's append route, as the browser sends it. */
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
 * The sign-in window, which `open` makes the app open: the person's click on its Connect entry, or a later visit. A browser keeps what the identity site stores for the
 * site that is on top, so the sign-in runs in the site as a window of its own that the app opens
 * (`window.opener`), not in a frame; the one-time code comes back to the app by `postMessage`.
 */
async function openConnect(shots: Shots, open: () => Promise<unknown>): Promise<Page> {
  const [popup] = await Promise.all([webContext.waitForEvent('page', { timeout: 60_000 }), open()]);
  await popup.waitForLoadState('domcontentloaded');
  expect(new URL(popup.url()).origin, 'the sign-in is on the identity site, in a top-level window').toBe(site.origin);
  expect(await popup.evaluate(() => window.opener !== null), 'the app opened it').toBe(true);
  shots.popup = popup;
  return popup;
}

/** The Connect entry on the app's start screen. */
const connectEntry = (page: Page) => page.getByRole('button', { name: /Link this browser|Connect|Sign in/i }).first();

/** Writes a line in the Feed's box, a rich-text field with no label of its own, and sends it. */
async function say(page: Page, text: string) {
  await page.locator('[contenteditable="true"]').last().click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(15 * 60_000);
  const linkServer = await checkLinkServer();
  const [appPortNumber, sitePortNumber] = [await appPort(), await freePort()];
  const appOrigin = `http://localhost:${appPortNumber}`;
  services = await startServices();
  store = await startStore({ origins: [appOrigin, `http://127.0.0.1:${sitePortNumber}`], services });
  site = await startSite({ port: sitePortNumber, appOrigin, store, services });
  universe = startUniverse(services);
  desktop = await startExecutor({
    universe,
    store,
    identityServices: true,
    custodyCredential: DESKTOP_CUSTODY,
  });
  host = await startExecutor({ universe, store, multiUser: true });
  if (SERVER_LINK_LANGUAGE) await offerServerLinkLanguage(host, SERVER_LINK_LANGUAGE);
  // Anyone may join this host: the web-only person has no invite.
  await host.admin.host.setPolicy({ signup: 'anyone', displayName: HOST_NAME } as never);
  app = await startApp({
    port: appPortNumber,
    identityOrigin: site.origin,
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
  await host?.stop().catch(() => {});
  await desktop?.stop().catch(() => {});
  universe?.stop();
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
  test('c1. a desktop person makes an identity through the first run, with the email check in the browser', async () => {
    custody = new Custody(desktop, DESKTOP_CUSTODY);
    const made = await custody.createIdentity({
      email: DESKTOP_EMAIL,
      servicesUrl: services.url,
      codeFor: (email) => services.codeFor(email),
    });
    expect(made.screens, 'the first run sent the person to the email check in the browser').toContain(
      'check-email-in-browser',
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

    // The identity is made on the site's own page (`/create`), top-level: the site checks the
    // email, shows the 12 words once, asks for three of them back and publishes the log with the vouching token.
    const maker = await webContext.newPage();
    watch(maker);
    // A desktop browser is told to use a phone; the site's e2e build has a switch that shows the page on any device.
    await maker.goto(`${site.origin}/create?coasys-any-device=1`);
    // The email check comes first: the address, then the code the services mailed (to their log).
    await maker.getByLabel('Email address').fill(WEB_EMAIL);
    // The services run without a captcha here, and there is no captcha page: the site says so, then sends without one.
    await expect(maker.getByText('The check could not load.')).toBeVisible({ timeout: 20_000 });
    await shots.take(maker, 'email');
    await maker.getByRole('button', { name: 'Send me a code' }).click();
    await maker.getByLabel('Code').fill(await services.codeFor(WEB_EMAIL));
    await shots.take(maker, 'email-code');
    await maker.getByRole('button', { name: 'Continue' }).click();

    await expect(maker.locator('ol.words li')).toHaveCount(12);
    const words = await maker.locator('ol.words li').allTextContents();
    expect(new Set(words).size, 'twelve words, not one repeated').toBeGreaterThan(8);
    state.words = words;
    await shots.take(maker, 'twelve-words');
    await maker.getByRole('button', { name: 'I wrote them down' }).click();
    for (const group of await maker.locator('.pick').all()) {
      const place = Number(/\d+/.exec((await group.getAttribute('aria-label')) ?? '')![0]);
      await group.getByRole('button', { name: words[place - 1], exact: true }).click();
    }
    await shots.take(maker, 'confirm-words');
    await maker.getByRole('button', { name: 'Done' }).click();
    await expect(maker.getByText('Your ID is ready')).toBeVisible({ timeout: 60_000 });
    await shots.take(maker, 'identity-made');

    // The identity is published: the store admitted the new log, with the vouching note.
    const scid = await until('the site to publish the key log', () => appended[0], 60_000);
    state.scid = scid;
    const log = await until('the store to hold the log', () => readLog(store, scid));
    expect(log.vouched, 'the store admitted the log with a vouching note').toBe(true);
    expect(log.note, 'the log carries the note').toBeTruthy();
    const before = deviceKeys(log).length;

    // The app: its Connect entry opens `/connect` as a popup. The build names no host, so the popup asks
    // for one; the first sign-in adds a device key the host makes and keeps.
    await page.goto(app.origin);
    await shots.take(page, 'app-start');
    const surface = await openConnect(shots, () => connectEntry(page).click());
    await expect(surface.getByRole('heading', { name: /^Sign in to / })).toBeVisible();
    await shots.take(page, 'connect-window');
    await surface.getByLabel('Host address').fill(host.url);
    await surface.getByRole('button', { name: 'Sign in', exact: true }).click();
    // A host that is not in the person's list takes a step of its own.
    await expect(surface.getByText(host.url)).toBeVisible();
    await surface.getByRole('checkbox', { name: 'I know this address and who runs it' }).check();
    await surface.getByRole('button', { name: 'Add this host' }).click();
    await shots.take(page, 'host-picked');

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
      // The app asks a new person's name once it knows there is none, a moment after it shows: the question
      // covers the page, so it is waited for.
      await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ timeout: 60_000 });
      await dismissNamePrompt(page, 'Web Person');
      state.space = await createSpace(page, { client: session }, 'Allotment');
      state.webMessage = `hello from the web ${crypto.randomUUID().slice(0, 6)}`;
      await shots.take(page, 'space-created');
      await say(page, state.webMessage);
      await expect(page.getByText(state.webMessage).first()).toBeVisible({ timeout: 60_000 });
      // The Feed draws a sent line before its write lands.
      const space = (await session.perspective.all()).find((p) => p.sharedUrl === state.space)!;
      const stored = encodeURIComponent(state.webMessage);
      await until('the message to be stored', async () =>
        (await space.get(new LinkQuery({ predicate: 'we://text' }))).some((l) => l.data.target.includes(stored)),
      );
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
    // The app remembers that she signs in with Connect, and opens the window by itself. (Playwright's Chromium
    // blocks no popup. A browser that blocks this one gets the site in the app's own window.)
    const surface = await openConnect(shots, () => page.goto(app.origin));
    await shots.take(page, 'connect-window');
    // The sealed master key signs a web login for the host that already knows the identity: no new device.
    // The host is in the person's list since the first sign-in, so nothing is typed.
    await expect(surface.getByRole('radio')).toBeChecked({ timeout: 20_000 });
    await expect(surface.getByText(host.url.replace(/^https:\/\//, ''))).toBeVisible();
    await surface.getByRole('button', { name: 'Sign in', exact: true }).click();

    await until('a new session with the host', () => hostTokens().length > tokens, 120_000);
    // The start page has the space she made: she is the same person at the host.
    await expect(page.getByRole('button', { name: 'Allotment', exact: true }).first()).toBeVisible({ timeout: 60_000 });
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
    test.skip(!SERVER_LINK_LANGUAGE, 'AD4M_SERVER_LINK_LANGUAGE names no build of the server link language');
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
      await openSpace(page, { url: app.origin }, state.space!);
      await shots.take(page, 'space-opened');
      await expect(page.getByText(state.webMessage!).first()).toBeVisible({ timeout: 120_000 });
      await shots.take(page, 'sees-the-web-message');

      const deskMessage = `hello from the desktop ${crypto.randomUUID().slice(0, 6)}`;
      await say(page, deskMessage);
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
test.describe('d. refusals, and the email check for a native app', () => {
  // Each refusal is its own claim: one red says nothing of the others, so they run whatever came before.
  test.describe.configure({ mode: 'default' });

  test('the store refuses a new key log with no vouching token', async () => {
    // A third executor, for the test holder: the identity client that publishes with no email check.
    const probe = await startExecutor({ universe, store, custodyCredential: PROBE_CUSTODY });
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
    const account = { email: 'someone@example.test', password: 'a-password-1234' };
    for (const call of ['user.create', 'user.login'])
      expect(await refusalOf(host, call, account), call).toMatchObject({ code: 404 });
  });

  test('a native login statement signed by the master key is refused by the host', async () => {
    // Only a device key logs in natively. The site's package cannot sign such a statement, so a test build of it does.
    const forgery = await loadForgery();
    test.skip(!forgery, 'AD4M_IDENTITY_WASM_TEST names no test build of identity-wasm (`build:test-forgery`)');
    expect(state.words && state.scid, 'the web person has an ID that this host knows (a)').toBeTruthy();
    const anonymous = new Ad4mClient(host.url);
    try {
      const { executor, challenge } = await anonymous.agent.sessionChallenge();
      const proof = forgery!.signKeyStatement(state.words!, {
        v: 1,
        purpose: 'login',
        scid: `did:scid:coasys:1:${state.scid}`,
        executor,
        audience: host.url,
        challenge,
        client: { kind: 'native' },
        issuedAt: Math.floor(Date.now() / 1000),
      });
      const app = {
        appName: 'WE live suite',
        appDesc: 'a test',
        appDomain: 'we-live.test',
        capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }],
      };
      const refused = await anonymous.agent.loginWithKey(proof as never, app as never).then(
        () => 'signed in',
        (failure: Error) => failure,
      );
      // The reason is the key, so everything else in the statement was right.
      expect(refused).toMatchObject({ status: 403, body: 'key' });
    } finally {
      anonymous.close();
    }
  });

  test('the site’s /email page brings a native app the token of the check, and it is good for that ID alone', async ({
    browser,
  }) => {
    // The app waits on a port of this computer, as the desktop app does.
    const email = `native-${crypto.randomUUID().slice(0, 8)}@example.test`;
    const did = `did:scid:coasys:1:Qm${crypto.randomUUID().replaceAll(/[-0]/g, 'z')}`;
    const answers: URLSearchParams[] = [];
    const app = await listen(await freePort(), (request, response) => {
      const url = new URL(request.url!, 'http://127.0.0.1');
      if (url.pathname === '/email') answers.push(url.searchParams);
      response.end('You can close this window');
    });
    const page = await browser.newPage();
    try {
      const { port } = app.address() as AddressInfo;
      const state = crypto.randomUUID();
      const query = new URLSearchParams({ did, state, return: `http://127.0.0.1:${port}/email` });
      await page.goto(`${site.origin}/email?${query.toString()}`);
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByText('The check could not load.')).toBeVisible({ timeout: 20_000 });
      await page.getByLabel('Email address').fill(email);
      await page.getByRole('button', { name: 'Send me a code' }).click();
      await page.getByLabel('Code').fill(await services.codeFor(email));
      await page.getByRole('button', { name: 'Continue' }).click();
      const answer = await until('the answer at the app', () => answers[0]);
      expect(answer.get('state')).toBe(state);

      const redeem = (who: string) =>
        fetch(`${services.url}/api/vouch/redeem`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${VOUCH_STORE_CREDENTIAL}` },
          body: JSON.stringify({ token: answer.get('token'), did: who }),
        });
      expect((await redeem('did:scid:coasys:1:zSomebodyElse')).status).toBe(410);
      expect((await redeem(did)).status).toBe(200);
    } finally {
      await page.close();
      app.close();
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
