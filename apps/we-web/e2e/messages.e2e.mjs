/**
 * Two people messaging each other in the built web app against a real multi-user executor, and a
 * third who shares no space with them writing to one of them.
 *
 * Alma makes a shared space from WE's create-space dialog and Ben joins it from its address, so each
 * is in the other's spaces and Messages offers them to each other. Alma writes, Ben reads and
 * answers, Ben reacts, Alma edits a line and deletes another, and each screen follows the other's.
 * Cleo shares no space with Ben, so what she writes waits under Requests until Ben accepts it.
 *
 * Every line travels as a letter through the node's direct messages and lands in each person's own
 * copy of the conversation, kept in their personal space: nothing here is read from a space both
 * share. All three accounts are on one executor, so one conductor carries every letter; delivery
 * between two machines is not what this tests.
 *
 * Needs `pnpm build:web` and an executor whose seed names a direct-message language
 * (`AD4M_EXECUTOR`, with `AD4M_SEED` and `AD4M_LANGUAGE_SETTINGS` while the language is not
 * published). `pnpm e2e messages` builds and runs it. A seed whose languages are stored in local files
 * (ad4m's test seed) can read them only under the executor's working directory, which is this
 * process's: start the run from that directory. A failed step leaves a screenshot and an ARIA
 * snapshot of every open tab, and the executor's log, in `WE_E2E_ARTIFACTS` (else a temp directory,
 * named in the output).
 */
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ExpressionProof, Link, LinkExpressionInput, LinkQuery, Literal, Perspective } from '@coasys/ad4m';
import * as h from '@we/e2e';

import { dismissNamePrompt } from './steps/space.mjs';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

let executor;
let app;
let browser;
const people = {};
const opened = [];
let space;

/** Made on the first failure, so a green run leaves nothing behind. */
let artifacts;

const step = (title, fn) =>
  it(
    title,
    h.capturing(async (name) => {
      artifacts ??= h.artifactsDir({ prefix: 'we-messages-' });
      const pages = opened.flatMap((d) => d.context.pages().map((page, i) => ({ label: `${d.name}-${i}`, page })));
      await h.captureFailure({ dir: artifacts, name, pages, executor });
      console.log(`messages: artifacts for "${name}" in ${artifacts}`);
    }, fn),
  );

/** What the page says, shadow roots included. */
const text = (page) => page.locator('body').innerText();

const untilText = (page, wanted, what, timeout = 90_000) =>
  h.until(
    () => text(page),
    (t) => t.includes(wanted),
    { timeout, what },
  );

/**
 * The account's app becomes WE's own, the one with Messages: chosen in Settings, as a person does.
 * The build's seed may start people in another app.
 */
async function useWeApp(page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Apps & templates' }).click();
  await page.getByRole('button', { name: 'Toggle options' }).first().click();
  await page.getByRole('option', { name: /^WE\b/ }).first().click();
  // The chosen app is written to the agent's own data before the chrome swaps over.
  await h.sleep(3_000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Messages', exact: true }).first().waitFor({ timeout: 60_000 });
}

/** One person: an account, a device, and a tab on WE's app with their name set. */
async function person(name) {
  const account = await h.signUp(executor, `${name.toLowerCase()}@test.com`);
  const device = await h.device(browser, executor, account, { name });
  opened.push(device);
  const page = await device.tab('app');
  await page.goto(app.url);
  await page.getByRole('textbox', { name: 'Name...', exact: true }).waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page, name);
  await useWeApp(page);
  return { name, account, page };
}

/** Messages, from the rail. */
async function openMessages(page) {
  await page.getByRole('button', { name: 'Messages', exact: true }).first().click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'New message' }).first().waitFor({ timeout: 60_000 });
}

/**
 * A conversation's row in the list, by the last words it shows: its person's name alone would also
 * name the account button in the rail.
 */
const conversationRow = (page, lastWords) => page.getByRole('button', { name: new RegExp(lastWords) }).first();

/** Write a line in the open conversation, as a person does: type it and press Enter. */
async function say(page, line) {
  const box = page.getByRole('textbox', { name: 'Message', exact: true }).first();
  await box.fill(line);
  await box.press('Enter');
}

/**
 * A letter in the shape WE's app sends: one link whose target is a literal of `{ kind, body }`. What
 * Cleo writes is sent this way, from her own client, because her app offers nobody she shares no
 * space with.
 */
async function sendLetter(client, to, kind, body) {
  const link = new LinkExpressionInput();
  link.author = '';
  link.timestamp = new Date().toISOString();
  link.data = new Link({
    source: 'ad4m://self',
    predicate: 'we://letter',
    target: Literal.from({ kind, body }).toUrl(),
  });
  link.proof = new ExpressionProof('', '');
  assert.equal(await client.runtime.friendSendMessage(to, new Perspective([link])), true, 'the node took the letter');
}

before(async () => {
  executor = await h.startExecutor();
  app = await h.serveDist(DIST);
  browser = await h.launchBrowser();
  people.alma = await person('Alma');
  people.ben = await person('Ben');
});

after(async () => {
  for (const device of opened) await device.close().catch(() => {});
  await browser?.close().catch(() => {});
  await app?.close();
  for (const p of Object.values(people)) p.account.client.close?.();
  await executor?.stop();
});

