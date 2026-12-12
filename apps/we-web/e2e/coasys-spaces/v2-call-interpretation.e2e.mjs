/**
 * V2 — Call → transcript → interpretation. With the social DNA package installed and its classes chosen
 * as what new calls look for, Alice starts a call; what is said lands in the transcript; interpretation
 * makes records of the package's classes, linked to the call, that show on the canvas in the view of
 * the call's one node, and in the Feed; Alice accepts one; she leaves, and the call stops showing as live.
 */
import assert from 'node:assert/strict';

import { getEntityForDataset } from '@we/backend-ad4m';

import { createSpace } from '../steps/space.mjs';
import { leaveCall, startCall, stopTranscribing, typeIntoCall, unmute, untilHeard, watchCall } from './call.mjs';
import {
  CALL_NODE,
  callView,
  dropPointOnCanvas,
  feedPositions,
  openCall,
  parkCallStage,
  pointOnCard,
} from './canvas.mjs';
import { SLOW, STUB, until, vertical, world } from './context.mjs';
import { DNA, installDnaThroughUi, linked, spacePerspective } from './dna.mjs';
import { HEARD, LINES } from './stub-llm.mjs';
import {
  acceptInInspector,
  enableTargets,
  FEED_BUG,
  expectedRecords,
  openSpacePath,
  treeRow,
  untilInterpreted,
} from './steps.mjs';

const SPACE = 'Sync rebuild';

