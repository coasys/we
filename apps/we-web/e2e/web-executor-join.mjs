/**
 * WE in the tab joins a space a native executor shared (web-executor.e2e.mjs, case 3).
 *
 * The native side does what SpaceStore's publish does on a native node (lifecycleAdapter.ts
 * `publish`): it picks the server link language from `runtime.linkLanguageTemplates`, fills
 * `SERVER_URL` with a local link-server and a fresh `UID`, calls `language.applyTemplateAndPublish`,
 * and publishes the perspective with it. Both executors run the mainnet seed, so the templated
 * bundle and the neighbourhood expression go to the same language and neighbourhood stores, and
 * the tab installs the language from there when it joins.
 *
 * Needs AD4M_EXECUTOR (a native `ad4m-executor`) and AD4M_REPO (an ad4m checkout whose
 * `link-server/dist` is built: `cd link-server && npm install && npm run build`). The mainnet
 * seed and the executor's files reach the tab inside the @coasys/ad4m-executor package the
 * pinned Connect fetches itself (coasys/ad4m#2107).
 *
 * Today's gaps it works around or needs fixed (2026-12-05):
 * - The mainnet stores send no CORS headers: `corsForStores`.
 * - The web executor panicked in `neighbourhood.sendBroadcast` (std::time on wasm32), which WE
 *   calls as soon as the space is open: coasys/ad4m#2102.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Link, Literal, Perspective } from '@coasys/ad4m';
import { startExecutor } from '@we/e2e/executor';

const FROM_NATIVE = 'we-e2e://from-native';

const literal = (text) => Literal.from(text).toUrl();

async function until(read, ok, { timeout, what }) {
  const deadline = Date.now() + timeout;
  let last;
  for (;;) {
    last = await read();
    if (ok(last)) return last;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(last)}`);
    await new Promise((r) => setTimeout(r, 1_000));
  }
}

/** The native executor and link-server, and the space it shares. */
async function nativeSpace(name) {
  const repo = process.env.AD4M_REPO;
  assert.ok(repo, 'AD4M_REPO names the ad4m checkout');
  const { spawnLinkServer } = await import(pathToFileURL(join(repo, 'tests/web-executor/link-server-spawn.mjs')).href);
  const linkServer = await spawnLinkServer();
  let executor;
  try {
    executor = await startExecutor({ multiUser: false, binary: process.env.AD4M_EXECUTOR });
    const client = executor.admin;
    const templates = await client.runtime.knownLinkLanguageTemplates();
    const server = templates.find((t) => t.possibleTemplateParams?.includes('SERVER_URL'));
    assert.ok(server, `no server link language among ${JSON.stringify(templates)}`);
    const values = { SERVER_URL: linkServer.url, UID: crypto.randomUUID(), uid: crypto.randomUUID() };
    const data = Object.fromEntries(
      server.possibleTemplateParams.filter((k) => k in values).map((k) => [k, values[k]]),
    );
    const language = await client.languages.applyTemplateAndPublish(server.address, JSON.stringify(data));
    const perspective = await client.perspective.add(name);
    await perspective.add(
      new Link({ source: 'ad4m://self', predicate: FROM_NATIVE, target: literal('hello from native') }),
    );
    const url = await client.neighbourhood.publishFromPerspective(
      perspective.uuid,
      language.address,
      new Perspective([]),
    );
    const { did } = await client.agent.me();
    return { linkServer, executor, client, perspective, url, did };
  } catch (error) {
    await executor?.stop();
    await linkServer.close();
    throw error;
  }
}

/**
 * The mainnet language and neighbourhood stores answer without CORS headers (the gateway's
 * preflight is a 500, R2's a 403), so a tab cannot read them, and the web executor's system
 * languages and the joined link language do not install. Until the stores allow it, the test
 * fetches those requests from Node and hands them back to the page with CORS headers. This is the
 * one thing the test changes about the path: every byte still comes from the real stores.
 */