describe('two people messaging, and a stranger asking', () => {
  step('Alma makes a shared space and Ben joins it', async () => {
    const { page, account } = people.alma;
    await page.getByRole('button', { name: 'Create a space', exact: true }).first().click({ timeout: 60_000 });
    await page.getByRole('textbox', { name: 'What is it called?', exact: true }).fill('Allotment');
    // Nothing to set up: a space with no template is enough for two people to share.
    await page.getByRole('radio', { name: /^Nothing to begin with/ }).click();
    await page.getByRole('button', { name: 'Create space', exact: true }).click();
    const perspective = await h.until(
      async () => (await account.client.perspective.all()).find((p) => p.name === 'Allotment' && p.sharedUrl),
      Boolean,
      { timeout: 180_000, what: 'the space to be shared' },
    );
    space = perspective.sharedUrl;
    // The app writes the address onto the space's record after publishing; see `createSpace` in
    // steps/space.mjs for why a page load before that loses it.
    await h.until(
      async () => (await perspective.get(new LinkQuery({ predicate: 'we://url' }))).length,
      (n) => n > 0,
      { timeout: 120_000, what: 'the app to record the address of the space' },
    );

    const ben = people.ben;
    await ben.page.goto(`${app.url}/space/${space.replace('neighbourhood://', '')}`);
    await ben.page
      .getByRole('button', { name: /^Join( Space)?$/ })
      .first()
      .click({ timeout: 120_000 });
    await h.until(
      async () => (await ben.account.client.perspective.all()).find((p) => p.sharedUrl === space),
      Boolean,
      { timeout: 120_000, what: "Ben's copy of the space" },
    );
  });

  step('Alma finds Ben in New message and writes to him', async () => {
    const { page } = people.alma;
    await openMessages(page);
    await page.getByRole('button', { name: 'New message' }).first().click();
    await page.getByRole('textbox', { name: 'To', exact: true }).fill('Ben');
    // Ben is offered once his membership has reached Alma's copy of the space.
    await page.getByRole('button', { name: 'Ben', exact: true }).first().click({ timeout: 120_000 });
    await say(page, 'Seeds arrive Saturday');
    await untilText(page, 'Seeds arrive Saturday', 'the line in Alma’s conversation');
  });

  step('Ben sees it as a conversation, not a request, and answers', async () => {
    const { page } = people.ben;
    await openMessages(page);
    await untilText(page, 'Seeds arrive Saturday', 'Alma’s line in Ben’s list', 120_000);
    assert.ok(!(await text(page)).includes('Requests'), 'Alma shares a space with Ben, so she is no request');
    await conversationRow(page, 'Seeds arrive Saturday').click();
    await say(page, 'I can bring the trays');
    await untilText(people.alma.page, 'I can bring the trays', 'Ben’s answer on Alma’s screen', 120_000);
  });

  step('Ben reacts, and Alma sees the reaction', async () => {
    const { page } = people.ben;
    await page.getByRole('button', { name: 'Message actions' }).first().click();
    await page.getByRole('button', { name: 'React 🎉' }).first().click();
    await people.alma.page.getByRole('button', { name: '🎉 1', exact: true }).first().waitFor({ timeout: 120_000 });
  });

  step('Alma edits her line, and Ben sees the new words', async () => {
    const { page } = people.alma;
    // Alma's own line is the first in the conversation.
    await page.getByRole('button', { name: 'Message actions' }).first().click();
    await page.getByRole('menuitem', { name: 'Edit' }).first().click();
    const box = page.getByRole('textbox', { name: 'Edit message' }).first();
    await box.fill('Seeds arrive Sunday');
    await box.press('Enter');
    await untilText(people.ben.page, 'Seeds arrive Sunday', 'the edit on Ben’s screen', 120_000);
    assert.ok((await text(people.ben.page)).includes('Edited'), 'Ben sees the line was edited');
  });

  step('Alma deletes a line, and it goes from Ben’s screen', async () => {
    const { page } = people.alma;
    await say(page, 'Wrong chat, sorry');
    await untilText(people.ben.page, 'Wrong chat, sorry', 'the line on Ben’s screen', 120_000);
    await page.getByRole('button', { name: 'Message actions' }).last().click();
    await page.getByRole('menuitem', { name: 'Delete' }).first().click();
    await h.until(
      () => text(people.ben.page),
      (t) => !t.includes('Wrong chat, sorry'),
      { timeout: 120_000, what: 'the deleted line to go from Ben’s screen' },
    );
  });

  step('Cleo, who shares no space with Ben, writes; Ben sees a request and accepts it', async () => {
    const cleo = await h.signUp(executor, 'cleo@test.com');
    people.cleo = { name: 'Cleo', account: cleo, page: null };
    const ben = people.ben.account.did;
    const members = [cleo.did, ben].sort();
    await sendLetter(cleo.client, ben, 'message.line', {
      conversation: { key: `direct:${members.join(' ')}`, members },
      key: 'cleo-1',
      text: 'Are the trays spoken for?',
      sentAt: new Date().toISOString(),
    });
    const { page } = people.ben;
    // Back is only drawn where the conversation covers the list, on a narrow window.
    const back = page.getByRole('button', { name: 'Back', exact: true });
    if (await back.count()) await back.first().click();
    await untilText(page, 'Requests', 'a Requests group on Ben’s screen', 120_000);
    await untilText(page, 'Are the trays spoken for?', 'Cleo’s line under Requests');
    await page.getByRole('button', { name: 'Accept', exact: true }).first().click();
    await h.until(
      () => text(page),
      (t) => !t.includes('Requests'),
      { timeout: 60_000, what: 'the request to become a conversation' },
    );
  });
});