vertical('V2 call: transcript, interpretation, accept, leave', (v) => {
  let alice, shared, perspective, callId;
  const found = new Map();

  v.step('Alice installs the social DNA package into her space', async () => {
    alice = await v.person('Alice');
    shared = await createSpace(alice.page, alice.account, SPACE, 'mesh');
    perspective = await spacePerspective(alice.client, shared);
    await openSpacePath(alice.page, shared);
    await installDnaThroughUi(alice, SPACE, perspective);
  });

  v.step("the package's classes are what new calls look for", async () => {
    await enableTargets(
      alice.page,
      DNA.classes.map((c) => c.name),
      perspective,
    );
  });

  v.step('Alice starts a call, and it shows as live in the tree', async () => {
    callId = await startCall(alice.page);
    assert.match(callId, /^ad4m:\/\//);
    await treeRow(alice.page, /^Calls 1/).waitFor({ timeout: 60_000 });
    await treeRow(alice.page, 'Call Live').waitFor({ timeout: 60_000 });
  });

  v.step('what is said lands in the transcript', async () => {
    const lines = Object.values(LINES);
    if (STUB) {
      await watchCall(alice, perspective, callId);
      await typeIntoCall(alice, perspective, callId, lines);
    }
    await treeRow(alice.page, 'Call Live').click();
    if (STUB) {
      for (const line of lines) await alice.page.getByText(line).first().waitFor({ timeout: SLOW });
      return;
    }
    // The stored lines hold a word of each recorded line — words the space's name and the page's
    // controls do not, so only the transcript can pass this. The speech model's spelling, not the script's.
    // The microphone is off until this press, so the recording has not started yet.
    await unmute(alice.page);
    const said = await untilHeard(perspective, callId, HEARD, SLOW);
    // The fake microphone plays its recording in a loop; every line is in, so it stops here, and
    // interpretation reads one pass of the recording rather than a transcript that grows without end.
    await stopTranscribing(alice.page);
    // On the screen: a stored line that holds one of the heard words, exactly as the speech model wrote it.
    const line = said.find((t) => HEARD.some((word) => t.toLowerCase().includes(word)));
    assert.ok(line, `a stored line holds one of ${HEARD.join(', ')} (${JSON.stringify(said)})`);
    await alice.page.getByText(line.trim()).first().waitFor({ timeout: SLOW });
  });

  v.step("interpretation makes records of the package's classes, linked to the call", async () => {
    await untilInterpreted(perspective, callId, found, STUB ? expectedRecords() : null);
    if (STUB) {
      const asked = (await world()).stub.passes().flatMap((p) => p.input.classes.map((c) => c.name));
      for (const cls of DNA.classes) assert.ok(asked.includes(cls.name), `interpretation asked for ${cls.name}`);
    }
    const all = [...found.values()].flat();
    // The executor writes the records; the client that registered the watch links them to the call
    // when it hears the pass end, a moment later (`processed`, interpretationAdapter.ts).
    const joined = await until(
      () => Promise.all(all.map((r) => linked(perspective, r.id, callId))),
      (j) => (STUB ? j.every(Boolean) : j.some(Boolean)),
      { timeout: 60_000, what: 'the interpreted records to be linked to the call' },
    ).catch(() => Promise.all(all.map((r) => linked(perspective, r.id, callId))));
    assert.ok(joined.some(Boolean), 'an interpreted record is linked to the call');
    if (STUB) assert.ok(joined.every(Boolean), 'every interpreted record is linked to the call');
  });

  v.step("the found records show on the canvas, in the view of the call's one node", async () => {
    const titles = STUB ? expectedRecords().map((r) => r.title) : [[...found.values()].flat()[0].title];
    await alice.page.getByRole('button', { name: 'Canvas', exact: true }).click();
    const feed = alice.page.locator('.we-graph').first();
    await feed.locator(CALL_NODE).first().waitFor({ timeout: SLOW });
    assert.equal(await feed.locator(CALL_NODE).count(), 1, 'one node for the one call');
    // This is the call's own page, so its view is open without a press.
    // In the view's own element: the Interpretation panel lists the same titles.
    const view = callView(alice.page);
    for (const title of titles) await view.getByText(title).first().waitFor({ timeout: SLOW });
    // The call's stage floats over the lower part of the canvas, where a card may sit: park it.
    await parkCallStage(alice.page);
  });

  v.step(
    'an interpreted record placed on the canvas stays there, and the canvas still loads when it is opened again',
    async () => {
      const pick = STUB ? expectedRecords()[0] : null;
      const record = STUB ? found.get(pick.cls).find((r) => r.title === pick.title) : [...found.values()].flat()[0];
      const card = () =>
        alice.page
          .locator('.we-graph__node--card')
          .filter({ hasText: record.title })
          .locator('.we-graph__card')
          .first();
      // The page's console from here: the canvas warns when it cannot read or watch its placements.
      const mark = alice.device.logs.length;
      // Dragging a card in the call's view is how a person arranges it there. The press is on the canvas
      // surface, at a point on the card.
      await card().waitFor({ timeout: SLOW });
      const feed = await feedPositions(alice.page);
      const from = await pointOnCard(alice.page, card(), record.title);
      await alice.page.mouse.move(from.x, from.y);
      await alice.page.mouse.down();
      // Released on this canvas's surface: over the view's title bar the drop goes to the Feed canvas instead.
      const to = await dropPointOnCanvas(alice.page, card(), from);
      await alice.page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 8 });
      await alice.page.mouse.move(to.x, to.y, { steps: 8 });
      await alice.page.mouse.up();
      // Stored: a Placement of the call names the record as its node, and no other canvas holds one.
      const naming = async (query) => {
        const rows = await getEntityForDataset('Placement', perspective).findAll(perspective, query);
        return rows.filter((row) => [row.node].flat().includes(record.id)).length;
      };
      const onCall = () => naming({ parent: { id: callId, relation: 'children', entity: 'CollectionBlock' } });
      await until(onCall, Boolean, { timeout: 60_000, what: `a placement of "${record.title}" under the call` });
      assert.equal(await naming(), await onCall(), 'the move wrote no placement outside the call');
      assert.deepEqual(await feedPositions(alice.page), feed, 'the move in the call view moved nothing on the Feed');

      // Opened again: the page and back, which keeps the call going, so the canvas reads its placements anew.
      await alice.page.getByRole('button', { name: 'Page', exact: true }).click();
      await alice.page.locator('.we-graph').first().waitFor({ state: 'detached', timeout: 30_000 });
      await alice.page.getByRole('button', { name: 'Canvas', exact: true }).click();
      await openCall(alice.page);
      await card().waitFor({ timeout: SLOW });
      // The read that failed refused with a warning, and every placement went with it: give it its time.
      await alice.page.waitForTimeout(5_000);
      const refused = alice.device.logs
        .slice(mark)
        .filter((line) => /canvas: cannot read|\[graph\] cannot (read|watch)/.test(line));
      assert.deepEqual(refused, [], 'the canvas read its placements without a warning');
      assert.ok(await card().isVisible(), `"${record.title}" still shows as a card on the canvas`);
    },
  );

  v.todo(`the found records show in the Feed: ${FEED_BUG}`);

  v.step('Alice accepts a suggestion, and it is no longer pending', async () => {
    const pick = STUB ? expectedRecords()[0] : null;
    const record = STUB ? found.get(pick.cls).find((r) => r.title === pick.title) : [...found.values()].flat()[0];
    const type = [...found.entries()].find(([, list]) => list.some((r) => r.id === record.id))?.[0];
    await acceptInInspector(alice, perspective, { ...record, type });
  });

  v.step('Alice leaves, and the call stops showing as live', async () => {
    await leaveCall(alice.page);
    await until(
      () => treeRow(alice.page, 'Call Live').count(),
      (n) => n === 0,
      {
        timeout: 120_000,
        what: 'the call to stop showing as live',
      },
    );
  });

  v.todo('the "Big picture" graph: what the call found, with its tags');
});