/** Endpoints that need CORS headers the production servers do not send. */
const STORES =
  /^https:\/\/(bootstrap-store-gateway\.perspect3vism\.workers\.dev|[0-9a-f]+\.r2\.cloudflarestorage\.com|link\.ad4m\.dev|link-staging\.ad4m\.dev)\//;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': '*',
};

/**
 * The executor's Worker in `page`, or undefined. Its script is a blob: URL when Connect fetches
 * worker.js out of the @coasys/ad4m-executor package (a Worker script cannot be cross-origin),
 * or the served worker.js when the app hosts the executor files itself (`assetBaseUrl`). The
 * page spawns no other Workers.
 */
function executorWorker(page) {
  return page.workers().find((w) => w.url().startsWith('blob:') || w.url().endsWith('/worker.js'));
}

/** The agent DID from the executor Worker running in `page`. */
export async function tabDid(page) {
  const worker = executorWorker(page);
  if (!worker) throw new Error(`no executor Worker in ${page.url()}`);
  return worker.evaluate(async () => {
    const cid = 700_000 + Math.floor(Math.random() * 99_999);
    const pending = new Map();
    const post = self.postMessage.bind(self);
    self.postMessage = (message, ...rest) => {
      if (message?.op === 'frame' && message.cid === cid) {
        const frame = JSON.parse(message.text);
        pending.get(frame.id)?.(frame);
        pending.delete(frame.id);
        return;
      }
      return post(message, ...rest);
    };
    let n = 0;
    const rpc = (type, params) =>
      new Promise((resolve, reject) => {
        const id = `tab-did-${++n}`;
        pending.set(id, (frame) =>
          frame.error ? reject(new Error(JSON.stringify(frame.error))) : resolve(frame.result),
        );
        self.dispatchEvent(
          new MessageEvent('message', { data: { op: 'send', cid, text: JSON.stringify({ id, type, params }) } }),
        );
        setTimeout(() => reject(new Error(`${type}: no answer in 15 s`)), 15_000);
      });
    try {
      self.dispatchEvent(new MessageEvent('message', { data: { op: 'connect', cid } }));
      const status = await rpc('agent.status', {});
      return status.did;
    } finally {
      self.dispatchEvent(new MessageEvent('message', { data: { op: 'close', cid } }));
      self.postMessage = post;
    }
  });
}

/**
 * All links in `spaceId`'s perspective (from the executor Worker in `page`), filtered to those
 * authored by `authorDid`. Useful when the predicate is not known in advance.
 */
export async function tabLinksByAuthor(page, spaceId, authorDid) {
  const worker = executorWorker(page);
  if (!worker)
    return `no executor Worker among ${page
      .workers()
      .map((w) => w.url())
      .join(', ')}`;
  return worker.evaluate(
    async ({ spaceId, authorDid }) => {
      const cid = 600_000 + Math.floor(Math.random() * 99_999);
      const pending = new Map();
      const post = self.postMessage.bind(self);
      self.postMessage = (message, ...rest) => {
        if (message?.op === 'frame' && message.cid === cid) {
          const frame = JSON.parse(message.text);
          pending.get(frame.id)?.(frame);
          pending.delete(frame.id);
          return;
        }
        return post(message, ...rest);
      };
      let n = 0;
      const rpc = (type, params) =>
        new Promise((resolve, reject) => {
          const id = `tab-links-by-author-${++n}`;
          pending.set(id, (frame) =>
            frame.error ? reject(new Error(JSON.stringify(frame.error))) : resolve(frame.result),
          );
          self.dispatchEvent(
            new MessageEvent('message', { data: { op: 'send', cid, text: JSON.stringify({ id, type, params }) } }),
          );
          setTimeout(() => reject(new Error(`${type}: no answer in 15 s`)), 15_000);
        });
      try {
        self.dispatchEvent(new MessageEvent('message', { data: { op: 'connect', cid } }));
        const all = await rpc('perspective.all', {});
        const space = all.find((p) => p.sharedUrl?.endsWith(spaceId));
        if (!space) return `no perspective shares ${spaceId}: ${all.map((p) => p.sharedUrl).join(', ')}`;
        const links = await rpc('perspective.queryLinks', { uuid: space.uuid });
        return links
          .filter((l) => l.author === authorDid)
          .map((l) => ({ predicate: l.data.predicate, target: l.data.target }));
      } finally {
        self.dispatchEvent(new MessageEvent('message', { data: { op: 'close', cid } }));
        self.postMessage = post;
      }
    },
    { spaceId, authorDid },
  );
}

