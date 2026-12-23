/**
 * V1 — Space. Alice makes a shared space from the Coasys starter; Bob opens her invite link and joins.
 */
import assert from 'node:assert/strict';

import { createSpace } from '../steps/space.mjs';
import { until, vertical, world } from './context.mjs';
import { shaclNames, spacePerspective } from './dna.mjs';
import { joinButton, openSpacePath, openSpaceSettings, spaceTree, treeRow } from './steps.mjs';

const SPACE = 'Coasys team';

vertical('V1 space: create, invite, join', (v) => {
  let alice, bob, shared, perspective, bobPerspective;

  v.step('Alice creates a shared space from the starter', async () => {
    alice = await v.person('Alice');
    shared = await createSpace(alice.page, alice.account, SPACE);
    assert.match(shared, /^neighbourhood:\/\//, 'the space is a neighbourhood');
    perspective = await spacePerspective(alice.client, shared);
  });

  v.step('the empty space shows its starting state and its tree', async () => {
    const { page } = alice;
    await page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 120_000 });
    await page.getByText('A space starts with a conversation').first().waitFor();
    await page.getByText('Nothing said here yet.', { exact: false }).first().waitFor();
    // Three trees: Knowledge, whose first row is the space itself (it opens the canvas); the Space list
    // (the Feed and the calls); and Social DNA, with a row for "This space".
    for (const row of [/^Feed/, /^Calls/]) {
      await treeRow(page, row).first().waitFor({ timeout: 30_000 });
    }
    await treeRow(page, /\S/, 'Knowledge').first().waitFor({ timeout: 30_000 });
    await treeRow(page, /^This space\b/, 'Social DNA')
      .first()
      .waitFor({ timeout: 30_000 });
    // The members are a strip of faces above the search, not a group of the tree.
    await page.getByRole('button', { name: 'People', exact: true }).first().waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Send to the space' }).waitFor();
  });

  v.step('the starter records exist in the space', async () => {
    const names = await until(
      () => shaclNames(perspective),
      (n) => n.includes('TaskBlock'),
      {
        timeout: 120_000,
        what: 'the starter SHACL shapes',
      },
    );
    for (const shape of ['TaskBlock', 'CollectionBlock', 'TextBlock', 'EventBlock']) {
      assert.ok(names.includes(shape), `${shape} is a shape of the space (has: ${names.join(', ')})`);
    }
    // Made from Coasys's kit, the space is set up for Coasys: its conversation types, in its own vocabulary.
    const coasys = await until(
      () => shaclNames(perspective),
      (n) => ['AgendaItem', 'DiscussionTopic', 'Position', 'Question', 'ActionItem'].every((name) => n.includes(name)),
      { timeout: 60_000, what: 'Coasys’s conversation record types, set up with the space' },
    );
    assert.ok(coasys.includes('Question'), `the space has Coasys's record types (has: ${coasys.join(', ')})`);
    const workflows = await until(
      () => alice.ports.workflows.list(perspective),
      (rows) => ['ConversationTopic', 'Delivery'].every((name) => rows.some((w) => w.name === name)),
      { timeout: 60_000, what: 'the ConversationTopic and Delivery workflows, installed with the space' },
    );
    assert.ok(workflows.some((w) => w.name === 'Delivery'));
    // Social DNA holds a row for each bundle the space has and "This space"; each opens into Shapes,
    // Flows and Views headings, and a shape's page is opened from its row. Rows are opened from the
    // keyboard, as the tree is.
    const { page } = alice;
    await openSpacePath(page, shared, '/dna');
    await treeRow(page, /^This space\b/, 'Social DNA')
      .first()
      .press('ArrowRight', { timeout: 60_000 });
    // The headings are labels over rows, not rows: they are not tree items, so they are found by text.
    // The first is the app's word for record types: Coasys calls them shape types.
    for (const heading of ['Shape types', 'Flows', 'Views']) {
      // Every bundle holds the same headings; the visible one is under the row that was opened.
      await spaceTree(page, 'Social DNA')
        .getByText(heading, { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: 30_000 });
    }
    // WE's vocabulary classes are not in the tree; the page of one is opened by its address.
    await openSpacePath(page, shared, '/dna?dna=model%7CTaskState');
    await page.waitForURL((url) => url.searchParams.get('dna') === 'model|TaskState');
    for (const row of ['To do', 'Doing', 'Done']) {
      await alice.page
        .getByRole('button', { name: new RegExp(`^${row}\\b`) })
        .first()
        .waitFor({ timeout: 60_000 });
    }
  });

  v.step('Space settings show the invite link', async () => {
    const { page } = alice;
    await openSpaceSettings(page, 'About');
    await page.getByText('Anyone with this link can open the space and choose to join it.').waitFor();
    await page
      .getByText(`/space/${shared.replace('neighbourhood://', '')}`)
      .first()
      .waitFor();
  });

  v.step('Bob opens the invite link and joins', async () => {
    bob = await v.person('Bob');
    const { app } = await world();
    await bob.page.goto(`${app.url}/space/${shared.replace('neighbourhood://', '')}`);
    await joinButton(bob.page).click({ timeout: 120_000 });
    bobPerspective = await spacePerspective(bob.client, shared);
    await bob.page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 120_000 });
  });

  /**
   * What the executor says of the space when the members do not show (we#609): the perspective's
   * sync state and who the neighbourhood lists, for both people, and the last requests to the link
   * server that failed or links the executor stopped sending. The screen alone says only that a row never came, and the cause may be a link
   * language that did not sync.
   */
  async function membershipFacts() {
    const facts = {};
    // Each executor has its own local perspective for the space, with its own UUID.
    for (const [name, who, own] of [
      ['alice', alice, perspective],
      ['bob', bob, bobPerspective],
    ]) {
      facts[name] = {
        state: await who.client.perspective
          .byUUID(own?.uuid)
          .then((p) => p?.state ?? null)
          .catch((e) => `unreadable: ${e.message}`),
        otherAgents: await who.client.neighbourhood.otherAgents(own?.uuid).catch((e) => `unreadable: ${e.message}`),
      };
    }
    const { executor } = await world();
    facts.linkServerErrors = executor
      .log()
      .split('\n')
      .filter((line) => line.includes('httpFetch network error') || line.includes('parked it'))
      .slice(-5);
    return facts;
  }

  async function bothSeeTwoMembers() {
    for (const who of [alice, bob]) {
      const { app } = await world();
      await who.page.goto(`${app.url}/space/${shared.replace('neighbourhood://', '')}/people`);
      // The People page lists each member as a card.
      for (const name of ['Alice', 'Bob']) {
        await who.page
          .getByRole('button', { name: new RegExp(`${name}$`) })
          .first()
          .waitFor({ timeout: 180_000 });
      }
    }
    const others = await until(
      () => alice.client.neighbourhood.otherAgents(perspective.uuid),
      (dids) => dids.includes(bob.did),
      { timeout: 120_000, what: "Bob among the space's other agents" },
    );
    assert.ok(others.includes(bob.did));
  }

  v.step('both see two members', async () => {
    try {
      await bothSeeTwoMembers();
    } catch (error) {
      // A new error rather than a longer message on this one: the test reporter prints the stack, which
      // holds the message the error was made with.
      const facts = JSON.stringify(await membershipFacts(), null, 2);
      throw new Error(`${error.message}\nThe executor's view of the space: ${facts}`, { cause: error });
    }
  });

  v.todo('"+ Invite" in the tree: invite people from the space tree');
  v.todo('the agent badge: an agent shows as a member of the space, marked as an agent');
});
