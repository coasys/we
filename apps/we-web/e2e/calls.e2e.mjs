/**
 * One person in a call from several tabs and several devices, in the built web app against a real
 * multi-user executor — the way a person on a hosted node uses it.
 *
 * A browser context is a device and a page in it is a tab (see `@we/e2e`'s `browser.mjs`). The account is one
 * agent throughout: what is under test is how the agent's own tabs and devices see each other and
 * share a call, which nothing with two different agents exercises.
 *
 * Each topology gets its own space, made the way a person makes one: the app switched to Coasys,
 * a shared space created from its starter, and the call started from the Feed's "Start a call".
 * The topology is the space's call config (`setSfuConfig`), which is what decides it for a new call.
 *
 * Needs `pnpm build:web` and the pinned executor (`pnpm ad4m:executor`, or `AD4M_EXECUTOR`); Chrome
 * from `WE_CHROME`, playwright or `/usr/bin/google-chrome`. `pnpm e2e calls` does all three and runs
 * it; `pnpm --filter @we/app-web test:live` only runs it. A failed test leaves a screenshot and an
 * ARIA snapshot of every open tab, and the executor's log, in `WE_E2E_ARTIFACTS` (else a temp
 * directory, named in the output).
 */
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as h from '@we/e2e';

import { createSpace, dismissNamePrompt, inTheCall, openCalls, openSpace } from './steps/space.mjs';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

const REPLACED = 'You joined this call from another tab, so it ended here.';
/** The running call's row in the space tree, under Calls: named by its title and its Live tag. */
const liveCallRow = (page) =>
  page
    .locator('we-tree')
    .getByRole('treeitem', { name: /\bLive$/ })
    .first();

/**
 * Waits for the running call's row. When it does not appear, the error says what the tab shows — its
 * tree and its text — so a failure says whether the tab never got the call or showed it under another
 * name (we#613: the wait ended after 60 s with only the locator in the message).
 */
async function untilLiveCallRow(page, timeout = 60_000) {
  try {
    // The tree starts with every row closed: the call's row is under Calls.
    await openCalls(page);
    await liveCallRow(page).waitFor({ timeout });
  } catch (error) {
    const tree = await page
      .locator('we-tree')
      .first()
      .innerText({ timeout: 2_000 })
      .catch((e) => `no tree: ${e.message}`);
    const body = await text(page).catch((e) => `no text: ${e.message}`);
    error.message += `\nThe tab's tree:\n${tree}\nThe tab's text (first 2000 characters):\n${body.slice(0, 2_000)}`;
    throw error;
  }
}

/** Join the call running in the open space: its Live row opens the call's page, which has the way in. */
async function joinFromTree(page) {
  await openCalls(page);
  await liveCallRow(page).click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Join', exact: true }).first().click({ timeout: 30_000 });
}

/** What the page says, shadow roots included. */
const text = (page) => page.locator('body').innerText();

