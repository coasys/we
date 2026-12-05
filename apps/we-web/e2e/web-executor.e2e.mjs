/**
 * WE on ADAM in the browser tab (ADAM Connect "Run ADAM in this browser", coasys/ad4m#2100).
 *
 * Needs a Connect with browser mode — the pinned one resolves the executor's files itself from
 * `@coasys/ad4m-executor` (its own commit's snapshot, or the npm tarball of its version). To try an
 * unreleased Connect, `node scripts/link-local-connect.mjs <ad4m>` (nothing of that link is
 * committed). Then serve the app (`pnpm dev`, or a production build) and run:
 *
 *   WE_URL=http://127.0.0.1:5173/ pnpm --filter @we/app-web test:web-executor
 *
 * WE_SHOTS=<dir> writes a screenshot per step.
 *
 *   1. space: create the agent in the tab, create a space, reload, unlock, the space is still there.
 *   2. shared space: a space created with "shared" on gets a neighbourhood URL. Skipped by default
 *      (WE_WEB_EXEC_SHARED=1 runs it). Connect reads `mainnet_seed.json` out of the executor
 *      package it fetches (ad4m#2107), so no env var is needed. Use `corsForStores` for the
 *      Cloudflare stores
 *      (production CORS not fixed yet). ad4m#2105 adds `language.applyTemplate` to the web executor.
 *   3. join a native space: a native executor (AD4M_EXECUTOR) and the ad4m checkout's link-server
 *      (AD4M_REPO, `link-server/dist` built) share a space through the server link language, the
 *      way SpaceStore does; WE in the tab opens the invite link and joins, and links go both ways.
 *      WE_WEB_EXEC_JOIN=1 runs it. See `web-executor-join.mjs`.
 *   4. both-way browser: context A (browser) creates a shared space, context B (a separate browser
 *      profile, also ADAM in browser) joins via the invite link, A posts and B sees it, B posts
 *      and A sees it. Both use the mainnet seed from the asset dir and the link-server from the
 *      seed's `linkServerUrl`. WE_WEB_EXEC_BOTH=1 runs it.
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { launchBrowser } from '@we/e2e/browser';
import { corsForStores, joinBrowserNeighbourhood, joinNativeNeighbourhood } from './web-executor-join.mjs';

const URL0 = process.env.WE_URL ?? 'http://127.0.0.1:5173/';
const SHOTS = process.env.WE_SHOTS;
const PASS = 'we-e2e-passphrase';

let browser;
before(async () => {
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
});

function shooter(page, prefix) {
  let n = 0;
  return async (name) => {
    if (!SHOTS) return;
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(SHOTS, `${prefix}-${String(++n).padStart(2, '0')}-${name}.png`) });
  };
}

/** Opens WE and creates an agent in this context's tab. */
async function createAgent(page, shot, name) {
  await page.goto(URL0);
  const option = page.locator('[data-testid=run-in-browser]');
  await option.or(page.getByText('Open your spaces')).first().waitFor({ timeout: 30_000 });
  if (!(await option.count())) await page.getByText('Open your spaces').first().click();
  await option.waitFor({ timeout: 30_000 });
  await shot('connect-options');
  await option.click();
  await page.locator('browser-agent input[name=repeat]').waitFor({ timeout: 60_000 });
  await page.locator('browser-agent input[name=passphrase]').fill(PASS);
  await page.locator('browser-agent input[name=repeat]').fill(PASS);
  await shot('create-agent');
  await page.locator('browser-agent button[type=submit]').click();
  await page.getByText('Your Spaces').first().waitFor({ timeout: 90_000 });
  const field = page.getByRole('textbox', { name: 'Name...', exact: true });
  await field.waitFor({ timeout: 15_000 }).catch(() => {});
  if (await field.count()) {
    await field.fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
    await field.waitFor({ state: 'hidden', timeout: 15_000 });
  }
  await shot('home');
}

async function createSpace(page, shot, name, shared) {
  await page
    .getByRole('button', { name: /^(Create a space|Add a space)$/ })
    .first()
    .click();
  const menu = page.getByRole('menuitem', { name: 'Create a space' });
  if (await menu.count()) await menu.click();
  await page.getByRole('textbox', { name: 'Space name...' }).fill(name);
  // The drawn `we-switch`, not its visually hidden input (see steps/space.mjs).
  const drawn = page.locator('we-switch').first();
  if ((await drawn.getByRole('switch').evaluate((el) => el.checked)) !== shared) await drawn.click();
  await shot('create-space');
  await page.getByRole('button', { name: 'Create Space' }).click();
  await page.getByText(name).first().waitFor({ timeout: 120_000 });
  await shot('space-created');
}

