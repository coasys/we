/**
 * V2 — Call → transcript → interpretation. With the social DNA package installed and its classes chosen
 * as what new calls look for, Alice starts a call; what is said lands in the call page's Transcript
 * drawer; interpretation makes records of the package's classes, linked to the call, that show on "This
 * call", the canvas of the call she is in, and in the Feed; Alice accepts one; she leaves, and the call
 * stops showing as live.
 */
import assert from 'node:assert/strict';

import { getEntityForDataset } from '@we/backend-ad4m';

import { createSpace } from '../steps/space.mjs';
import { leaveCall, startCall, stopTranscribing, typeIntoCall, unmute, untilHeard, watchCall } from './call.mjs';
import {
  canvasButton,
  dropPointOnCanvas,
  fitView,
  openCallPage,
  openDrawer,
  pathStripReads,
  pointOnCard,
  shoot,
  showCanvas,
  showFeed,
  showThisCall,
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
  spaceTree,
  openCalls,
  openKnowledge,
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
    // The tree starts closed: the call is a row of Calls, once it is opened.
    await openCalls(alice.page);
    await treeRow(alice.page, 'Call Live').waitFor({ timeout: 60_000 });
  });

  v.step('what is said lands in the transcript', async () => {
    const lines = Object.values(LINES);
    if (STUB) {
      await watchCall(alice, perspective, callId);
      await typeIntoCall(alice, perspective, callId, lines);
    }
    // The call's page holds the stage; what is said is in the Transcript drawer, opened from the header.
    await openCallPage(alice.page);
    await openDrawer(alice.page, 'Transcript');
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

  v.step('the found records show on "This call", the canvas of the call Alice is in', async () => {
    const titles = STUB ? expectedRecords().map((r) => r.title) : [[...found.values()].flat()[0].title];
    await showThisCall(alice.page);
    // In the canvas's own element: the Interpretation drawer lists the same titles.
    const canvas = alice.page.locator('.we-graph').first();
    for (const title of titles) await canvas.getByText(title).first().waitFor({ timeout: SLOW });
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
      // Dragging a card on "This call" is how a person arranges it there. The press is on the canvas
      // surface, at a point on the card.
      await card().waitFor({ timeout: SLOW });
      const from = await pointOnCard(alice.page, card(), record.title);
      await alice.page.mouse.move(from.x, from.y);
      await alice.page.mouse.down();
      // Released on this canvas's surface.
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

      // Opened again: the Feed and back to the call's canvas, which keeps the call going, so the canvas
      // reads its placements anew.
      await showFeed(alice.page);
      await alice.page.locator('.we-graph').first().waitFor({ state: 'detached', timeout: 30_000 });
      await openCallPage(alice.page);
      await showThisCall(alice.page);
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

  // What follows is the call's canvas and the space's: the call's rows in the tree, a card linked to the
  // space canvas, all of them linked, and the space canvas drawing them with the connection between two.
  const recordOf = (pick) => ({
    ...found.get(pick.cls).find((r) => r.title === pick.title),
    type: pick.cls,
  });
  const space = () => ({ cards: expectedRecords().slice(0, 3).map(recordOf) });

  v.step(
    'two records the call found are connected, and the tree under "Space canvas" lists them, placed or not',
    async () => {
      if (!STUB) return;
      const [a, b] = space().cards;
      // The stub's script makes no connection, so Alice's is written as the canvas's own "connect" gesture
      // writes it: a Relationship of two records, their types beside them.
      await getEntityForDataset('Relationship', perspective).create(perspective, {
        source: a.id,
        target: b.id,
        sourceType: a.type,
        targetType: b.type,
        label: 'leads to',
        connection: `${a.title} → ${b.title}: leads to`,
      });
      // The tree draws a connected card; one filed in the space is a row whether or not anyone placed it.
      // The tree starts closed: the rows are opened (all the way down: a record's children are its rows) until the card shows.
      for (const card of [a, b]) {
        await until(
          async () => {
            await openKnowledge(alice.page);
            return treeRow(alice.page, card.title, 'Knowledge').count();
          },
          (n) => n > 0,
          { timeout: 30_000, what: `"${card.title}" under "Space canvas"` },
        ).catch(async () => {
          const tree = await spaceTree(alice.page, 'Knowledge')
            .ariaSnapshot()
            .catch(() => 'no snapshot');
          assert.fail(`"${card.title}" is not listed under "Space canvas" in the tree.\nThe tree: ${tree}`);
        });
      }
      await shoot(alice.page, 'tree-under-root');
    },
  );

  v.step('the call row opens into Transcript, Interpretation and Canvas, and Canvas is the call canvas', async () => {
    const row = treeRow(alice.page, 'Call Live');
    await row.waitFor({ timeout: 60_000 });
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.locator('[part="caret"]').click();
    for (const part of ['Transcript', 'Interpretation', 'Canvas']) {
      await treeRow(alice.page, part).first().waitFor({ timeout: 30_000 });
    }
    await shoot(alice.page, 'call-rows');
    await treeRow(alice.page, 'Canvas').first().click();
    await alice.page.waitForURL(/[?&]canvas=call\b/, { timeout: 30_000 });
    assert.ok(
      await pathStripReads(alice.page, [SPACE, 'Call', 'Canvas']),
      `the path strip reads "${SPACE} › Call › Canvas"`,
    );
    await shoot(alice.page, 'call-canvas-path');
  });

  v.step('Alice accepts the other finds, so every card can be linked', async () => {
    if (!STUB) return;
    // The first is accepted above; a find nobody has agreed is not linked. They are on the call's canvas,
    // which the page above shows. A card can lie under the sidebar, so the view is fitted to all of them first,
    // with the canvas's own button.
    for (const card of space().cards.slice(1)) {
      await fitView(alice.page);
      await acceptInInspector(alice, perspective, card, { open: null });
    }
  });

  let spaceCanvas;
  const placedOn = async (canvas, id) => {
    const rows = await getEntityForDataset('Placement', perspective).findAll(perspective, {
      parent: { id: canvas, relation: 'children', entity: 'CollectionBlock' },
    });
    return rows.filter((row) => [row.node].flat().includes(id)).length;
  };

  v.step('one card selected on the call canvas is linked to the space canvas, with a toast', async () => {
    if (!STUB) return;
    const [landmark] = await getEntityForDataset('SpaceLandmark', perspective).findAll(perspective, {
      where: { name: 'canvas' },
    });
    spaceCanvas = [landmark.node].flat()[0];
    assert.ok(spaceCanvas, 'the space has a canvas landmark');
    const [, one] = space().cards;
    const card = alice.page
      // By class too: the stub writes a Task and an ActionItem from the one line.
      .locator(`.we-graph__node--card[data-type="${one.type}"]`)
      .filter({ hasText: one.title })
      .locator('.we-graph__card')
      .first();
    // The surface takes the press, at the card's place, as a person's does (see openOnCanvas).
    await fitView(alice.page);
    const { x, y } = await pointOnCard(alice.page, card, one.title);
    await alice.page.mouse.click(x, y);
    await canvasButton(alice.page, 'Link to space canvas').click();
    await alice.page
      .getByText('Linked 1 card to the space canvas.', { exact: true })
      .first()
      .waitFor({ timeout: 30_000 });
    await shoot(alice.page, 'link-one-toast');
    await until(() => placedOn(spaceCanvas, one.id), Boolean, {
      timeout: 60_000,
      what: `"${one.title}" placed on the space canvas`,
    });
    assert.equal(await placedOn(callId, one.id), 0, 'no placement of the call was written for it; it is only linked');
  });

  v.step('Link all puts the rest of the call canvas on the space canvas, with a toast', async () => {
    if (!STUB) return;
    const rest = space().cards.filter((_, i) => i !== 1);
    // What the call found and nobody has agreed is still a `create` proposal in the dataset: read now, before
    // the press, because those are exactly the records the write must leave off. The space holds one call, so
    // every proposal is one of its finds; a connection is not a card, so it is never counted. Those not yet on
    // the space canvas are the ones the write skips, and the toast must say exactly that many.
    const proposals = await alice.ports.interpretation.proposals(perspective);
    const suggested = proposals.filter((p) => p.kind === 'create' && p.entity !== 'Relationship').map((p) => p.id);
    const left = [];
    for (const id of suggested) if (!(await placedOn(spaceCanvas, id))) left.push(id);
    assert.ok(left.length > 0, 'the call still holds suggestions nobody has agreed, which Link all must leave off');
    const said = new RegExp(
      `^Linked ${rest.length} cards to the space canvas\\. ${left.length} suggestions? waits? for review\\.$`,
    );
    await canvasButton(alice.page, 'Link all to space canvas').click();
    // The toast of the one card linked above may still be on screen, so the wait is for this one's own words.
    await alice.page.getByText(said).first().waitFor({ timeout: 30_000 });
    await shoot(alice.page, 'link-all-toast');
    // Left off the canvas, not merely left unsaid: those same suggestions are not placed on it.
    for (const id of left) {
      assert.equal(await placedOn(spaceCanvas, id), 0, `suggestion ${id} is not on the space canvas`);
    }
    for (const card of rest) {
      await until(() => placedOn(spaceCanvas, card.id), Boolean, { timeout: 60_000, what: `"${card.title}" placed` });
    }
  });

  v.step(
    'a connection between two of them, drawn on the space canvas, with every card still on the call canvas',
    async () => {
      if (!STUB) return;
      await showCanvas(alice.page);
      const canvas = alice.page.locator('.we-graph').first();
      await canvas.waitFor({ timeout: SLOW });
      await pathStripReads(alice.page, ['Space canvas']);
      await alice.page.getByText('root', { exact: true }).first().waitFor({ timeout: 30_000 });
      for (const card of space().cards) {
        await canvas
          .locator('.we-graph__node--card')
          .filter({ hasText: card.title })
          .first()
          // The node is a zero-size anchor; the box drawn on it is what shows (see openOnCanvas).
          .locator('.we-graph__card')
          .waitFor({ timeout: SLOW });
      }
      // A connection with no type is a line with an arrowhead and no label.
      await canvas.locator('.we-graph__edges path').first().waitFor({ state: 'attached', timeout: SLOW });
      assert.ok((await canvas.locator('.we-graph__edges path').count()) > 0, 'the connection is a line on the canvas');
      await shoot(alice.page, 'space-canvas-linked');
      // Linked, not moved: the call's canvas still draws them, and still holds the one placed by hand.
      await openCallPage(alice.page);
      await showThisCall(alice.page);
      const onCall = alice.page.locator('.we-graph').first();
      for (const card of space().cards) {
        await onCall
          .locator('.we-graph__node--card')
          .filter({ hasText: card.title })
          .first()
          // The node is a zero-size anchor; the box drawn on it is what shows (see openOnCanvas).
          .locator('.we-graph__card')
          .waitFor({ timeout: SLOW });
      }
      assert.equal(await placedOn(callId, expectedRecords().map(recordOf)[0].id), 1, 'the call keeps its placement');
    },
  );

  v.step('the tree under "Space canvas" lists each linked record once, placed and filed alike', async () => {
    if (!STUB) return;
    await showCanvas(alice.page);
    for (const card of space().cards.slice(0, 2)) {
      await until(
        async () => {
          await openKnowledge(alice.page);
          return treeRow(alice.page, card.title, 'Knowledge').count();
        },
        (n) => n > 0,
        { timeout: SLOW, what: `"${card.title}" under "Space canvas"` },
      );
      assert.equal(await treeRow(alice.page, card.title, 'Knowledge').count(), 1, `"${card.title}" is one row`);
    }
    await shoot(alice.page, 'tree-under-root-linked');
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