/**
 * Context B joins the neighbourhood at `spaceId` and exchanges links with Context A.
 *
 * Both run the web executor (browser mode). The mainnet stores are proxied through
 * `corsForStores`; the link-server in the seed carries link traffic.
 */
export async function joinBrowserNeighbourhood({ pageA, pageB, shotA, shotB, spaceId, url0, passphrase }) {
  const console_ = [];
  pageB.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console_.push(`${m.type()}: ${m.text()}`.slice(0, 600));
  });
  try {
    // B opens the invite URL; the executor restarts and may ask to unlock.
    await pageB.goto(new URL(`space/${spaceId}`, url0).href);
    const join = pageB.getByRole('button', { name: /^Join( Space)?$/ }).first();
    const unlock = pageB.locator('browser-agent input[name=passphrase]');
    await join.or(unlock).first().waitFor({ timeout: 120_000 });
    if (await unlock.count()) {
      await shotB('unlock');
      await unlock.fill(passphrase);
      await pageB.locator('browser-agent button[type=submit]').click();
    }
    await join.waitFor({ timeout: 120_000 });
    await shotB('invite-link');
    await join.click();
    await pageB.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 180_000 });
    await shotB('joined');
    await shotA('after-b-joined');

    // Get each agent's DID so we can verify cross-agent link delivery.
    const didA = await tabDid(pageA);
    const didB = await tabDid(pageB);
    console.log(`[both] A=${didA.slice(0, 20)}... B=${didB.slice(0, 20)}...`);

    // A → B: links authored by A must appear in B's executor.
    const inB = await until(
      () => tabLinksByAuthor(pageB, spaceId, didA),
      (links) => Array.isArray(links) && links.length > 0,
      { timeout: 120_000, what: "A's links to arrive in B's executor" },
    );
    console.log(`[both] B sees ${inB.length} link(s) from A, e.g. ${inB[0]?.predicate}`);
    await shotB('a-links-visible');

    // B → A: links authored by B must appear in A's executor.
    const inA = await until(
      () => tabLinksByAuthor(pageA, spaceId, didB),
      (links) => Array.isArray(links) && links.length > 0,
      { timeout: 120_000, what: "B's links to arrive in A's executor" },
    );
    console.log(`[both] A sees ${inA.length} link(s) from B, e.g. ${inA[0]?.predicate}`);
    await shotA('b-links-visible');

    return { didA, didB, inA, inB };
  } catch (error) {
    await shotA('failure-a').catch(() => {});
    await shotB('failure-b').catch(() => {});
    console.log(`[both] B console (last 40):\n${console_.slice(-40).join('\n')}`);
    throw error;
  }
}

export async function corsForStores(context) {
  await context.route(STORES, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    try {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), ...CORS } });
    } catch (error) {
      // A request still out when the context closes at the end of the test.
      if (/disposed|closed/i.test(error.message)) return;
      await route.abort().catch(() => {});
      console.warn(`[join] store request failed: ${route.request().url().slice(0, 120)}: ${error.message}`);
    }
  });
}

/**
 * The tab's links with `predicate` in the space shared as `spaceId`. Read inside the tab's executor
 * Worker: one extra connection opened the way the page opens its own (`connect`, then RPC frames
 * through `send`, worker.ts), its replies taken off the Worker's `postMessage` before the page
 * sees them. Nothing of the app is involved, so this reads what the executor holds.
 */
