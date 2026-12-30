/**
 * The app before a session, end to end: the built page (`dist/`) in Chrome, with no executor
 * anywhere. Each case acts as a person does — reads the words on screen, presses a control by them —
 * and checks what the page shows next.
 *
 * - The phone: the first run's three doors, each leaving for the phone's identity page, with no "Skip
 *   for now" (a stored skip is ignored), Settings and Devices open from the first run; and, with an
 *   identity, where to connect → offline → "Try again".
 * - The browser: Coasys Connect is the one place offered (no host address, no host list, no email or
 *   password), and choosing it hands off.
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

/** The hosting index, which a browser does not ask: it lists no hosts. */
const INDEX = 'https://hosting.ad4m.dev';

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
      !/Where to keep your spaces|This phone opens your spaces|Use Coasys in this browser/.test(
        document.body.innerText,
      ),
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
    await sees(page, 'Enter your recovery phrase.');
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

  it('offers no "Continue as guest", ignores a stored skip, and never loads Coasys Connect', async () => {
    const { context, page, fetched } = await open({ phone: true });
    await sees(page, 'Set up Coasys');
    assert.equal(await page.getByText('Continue as guest').count(), 0);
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
    assert.equal(await page.getByText('Find a host').count(), 0);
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

/** A fresh browser, as a first start. */
async function openBrowser({ width = 420 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 860 } });
  const page = await context.newPage();
  const fetched = [];
  page.on('request', (request) => fetched.push(request.url()));
  await page.goto(`${origin}/`);
  return { context, page, fetched };
}

describe('the browser, signing in through Coasys Connect', () => {
  it('asks no first-run question and offers Connect alone: no host address, no host list, no email', async () => {
    const { context, page, fetched } = await openBrowser();
    await sees(page, 'Use Coasys in this browser');
    await sees(page, 'Approve this browser on your phone or computer to open your spaces here.');
    await control(page, 'Link this browser').waitFor({ timeout: STEP_MS });
    assert.equal(await page.getByText('My hosts').count(), 0);
    assert.equal(await page.getByText('Where to keep your spaces').count(), 0);
    assert.equal(await page.getByText('Add a host by address').count(), 0);
    assert.equal(await page.getByText('Find a host').count(), 0);
    assert.equal(await page.getByText('Create new identity').count(), 0);
    assert.equal(await page.getByText('This computer').count(), 0);
    assert.equal(await page.getByText(/\bnode\b|Remote Node|wHOT/i).count(), 0);
    assert.equal(await page.locator('input[type="password"], input[type="email"]').count(), 0);
    // The hosting index is not asked: the browser lists no hosts.
    assert.equal(
      fetched.some((url) => url.startsWith(INDEX)),
      false,
    );
    await shot(page, 'web-connection-choice');
    await context.close();
  });

  /*
    A failed sign-in must never strand the person. A browser that remembers Coasys Connect as its
    place, with the identity site not answering, comes back to a screen with an error. Its "Try again"
    asks the same place again; "Start again" forgets the place and shows the first screen of sign-in.
  */
  it('after a failed sign-in, Start again forgets the place and shows the first screen', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => {
      if (!localStorage.getItem('we.test.seeded')) {
        localStorage.setItem('we.test.seeded', '1');
        // A host hands over a session for an executor that does not answer: the boot fails. The
        // host sets it once, so a reload after "Start again" does not have it.
        window.__WE_AD4M_SESSION = { url: 'http://127.0.0.1:9', token: 'test-token' };
        localStorage.setItem('we.base.connection', 'connect');
        localStorage.setItem('we.base.connection.pick', 'connect');
        localStorage.setItem('we.identity.kept', 'stays');
      }
    });
    const page = await context.newPage();
    await page.goto(`${origin}/`);
    await control(page, 'Start again').waitFor({ timeout: STEP_MS });
    await control(page, 'Try again').waitFor({ timeout: STEP_MS });
    await shot(page, 'web-failed-sign-in');
    await control(page, 'Start again').click();
    await sees(page, 'Use Coasys in this browser');
    await control(page, 'Link this browser').waitFor({ timeout: STEP_MS });
    await shot(page, 'web-start-again');
    const kept = await page.evaluate(() => ({
      place: localStorage.getItem('we.base.connection'),
      pick: localStorage.getItem('we.base.connection.pick'),
      other: localStorage.getItem('we.identity.kept'),
    }));
    assert.deepEqual(kept, { place: null, pick: null, other: 'stays' });
    // A reload does not take the forgotten place again.
    await page.reload();
    await sees(page, 'Use Coasys in this browser');
    await context.close();
  });

  /*
    The sign-in waits on the person in the identity site's window, which can sit behind the page; the
    page used to show only a spinner. Here a load with the place remembered finds the window open (as
    on a site where popups are allowed) and it never answers, as one left behind the page: the page
    says where to finish, and "Start again" forgets the place. The window is a stand-in the page is
    handed, since a headless Chrome opens none. (With popups blocked, a load goes to the identity site
    instead, which this does not touch.)
  */
  for (const [label, width] of [
    ['phone', 390],
    ['computer', 1280],
  ]) {
    it(`while the Coasys ID window is open, says so and offers Start again (${label})`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      await context.addInitScript(() => {
        window.open = () => ({ closed: false, postMessage() {}, close() {}, focus() {} });
        if (!localStorage.getItem('we.test.seeded')) {
          localStorage.setItem('we.test.seeded', '1');
          localStorage.setItem('we.base.connection', 'connect');
          localStorage.setItem('we.base.connection.pick', 'connect');
          localStorage.setItem('we.identity.kept', 'stays');
        }
      });
      // Everything off this page's origin, the identity site included, never answers.
      await context.route(
        (url) => url.origin !== origin,
        () => {},
      );
      const page = await context.newPage();
      await page.goto(`${origin}/`);
      await sees(page, 'Finish in the Coasys ID window');
      await control(page, 'Start again').waitFor({ timeout: STEP_MS });
      assert.equal(await page.getByText('Could not reach your data').count(), 0);
      await shot(page, `web-waiting-on-coasys-id-${label}`);
      await control(page, 'Start again').click();
      await sees(page, 'Use Coasys in this browser');
      await control(page, 'Link this browser').waitFor({ timeout: STEP_MS });
      const kept = await page.evaluate(() => ({
        place: localStorage.getItem('we.base.connection'),
        other: localStorage.getItem('we.identity.kept'),
      }));
      assert.deepEqual(kept, { place: null, other: 'stays' });
      await context.close();
    });
  }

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