/** The account's app becomes Coasys, so a space created next starts as one. */
async function useCoasys(page, app) {
  await page.goto(app.url);
  await page.getByRole('textbox', { name: 'Name...' }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Apps & templates' }).click();
  await page.getByRole('button', { name: 'Toggle options' }).first().click();
  await page
    .getByRole('option', { name: /Coasys/ })
    .first()
    .click();
  // The chosen app is written to the agent's own data before the chrome swaps over.
  await h.sleep(3_000);
  await page.keyboard.press('Escape');
}

const waitInCall = (page, n, what) =>
  h.until(
    () => inTheCall(page),
    (count) => count === n,
    { timeout: 90_000, what },
  );

/** Every shown video decodes frames, and there are `n` of them. */
const waitVideos = (page, n, what) =>
  h.until(
    () => h.videoFlow(page),
    (videos) => videos.length === n && videos.every((v) => v.width > 0 && v.frames > 0),
    { timeout: 90_000, what },
  );

const leaveCall = (page) => page.locator('we-icon[name="phone-x"]').first().click();

/** A call starts with the camera off; this turns it on from the call bar, as a person does. */
const cameraOn = (page) =>
  page.getByRole('button', { name: 'Turn camera on', exact: true }).first().click({ timeout: 30_000 });

let executor;
let app;
let browser;
let account;
const opened = [];

/** Made on the first failure, so a green run leaves nothing behind. */
let artifacts;

/** `it`, leaving a screenshot and an ARIA snapshot of every open tab and the executor's log when it fails. */
const step = (title, fn) =>
  it(
    title,
    h.capturing(async (name) => {
      artifacts ??= h.artifactsDir({ prefix: 'we-calls-' });
      const pages = opened.flatMap((d) => d.context.pages().map((page, i) => ({ label: `${d.name}-${i}`, page })));
      await h.captureFailure({ dir: artifacts, name, pages, executor });
      console.log(`calls: artifacts for "${name}" in ${artifacts}`);
    }, fn),
  );

before(async () => {
  executor = await h.startExecutor();
  app = await h.serveDist(DIST);
  browser = await h.launchBrowser();
  account = await h.signUp(executor, 'calls@test.com');
  const setup = await h.device(browser, executor, account, { name: 'setup' });
  opened.push(setup);
  await useCoasys(await setup.tab('settings'), app);
});

after(async () => {
  for (const device of opened) await device.close().catch(() => {});
  await browser?.close().catch(() => {});
  await app?.close();
  // An SDK client that has read a value reconnects for ever once the executor has gone, which would
  // keep the test process alive after the last test.
  account?.client.close?.();
  await executor?.stop();
});

for (const [topology, mode] of [
  ['sfu', 'designated'],
  ['mesh', 'mesh'],
]) {
  describe(`one agent's tabs and devices in a call (${topology})`, () => {
    let space;
    let laptop;
    let phone;
    let tabA;
    let tabB;
    let phoneTab;

    before(async () => {
      laptop = await h.device(browser, executor, account, { name: `${topology}-laptop` });
      phone = await h.device(browser, executor, account, { name: `${topology}-phone` });
      opened.push(laptop, phone);
      const page = await laptop.tab('setup');
      await page.goto(app.url);
      space = await createSpace(page, account, `Calls ${topology}`, mode);
      await page.close();

      tabA = await laptop.tab('A');
      await openSpace(tabA, app, space);
      await tabA.getByRole('button', { name: 'Start a call' }).first().click();
      await waitInCall(tabA, 1, 'tab A in its call');
    });

    after(() => {
      if (process.env.WE_LIVE_VERBOSE) console.log([...laptop.logs, ...phone.logs].join('\n'));
    });

    step('a second tab sees the call the first tab is in', async () => {
      tabB = await laptop.tab('B');
      await openSpace(tabB, app, space);
      await untilLiveCallRow(tabB);
    });

    step('joining from the second tab moves the call there, and the first lets go', async () => {
      await joinFromTree(tabB);
      await waitInCall(tabB, 1, 'tab B in the call');
      await cameraOn(tabB);
      await h.until(
        () => text(tabA),
        (t) => t.includes(REPLACED),
        {
          timeout: 60_000,
          what: 'tab A to say the call moved to another tab',
        },
      );
      assert.equal(await inTheCall(tabA), null, 'tab A is out of the call');
      await h.until(
        () => h.openConnections(tabA),
        (n) => n === 0,
        {
          timeout: 30_000,
          what: 'tab A to close every peer connection',
        },
      );
    });

    step("a second device of the same agent joins beside the first, each showing the other's tile", async () => {
      phoneTab = await phone.tab('C');
      await openSpace(phoneTab, app, space);
      await untilLiveCallRow(phoneTab);
      await joinFromTree(phoneTab);
      await cameraOn(phoneTab);
      await waitInCall(phoneTab, 2, 'the second device to count both devices');
      await waitInCall(tabB, 2, 'the first device to count both devices');
      await waitVideos(phoneTab, 2, 'two tiles with moving video on the second device');
      await waitVideos(tabB, 2, 'two tiles with moving video on the first device');
    });

    /** What the open connections of `page` send of `kind`, as `[enabled, live]` pairs. */
    const sending = async (page, kind) =>
      (await h.sentTracks(page))
        .filter((pc) => pc.state !== 'closed')
        .flatMap((pc) => pc.senders.filter((s) => s.kind === kind))
        .map((s) => s.enabled && s.live);

    step('mute stops the microphone being sent, and camera off the picture, to the other device', async () => {
      // A call starts muted, as it starts with the camera off (`cameraOn` above): the microphone is
      // turned on the way a person does, and is then heard before it is silenced.
      await tabB.getByRole('button', { name: 'Unmute', exact: true }).first().click({ timeout: 30_000 });
      await h.until(
        () => sending(tabB, 'audio'),
        (sent) => sent.some(Boolean),
        { what: 'the microphone to be sent after unmuting' },
      );
      assert.ok((await sending(tabB, 'video')).some(Boolean), 'the camera is sent before turning it off');

      await tabB.getByRole('button', { name: 'Mute', exact: true }).first().click({ timeout: 30_000 });
      await tabB.getByRole('button', { name: 'Unmute', exact: true }).first().waitFor({ timeout: 30_000 });
      await h.until(
        () => sending(tabB, 'audio'),
        (sent) => !sent.some(Boolean),
        { timeout: 15_000, what: 'no open connection to send an enabled microphone after muting' },
      );

      await tabB.getByRole('button', { name: 'Turn camera off', exact: true }).first().click({ timeout: 30_000 });
      await tabB.getByRole('button', { name: 'Turn camera on', exact: true }).first().waitFor({ timeout: 30_000 });
      await h.until(
        () => sending(tabB, 'video'),
        (sent) => !sent.some(Boolean),
        { timeout: 15_000, what: 'no open connection to send an enabled camera after turning it off' },
      );

      // The camera back on, so the steps after this find the call as they left it.
      await tabB.getByRole('button', { name: 'Turn camera on', exact: true }).first().click({ timeout: 30_000 });
    });

    step('the second device hanging up leaves the first in the call', async () => {
      assert.ok((await h.openConnections(phoneTab)) > 0, 'the second device holds a connection while in the call');
      await leaveCall(phoneTab);
      await h.until(
        () => inTheCall(phoneTab),
        (n) => n === null,
        { what: 'the second device out of the call' },
      );
      await h.until(
        () => h.openConnections(phoneTab),
        (n) => n === 0,
        { timeout: 30_000, what: 'the second device to close every peer connection' },
      );
      await h.until(
        () => sending(phoneTab, 'audio'),
        (sent) => sent.length === 0,
        { timeout: 30_000, what: 'the second device to send nothing' },
      );
      await waitInCall(tabB, 1, 'the first device counting only itself');
      // Long enough for a teardown that was going to follow the other device out to have done so.
      await h.sleep(8_000);
      assert.equal(await inTheCall(tabB), 1, 'the first device is still in the call');
      assert.ok(!(await text(tabB)).includes(REPLACED), 'the first device was not told the call moved');
      await waitVideos(tabB, 1, "the first device's own video still moving");
    });
  });
}