async function tabLinks(page, spaceId, predicate) {
  const worker = executorWorker(page);
  if (!worker)
    return `no executor Worker among ${page
      .workers()
      .map((w) => w.url())
      .join(', ')}`;
  return worker.evaluate(
    async ({ spaceId, predicate }) => {
      const cid = 900_000 + Math.floor(Math.random() * 99_999);
      const pending = new Map();
      const post = self.postMessage.bind(self);
      self.postMessage = (message, ...rest) => {
        if (message?.op === 'frame' && message.cid === cid) {
          const frame = JSON.parse(message.text);
          pending.get(frame.id)?.(frame);
          pending.delete(frame.id);
          return;
        }
        return post(message, ...rest);
      };
      let n = 0;
      const rpc = (type, params) =>
        new Promise((resolve, reject) => {
          const id = `tab-links-${++n}`;
          pending.set(id, (frame) =>
            frame.error ? reject(new Error(JSON.stringify(frame.error))) : resolve(frame.result),
          );
          self.dispatchEvent(
            new MessageEvent('message', { data: { op: 'send', cid, text: JSON.stringify({ id, type, params }) } }),
          );
          setTimeout(() => reject(new Error(`${type}: no answer in 15 s`)), 15_000);
        });
      try {
        self.dispatchEvent(new MessageEvent('message', { data: { op: 'connect', cid } }));
        const all = await rpc('perspective.all', {});
        const space = all.find((p) => p.sharedUrl?.endsWith(spaceId));
        if (!space) return `no perspective shares ${spaceId}: ${all.map((p) => p.sharedUrl).join(', ')}`;
        const links = await rpc('perspective.queryLinks', { uuid: space.uuid, predicate });
        return links.map((l) => ({ author: l.author, target: l.data.target }));
      } finally {
        self.dispatchEvent(new MessageEvent('message', { data: { op: 'close', cid } }));
        self.postMessage = post;
      }
    },
    { spaceId, predicate },
  );
}

export async function joinNativeNeighbourhood({ page, shot, createAgent, url0, passphrase }) {
  const native = await nativeSpace('Native Space');
  const console_ = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console_.push(`${m.type()}: ${m.text()}`.slice(0, 600));
  });
  try {
    console.log(`[join] native ${native.did} shared ${native.url} over ${native.linkServer.url}`);
    await createAgent(shot);
    const spaceId = native.url.replace('neighbourhood://', '');
    await page.goto(new URL(`space/${spaceId}`, url0).href);
    // Opening the link loads the page again, so the tab's executor starts again and asks to unlock.
    const join = page.getByRole('button', { name: /^Join( Space)?$/ }).first();
    const unlock = page.locator('browser-agent input[name=passphrase]');
    await join.or(unlock).first().waitFor({ timeout: 120_000 });
    if (await unlock.count()) {
      await shot('unlock');
      await unlock.fill(passphrase);
      await page.locator('browser-agent button[type=submit]').click();
    }
    await join.waitFor({ timeout: 120_000 });
    await shot('invite-link');
    await join.click();
    await page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 180_000 });
    await shot('joined');

    // tab → native: whatever the tab writes into the space reaches the native perspective.
    const fromTab = await until(
      async () => (await native.perspective.get({})).filter((l) => l.author !== native.did),
      (links) => links.length > 0,
      { timeout: 120_000, what: 'a link authored in the tab to reach the native executor' },
    );
    console.log(`[join] native sees ${fromTab.length} link(s) from the tab, e.g. ${fromTab[0].data.predicate}`);

    // native → tab: the link the native agent wrote before it shared the space is in the tab's copy.
    // Read through a second tab of the same origin: it reaches the first tab's executor as a
    // follower (multitab.ts), with the modules the app itself loaded.
    const inTab = await until(
      () => tabLinks(page, spaceId, FROM_NATIVE),
      (links) => Array.isArray(links) && links.some((l) => l.author === native.did),
      { timeout: 120_000, what: "the native agent's link to reach the tab" },
    );
    console.log(`[join] the tab holds the native link: ${inTab[0].target}`);
    await shot('after-sync');
    return { native, fromTab, inTab };
  } catch (error) {
    await shot('failure').catch(() => {});
    console.log(`[join] tab console (last 40):\n${console_.slice(-40).join('\n')}`);
    throw error;
  } finally {
    await native.executor.stop();
    await native.linkServer.close();
  }
}
