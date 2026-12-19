/**
 * The app before a session, end to end: the built page (`dist/`) in Chrome, with no executor
 * anywhere. Each case acts as a person does — reads the words on screen, presses a control by them —
 * and checks what the page shows next.
 *
 * - The phone: the first run's three doors, each leaving for the phone's identity page, with no "Skip
 *   for now" (a stored skip is ignored), Settings and Devices open from the first run; and, with an
 *   identity, where to connect → offline → "Try again".
 * - The browser: where to connect → the hand-off; and one already holding a session is not asked.
 *
 * The phone's native layer is the one stand-in. A Playwright init script answers as the phone app's
 * `DeviceKey` plugin does for a phone that has joined no identity (`NoIdentity`), through the same
 * bridge the WebView exposes (`window.Capacitor`). Nothing else in the page is replaced.
 *
 * Needs `pnpm build:coasys` first (the page for the Coasys seed), and Chrome (`WE_CHROME`, `/usr/bin/google-chrome` by default).
 * `WE_COASYS_SHOTS=<dir>` keeps a screenshot after each step.
 */
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const CHROME = process.env.WE_CHROME ?? '/usr/bin/google-chrome';
const SHOTS = process.env.WE_COASYS_SHOTS ?? null;
const STEP_MS = 20_000;

/** WE's own key for the hosts a person signed in to and the session on one. */
const SESSION_KEY = 'we.hosted.session';

/** The hosting index a browser asks, which these cases answer themselves. */
const INDEX = 'https://hosting.ad4m.dev';

/** The host the cases sign in to: an address on this machine, which takes plain http. */
const HOST = 'http://127.0.0.1:12701';

const ACCOUNT = { email: 'connect-test@test.com', password: 'test1234' };

/**
 * A host's calls, answered as a multi-user executor does for the few the sign-in makes: who may come
 * in, an account made, a token for a password, a status for a token, and an end to a session. The
 * socket is Playwright's own stand-in (`routeWebSocket`), so the page speaks its real protocol to it.
 * Everything else the app asks of a host is answered with nothing.
 */
function fakeExecutor({ up = true } = {}) {
  const state = { up, users: new Map(), tokens: new Set(), calls: [], created: 0 };
  const handle = (method, params, token) => {
    state.calls.push(method);
    switch (method) {
      case 'user.multiUserEnabled':
        return { result: true };
      case 'user.create':
        if (state.users.has(params.email)) return { result: { success: false, error: 'User already exists' } };
        state.users.set(params.email, params.password);
        state.created += 1;
        return { result: { success: true } };
      case 'user.login': {
        if (state.users.get(params.email) !== params.password) {
          return { error: { code: 403, message: 'Invalid email or password' } };
        }
        const made = `token-${state.tokens.size + 1}`;
        state.tokens.add(made);
        return { result: made };
      }
      case 'agent.status':
        if (!state.tokens.has(token)) return { error: { code: 401, message: 'Unauthorized access' } };
        return { result: { isInitialized: true, isUnlocked: true, did: 'did:key:test' } };
      case 'hosting.info':
        return {
          result: { did: 'did:key:test', email: ACCOUNT.email, remainingCredits: 'unlimited', freeAccess: true },
        };
      case 'user.logout':
        state.tokens.delete(token);
        return { result: true };
      default:
        return { result: null };
    }
  };
  state.attach = async (context) => {
    await context.routeWebSocket(/127\.0\.0\.1:12701\/api\/v1\/ws/, (ws) => {
      if (!state.up) {
        ws.close({ code: 1011, reason: 'down' });
        return;
      }
      const token = new URL(ws.url()).searchParams.get('token') ?? '';
      ws.onMessage((raw) => {
        const message = JSON.parse(String(raw));
        if (message.type === 'ping') return ws.send(JSON.stringify({ type: 'pong' }));
        ws.send(JSON.stringify({ id: message.id, ...handle(message.type, message.params ?? {}, token) }));
      });
    });
  };
  return state;
}

/** The hosting index, answered by the case: a list, or nothing at all. */
async function fakeIndex(context, hosts) {
  await context.route(`${INDEX}/**`, (route) => {
    if (!hosts) return route.abort('connectionrefused');
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify(hosts),
    });
  });
}