describe('WE on the web executor', () => {
  it('creates a space that survives reload + unlock', async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    try {
      const page = await context.newPage();
      const shot = shooter(page, 'space');
      await createAgent(page, shot, 'Alice');
      await createSpace(page, shot, 'Browser Space', false);
      await page.reload();
      const pass = page.locator('browser-agent input[name=passphrase]');
      await pass.waitFor({ timeout: 60_000 });
      assert.equal(await page.locator('browser-agent input[name=repeat]').count(), 0, 'reload asks to create again');
      await shot('unlock');
      await pass.fill(PASS);
      await page.locator('browser-agent button[type=submit]').click();
      await page.getByText('Browser Space').first().waitFor({ timeout: 90_000 });
      await shot('after-unlock');
    } finally {
      await context.close();
    }
  });

  it(
    'shares a space as a neighbourhood',
    {
      skip:
        process.env.WE_WEB_EXEC_SHARED !== '1' &&
        'needs WE_WEB_EXEC_SHARED=1 (ad4m#2105: language.applyTemplate on the web executor; mainnet seed auto-loaded via ad4m#2103)',
    },
    async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        if (process.env.WE_WEB_EXEC_STORE_CORS !== '0') await corsForStores(context);
        const page = await context.newPage();
        const shot = shooter(page, 'shared');
        const failures = [];
        page.on(
          'console',
          (m) => m.type() === 'error' && /sharing a space failed/.test(m.text()) && failures.push(m.text()),
        );
        await createAgent(page, shot, 'Alice');
        await createSpace(page, shot, 'Shared Browser Space', true);
        await page.waitForTimeout(15_000);
        assert.deepEqual(failures, [], 'SpaceStore could not share the space');
      } finally {
        await context.close();
      }
    },
  );

  it(
    'two browser agents exchange links in a shared space (both-way)',
    {
      skip:
        process.env.WE_WEB_EXEC_BOTH !== '1' &&
        'needs WE_WEB_EXEC_BOTH=1; both executors use the mainnet seed from the asset dir and the link-server from the seed',
    },
    async () => {
      // Context A: create agent and shared space.
      const contextA = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      if (process.env.WE_WEB_EXEC_STORE_CORS !== '0') await corsForStores(contextA);
      const pageA = await contextA.newPage();
      const shotA = shooter(pageA, 'we-share-join-a');
      await createAgent(pageA, shotA, 'Alice');
      await createSpace(pageA, shotA, 'Both Ways Space', true);
      // Wait for SpaceStore to publish the neighbourhood.
      await pageA.waitForTimeout(20_000);
      const pageAUrl = pageA.url();
      const spaceId = new URL(pageAUrl).pathname.replace(/^\/space\//, '');
      assert.ok(spaceId && spaceId !== pageAUrl, `page URL did not contain a space id: ${pageAUrl}`);
      await shotA('shared-url');
      console.log(`[both] A shared space: neighbourhood://${spaceId}`);

      // Context B: create agent and join A's space.
      const contextB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      if (process.env.WE_WEB_EXEC_STORE_CORS !== '0') await corsForStores(contextB);
      const pageB = await contextB.newPage();
      const shotB = shooter(pageB, 'we-share-join-b');
      await createAgent(pageB, shotB, 'Bob');

      try {
        const result = await joinBrowserNeighbourhood({
          pageA,
          pageB,
          shotA,
          shotB,
          spaceId,
          url0: URL0,
          passphrase: PASS,
        });
        console.log(
          `[both] PASS: B sees ${result.inB.length} link(s) from A, A sees ${result.inA.length} link(s) from B`,
        );
      } finally {
        await contextA.close();
        await contextB.close();
      }
    },
  );

  it(
    'joins a space a native executor shared over a link server',
    {
      skip:
        process.env.WE_WEB_EXEC_JOIN !== '1' &&
        'needs a native executor (AD4M_EXECUTOR) and the ad4m checkout (AD4M_REPO); WE_WEB_EXEC_JOIN=1 runs it',
    },
    async () => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      try {
        if (process.env.WE_WEB_EXEC_STORE_CORS !== '0') await corsForStores(context);
        const page = await context.newPage();
        await joinNativeNeighbourhood({
          page,
          shot: shooter(page, 'join'),
          createAgent: (shot) => createAgent(page, shot, 'Bob'),
          url0: URL0,
          passphrase: PASS,
        });
      } finally {
        await context.close();
      }
    },
  );
});