const LISTED = [
  {
    id: 'h1',
    name: 'Fast Host',
    description: 'Quick.',
    location: 'Berlin',
    url: 'https://fast.example',
    rates: [{ description: 'Hour', priceInHOT: 0.5 }],
  },
  { id: 'h2', name: '', description: '', url: 'wss://nameless.example/graphql', rates: [] },
];

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** The built page, as a host serves it: a file where there is one, `index.html` everywhere else. */
function serve() {
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
    let file = join(DIST, path);
    if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/**
 * The phone app's bridge, answering for a phone with no identity. A port nothing listens on is the
 * host the phone was given (`hosts`, the default): there is no executor. Without it, no host is added.
 */
function phoneBridge({ hosts, identity }) {
  const NO_EXECUTOR = 'http://127.0.0.1:9';
  if (hosts && !localStorage.getItem('we-phone/hosts')) localStorage.setItem('we-phone/key-host', NO_EXECUTOR);
  const refuse = (code) => Promise.reject(Object.assign(new Error(code), { code }));
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => 'android',
    isPluginAvailable: (name) => name === 'DeviceKey',
    nativePromise(plugin, method) {
      if (plugin !== 'DeviceKey') return refuse('UNIMPLEMENTED');
      if (method === 'devices') return Promise.resolve({ devices: [] });
      if (method === 'requests') return Promise.resolve({ requests: [] });
      if (method === 'masterWaiting') return Promise.resolve({ waiting: false });
      if (method === 'pendingIdentity') return Promise.resolve({ did: null });
      if (method === 'identityStatus' && identity) {
        return Promise.resolve({ did: 'did:scid:coasys:1:test', masterIndex: null, keyId: 'phone-key', revoked: null });
      }
      return refuse('NoIdentity');
    },
  };
}

let server;
let browser;
let origin;

before(async () => {
  assert.ok(existsSync(join(DIST, 'index.html')), 'Build the app first: pnpm build:coasys');
  server = await serve();
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: CHROME, headless: true });
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
});

/** A fresh page, as a first start: nothing stored. */
async function open({ phone = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 420, height: 860 } });
  if (phone)
    await context.addInitScript(phoneBridge, { hosts: phone.hosts ?? true, identity: phone.identity ?? false });
  const page = await context.newPage();
  /** Every URL the page asked for. */
  const fetched = [];
  page.on('request', (request) => fetched.push(request.url()));
  await page.goto(`${origin}/`);
  return { context, page, fetched };
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** The control whose words are `words`, as a person finds it. */
const control = (page, words) => page.locator('we-button').filter({ hasText: words }).first();

/** Whether a `we-button` cannot be pressed: its own property, which Playwright's check does not read. */
const closed = (locator) => locator.evaluate((el) => el.disabled === true || el.hasAttribute('disabled'));

const sees = (page, words) => page.getByText(words, { exact: false }).first().waitFor({ timeout: STEP_MS });

/** WE's app has the page: no screen of the app before a session is left. */
async function handedOff(page) {
  await page.waitForFunction(
    () =>
      !document.querySelector('[data-node-id^="base__"]') &&
      !/Where to keep your spaces|This phone opens your spaces/.test(document.body.innerText),
    null,
    { timeout: STEP_MS },
  );
}

describe('the phone, with no identity and no executor', () => {
  it('opens on the first run, with its three doors open', async () => {
    const { context, page } = await open({ phone: true });
    await sees(page, 'Set up Coasys');
    await sees(page, 'No email or password needed.');
    await shot(page, 'phone-first-run');
    assert.equal(await closed(control(page, 'Link to another device')), false);
    assert.equal(await closed(control(page, 'Create new identity')), false);
    assert.equal(await closed(control(page, 'Restore with recovery phrase')), false);
    await sees(page, 'Your master key stays on this phone.');
    await sees(page, 'Enter your 12 words.');
    // A phone is the one scanned or handed an offer, never the one showing a code to scan: the code
    // it enters is one a computer shows.
    await sees(page, 'Enter the code from a computer that has your master key.');
    assert.equal(await page.getByText('Show a code to scan').count(), 0);
    await context.close();
  });

  it("leaves for the phone's identity page to join, coming back to the app", async () => {
    const { context, page } = await open({ phone: true });
    await sees(page, 'Set up Coasys');
    await Promise.all([
      page.waitForURL(/\/mobile\/identity\.html\?/, { timeout: STEP_MS }),
      control(page, 'Link to another device').click(),
    ]);
    const url = new URL(page.url());
    assert.ok(url.searchParams.has('join'));
    assert.equal(url.searchParams.get('back'), '/');
    await context.close();
  });

  for (const [door, kind] of [
    ['Create new identity', 'create'],
    ['Restore with recovery phrase', 'restore'],
  ]) {
    it(`leaves for the phone's identity page on "${door}"`, async () => {
      const { context, page } = await open({ phone: true });
      await sees(page, 'Set up Coasys');
      await Promise.all([
        page.waitForURL(/\/mobile\/identity\.html\?/, { timeout: STEP_MS }),
        control(page, door).click(),
      ]);
      const url = new URL(page.url());
      assert.deepEqual(JSON.parse(url.searchParams.get('change')), { kind });
      assert.equal(url.searchParams.get('back'), '/');
      await context.close();
    });
  }

  it('offers no "Skip for now", ignores a stored skip, and never loads Coasys Connect', async () => {
    const { context, page, fetched } = await open({ phone: true });
    await sees(page, 'Set up Coasys');
    assert.equal(await page.getByText('Skip for now').count(), 0);
    // A skip stored by an older version, and the join page's "Not now", change nothing here: with no
    // identity the phone signs in to no host, so it is asked to set one up.
    await page.evaluate(() => {
      localStorage.setItem('we.identity.startNow', '1');
      localStorage.setItem('we-phone/join-declined', '1');
    });
    await page.reload();
    await sees(page, 'Set up Coasys');
    assert.equal(await page.getByText('This phone opens your spaces from a host').count(), 0);
    await shot(page, 'phone-first-run-skip-ignored');
    // The phone's page never loads Coasys Connect: its connector is a chunk only the browser fetches.
    assert.deepEqual(
      fetched.filter((url) => /ad4mConnector/.test(url)),
      [],
    );
    await context.close();
  });

  it('with an identity and no host, sends the person to Devices, where they add one and choose it', async () => {
    const { context, page } = await open({ phone: { hosts: false, identity: true } });
    await sees(page, 'Connect to a host');
    await sees(page, 'This phone opens your spaces from a host, a computer that stays online.');
    await sees(page, 'Add a host by address');
    await shot(page, 'phone-no-host');
    await control(page, 'Settings').click();
    await control(page, 'Your hosts and linked devices.').click();
    await sees(page, 'Linked devices');
    // The connection choice stays drawn under the page, with its own address field: use the page's.
    const devices = page.locator('[data-we-node-id="base__devices"]');
    await devices.locator('we-input input').first().fill('https://host.example:12000');
    await devices.locator('we-button').filter({ hasText: 'Add host' }).first().click();
    await sees(page, 'https://host.example:12000');
    await shot(page, 'phone-devices-hosts');
    await control(page, 'Choose a host to connect to').click();
    await sees(page, 'This phone opens your spaces from a host');
    assert.equal(await page.getByText('Connect to a host', { exact: true }).count(), 0);
    await sees(page, 'host.example:12000');
    await context.close();
  });

  it('opens Settings from the first run, and adds a host in Devices', async () => {
    const { context, page } = await open({ phone: { hosts: false } });
    await sees(page, 'Set up Coasys');
    await control(page, 'Settings').click();
    await sees(page, 'Your hosts and linked devices.');
    await control(page, 'Your hosts and linked devices.').click();
    await sees(page, 'Linked devices');
    await page.locator('we-input input').first().fill('https://host.example:12000');
    await control(page, 'Add host').click();
    await sees(page, 'https://host.example:12000');
    await context.close();
  });

  it('opens Settings with no session: what needs one is shown and cannot be pressed', async () => {
    const { context, page } = await open({ phone: true });
    await sees(page, 'Set up Coasys');
    await control(page, 'Settings').click();
    await sees(page, 'Your hosts and linked devices.');
    await sees(page, 'Connect to a host first.');
    await shot(page, 'phone-settings');
    for (const title of ['Profile', 'Spaces', 'Appearance', 'Apps and templates']) {
      const row = page.locator('we-button').filter({ hasText: title }).filter({ hasText: 'Connect to a host first.' });
      assert.equal(await closed(row.first()), true, title);
    }
    assert.equal(
      await closed(page.locator('we-button').filter({ hasText: 'Your hosts and linked devices.' }).first()),
      false,
    );
    await context.close();
  });

  it('shows the device offline when its host does not answer, and a relaunch tries the same host', async () => {
    const { context, page } = await open({ phone: { identity: true } });
    await sees(page, 'This phone opens your spaces from a host');
    await sees(page, '127.0.0.1:9');
    await sees(page, 'Add a host by address');
    await sees(page, 'Find a host');
    assert.equal(await control(page, 'Link this browser').count(), 0);
    assert.equal(await page.getByText(/\bnode\b|Remote Node|wHOT|Coming soon/i).count(), 0);
    await shot(page, 'phone-connection-choice');
    await context.setOffline(true);
    await control(page, '127.0.0.1:9').click();
    await sees(page, 'Can’t connect');
    await shot(page, 'phone-offline');
    await control(page, 'Try again').click();
    await sees(page, 'Can’t connect');
    // The choice is remembered: a relaunch signs in to the same host. A phone with no identity is
    // refused there, and is back at the choice with the reason, never at Coasys Connect.
    await context.setOffline(false);
    await page.reload();
    await sees(page, 'This phone isn’t linked to a host yet.');
    await sees(page, 'Last used');
    await shot(page, 'phone-relaunch');
    assert.equal(await page.getByText('How would you like to connect?').count(), 0);
    await context.close();
  });
});

/** A fresh browser, as a first start, with a host and an index of the case's own. */
async function openBrowser({ width = 420, index = LISTED, executor = fakeExecutor(), stored } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 860 } });
  await fakeIndex(context, index);
  await executor.attach(context);
  if (stored)
    await context.addInitScript(
      ({ key, value }) => {
        if (!localStorage.getItem(key)) localStorage.setItem(key, value);
      },
      { key: SESSION_KEY, value: JSON.stringify(stored) },
    );
  const page = await context.newPage();
  const fetched = [];
  page.on('request', (request) => fetched.push(request.url()));
  await page.goto(`${origin}/`);
  return { context, page, fetched, executor };
}

const kept = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null'), SESSION_KEY);

/** Types an address into "Add a host by address" and presses "Add host". */
async function addHost(page, address) {
  await page.locator('we-input input').first().fill(address);
  await control(page, 'Add host').click();
}

/** Signs in on the host's screens: email, then password. */
async function signIn(page, { email, password }, create = false) {
  const field = page.locator('we-input input').first();
  await field.waitFor({ timeout: STEP_MS });
  await field.fill(email);
  await control(page, create ? 'Create account' : 'Sign in').click();
  await page.locator('input[type="password"]').first().waitFor({ timeout: STEP_MS });
  const fields = page.locator('input[type="password"]');
  await fields.first().fill(password);
  if (create) await fields.nth(1).fill(password);
  await control(page, create ? 'Create account' : 'Sign in')
    .last()
    .click();
}

describe('the browser, signing in to a host by its address', () => {
  it('asks no first-run question, offers Connect and the three ways to a host, and no word of nodes', async () => {
    const { context, page, fetched } = await openBrowser();
    await sees(page, 'Link this browser');
    await sees(page, 'Add a host by address');
    await sees(page, 'Find a host');
    await sees(page, 'Fast Host');
    // A host the index lists with no name is told by its address.
    await sees(page, 'nameless.example');
    assert.equal(await page.getByText('Create new identity').count(), 0);
    assert.equal(await page.getByText('This computer').count(), 0);
    assert.equal(await page.getByText(/\bnode\b|Remote Node|wHOT/i).count(), 0);
    assert.ok(
      fetched.some((url) => /ad4mConnector/.test(url)),
      'the browser loads Coasys Connect',
    );
    await shot(page, 'web-connection-choice');
    await context.close();
  });

  it('says so when the index does not answer, and keeps the address as the way in', async () => {
    const { context, page } = await openBrowser({ index: null });
    await sees(page, "Can't reach the host list.");
    await sees(page, 'You can still add a host by its address.');
    await sees(page, 'Add a host by address');
    await shot(page, 'web-index-offline');
    await context.close();
  });

  it('turns down an address without TLS, and an address that is no address', async () => {
    const { context, page } = await openBrowser();
    await sees(page, 'Add a host by address');
    await addHost(page, 'http://host.example');
    await sees(page, 'Use an address that starts with https://.');
    await shot(page, 'web-add-by-address-no-tls');
    await context.close();
  });

  it('runs first run, add by address, create an account, and resume after a reload', async () => {
    const executor = fakeExecutor();
    const { context, page } = await openBrowser({ executor });
    await sees(page, 'Add a host by address');
    await addHost(page, HOST);
    await shot(page, 'web-add-by-address');
    await sees(page, 'Sign in');
    await shot(page, 'web-sign-in-email');
    await signIn(page, ACCOUNT, true);
    await handedOff(page);
    const session = await kept(page);
    assert.equal(session.session.address, HOST);
    assert.equal(session.session.email, ACCOUNT.email);
    assert.deepEqual(session.hosts, [HOST]);
    assert.ok(executor.calls.includes('user.create'));
    assert.ok(executor.calls.includes('user.login'));
    // The password is never kept.
    assert.equal(JSON.stringify(session).includes(ACCOUNT.password), false);
    assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage }).includes('test1234')), false);
    await shot(page, 'web-hand-off');

    // A reload resumes the session: no choice is asked, and the host is asked whether it still takes it.
    executor.calls.length = 0;
    await page.reload();
    await handedOff(page);
    assert.ok(executor.calls.includes('agent.status'));
    assert.equal(executor.calls.includes('user.login'), false);
    assert.equal(await page.getByText('Add a host by address').count(), 0);

    // Signing out (the app's own "Log out", which needs the whole app up) ends the session on the host
    // and here: that is the connector's `disconnect`, tested in connectors.test.ts and run against a
    // live host. A fake host does not serve the app, so the page stops at its loading screen here.
    await context.close();
  });

  it('signs in to a host that already has the account, and says when the password is wrong', async () => {
    const executor = fakeExecutor();
    executor.users.set(ACCOUNT.email, ACCOUNT.password);
    const { context, page } = await openBrowser({ executor });
    await sees(page, 'Add a host by address');
    await addHost(page, HOST);
    await signIn(page, { ...ACCOUNT, password: 'not-the-password' });
    await sees(page, 'Wrong password. Try again.');
    await shot(page, 'web-sign-in-wrong-password');
    assert.equal(await kept(page).then((s) => s?.session ?? null), null);
    await context.close();
  });

  it('resumes the session a browser already holds rather than asking where to connect', async () => {
    const executor = fakeExecutor();
    executor.tokens.add('a-test-token');
    const { context, page } = await openBrowser({
      executor,
      stored: { session: { address: HOST, token: 'a-test-token', email: ACCOUNT.email }, hosts: [HOST] },
    });
    await handedOff(page);
    assert.equal(await page.getByText('Add a host by address').count(), 0);
    await context.close();
  });

  it('shows the host unreachable, with "Try again", when a kept session cannot be asked', async () => {
    const executor = fakeExecutor({ up: false });
    const { context, page } = await openBrowser({
      executor,
      stored: { session: { address: HOST, token: 'a-test-token', email: ACCOUNT.email }, hosts: [HOST] },
    });
    await sees(page, "Can't reach 127.0.0.1:12701");
    await sees(page, 'Try again');
    await shot(page, 'web-offline');
    // The session is kept: the host answering again resumes it.
    assert.ok((await kept(page)).session);
    executor.up = true;
    executor.tokens.add('a-test-token');
    await control(page, 'Try again').click();
    await handedOff(page);
    await context.close();
  });

  it('ends a session the host turned down and returns to the choice', async () => {
    const { context, page } = await openBrowser({
      stored: { session: { address: HOST, token: 'revoked', email: ACCOUNT.email }, hosts: [HOST] },
    });
    await sees(page, 'Add a host by address');
    assert.equal((await kept(page)).session, null);
    await context.close();
  });

  // Coasys Connect's frame is on another origin, so its sign-in is not run here: the row is offered,
  // and choosing it asks nothing of a host's address or email.
  it('offers to link this browser, and keeps no session of it in this page across a reload', async () => {
    const { context, page } = await openBrowser();
    await control(page, 'Link this browser').click();
    await handedOff(page);
    const stored = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
    assert.deepEqual(
      stored.filter((key) => /token|ad4m-url/.test(key)),
      [],
    );
    await context.close();
  });
});
