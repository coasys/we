/**
 * V2 — Call → transcript → interpretation. With the social DNA package installed and its classes chosen
 * as what new calls look for, Alice starts a call; what is said lands in the call page's Transcript
 * pane; interpretation makes records of the package's classes, linked to the call, that are drawn on the
 * call's canvas (not in a tray) with the Interpretation pane beside it, and in the Feed; Alice accepts one
 * from the pane and one from the inspector; she leaves, and the call stops showing as live.
 */
import assert from 'node:assert/strict';

import { getEntityForDataset } from '@we/backend-ad4m';

import { createSpace } from '../steps/space.mjs';
import { leaveCall, startCall, stopTranscribing, typeIntoCall, unmute, untilHeard, watchCall } from './call.mjs';
import {
  canvasButton,
  dropPointOnCanvas,
  firstPressableCard,
  fitView,
  acceptInPane,
  openCallPage,
  pathStripReads,
  pointOnCard,
  shoot,
  showCanvas,
  showFeed,
  showMainView,
  showPane,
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
    // The call's page holds the stage; what is said is in the Transcript pane, switched on from the header.
    await openCallPage(alice.page);
    await showPane(alice.page, 'Transcript');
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

  v.step("the found records are drawn on the call's canvas, with the Interpretation pane beside it", async () => {
    const titles = STUB ? expectedRecords().map((r) => r.title) : [[...found.values()].flat()[0].title];
    // One main view (the canvas here) and the two side panes need 900px of the page, which beside the sidebar
    // and the tree is a window of about 1280px: at that width and wider they sit side by side.
    await alice.page.setViewportSize({ width: 1760, height: 860 });
    await showThisCall(alice.page);
    await showPane(alice.page, 'Transcript');
    await showPane(alice.page, 'Interpretation');
    // In the canvas's own element: the Interpretation pane lists the same titles.
    const canvas = alice.page.locator('.we-graph').first();
    for (const title of titles) await canvas.getByText(title).first().waitFor({ timeout: SLOW });
    // Drawn on the canvas, where a find waits for its answer, rather than put away in a tray.
    assert.equal(
      await alice.page.getByText('Not placed yet').count(),
      0,
      'the finds are on the canvas, not in a "Not placed yet" tray',
    );
    // Beside the canvas: the pane's Accept lies to the right of the canvas's edge, not over it.
    const edge = await canvas.boundingBox();
    const accept = await alice.page.getByRole('button', { name: 'Accept', exact: true }).last().boundingBox();
    assert.ok(accept.x >= edge.x + edge.width - 1, 'the Interpretation pane is beside the canvas');
    // Never squeezed: the canvas is the main view and fills the page between the side panes, and no pane
    // heading is wrapped one letter to a line.
    assert.ok(edge.width >= 395, `the canvas is at least 400px wide (${Math.round(edge.width)}px)`);
    await shoot(alice.page, 'call-panes', 1760);
    // The same page in a 1280px window: the three columns still sit in a row, the canvas at least 340px.
    await alice.page.setViewportSize({ width: 1280, height: 860 });
    await alice.page.waitForTimeout(800);
    await shoot(alice.page, 'call-panes-1280');
    const narrow = await alice.page.locator('.we-graph').first().boundingBox();
    assert.ok(narrow.width >= 340, `the canvas keeps room beside the side panes (${Math.round(narrow.width)}px)`);
    const heading = await alice.page.getByText('Canvas', { exact: true }).first().boundingBox();
    assert.ok(heading.height < 40, `the Canvas heading is on one line (${Math.round(heading.height)}px high)`);
    // The media is the main view in the canvas's place, never beside it: one press of the bar's switch.
    await showMainView(alice.page, 'media');
    assert.equal(await alice.page.locator('.we-graph').count(), 0, 'the canvas is not drawn beside the media');
    // One copy of the call's controls (the page's stage), never the page's and the floating stage's both.
    assert.equal(
      await alice.page.getByRole('button', { name: 'Leave the call', exact: true }).count(),
      1,
      'the media view has one stage',
    );
    for (const w of [1280, 1760]) await shoot(alice.page, `call-media-${w}`, w);
    // And back: the canvas in a live call. The page places no stage then, so the call's floating, dockable one
    // is up in its corner with its own mute and leave (the bar has none): still one copy of the call.
    await showMainView(alice.page, 'canvas');
    const leave = alice.page.getByRole('button', { name: 'Leave the call', exact: true });
    await leave.first().waitFor({ timeout: 30_000 });
    assert.equal(await leave.count(), 1, 'the canvas view has the floating stage, and only it');
    // It floats over the canvas's corner without covering the Interpretation pane's own controls.
    const stageLeave = await leave.first().boundingBox();
    const paneAccept = await alice.page.getByRole('button', { name: 'Accept', exact: true }).last().boundingBox();
    const overlaps = (a, b) =>
      a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    assert.ok(!overlaps(stageLeave, paneAccept), "the floating stage does not cover the Interpretation pane's Accept");
    for (const w of [1280, 1760]) await shoot(alice.page, `call-canvas-${w}`, w);
    // And back to the media: the stage is in the page again and the floating one is closed.
    await showMainView(alice.page, 'media');
    await alice.page.waitForTimeout(500);
    assert.equal(await leave.count(), 1, 'back on the media view there is one stage again');
    await showMainView(alice.page, 'canvas');
    // The steps after this one work on the canvas in the side-by-side window.
    await alice.page.setViewportSize({ width: 1760, height: 860 });
    await alice.page.waitForTimeout(800);
  });

  v.step(
    'an interpreted record placed on the canvas stays there, and the canvas still loads when it is opened again',
    async () => {
      const cardOf = (r) =>
        alice.page
          .locator('.we-graph__node--card')
          .filter({ has: alice.page.getByText(r.title, { exact: true }) })
          .locator('.we-graph__card');
      // The stub's pick is fixed. The real model makes any number of records, and the floating call window
      // covers whichever cards the grid puts under it: take the first one a person can press.
      const pick = STUB ? expectedRecords()[0] : null;
      const record = STUB
        ? found.get(pick.cls).find((r) => r.title === pick.title)
        : await firstPressableCard(alice.page, [...found.values()].flat(), cardOf);
      const card = () => cardOf(record).first();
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
    // The inspector is on the space canvas: back to the call's page, which the steps after this one use in
    // both tiers.
    await showFeed(alice.page);
    await alice.page.locator('.we-graph').first().waitFor({ state: 'detached', timeout: 30_000 });
    await openCallPage(alice.page);
    await showThisCall(alice.page);
  });

  v.step('Alice accepts a find from the pane beside the canvas, and its card stays where it is', async () => {
    if (!STUB) return;
    const pick = expectedRecords()[2];
    const record = { ...found.get(pick.cls).find((r) => r.title === pick.title), type: pick.cls };
    const card = alice.page
      .locator(`.we-graph__node--card[data-type="${record.type}"]`)
      .filter({ hasText: record.title })
      .locator('.we-graph__card')
      .first();
    await showPane(alice.page, 'Interpretation');
    // Frame the cards before asking whether one is visible.
    await fitView(alice.page);
    await alice.page.waitForTimeout(800);
    await card.waitFor({ timeout: SLOW });
    // Where the card is on the canvas, not on the page: a stacked page scrolls to the Accept button.
    const onCanvas = async () => {
      const [box, canvas] = await Promise.all([
        card.boundingBox(),
        alice.page.locator('.we-graph').first().boundingBox(),
      ]);
      return box && canvas ? { x: box.x - canvas.x, y: box.y - canvas.y } : null;
    };
    const before = await onCanvas();
    assert.ok(before, 'the card is on the canvas');
    assert.ok(
      (await alice.ports.interpretation.proposals(perspective)).some((p) => p.id === record.id),
      'it is pending',
    );
    await acceptInPane(alice.page, record.title);
    await until(
      async () => (await alice.ports.interpretation.proposals(perspective)).map((p) => p.id),
      (ids) => !ids.includes(record.id),
      { timeout: 60_000, what: `"${record.title}" accepted from the pane` },
    );
    await alice.page.waitForTimeout(800);
    const after = await onCanvas();
    assert.ok(after, 'the card is still on the canvas');
    assert.ok(
      Math.abs(after.x - before.x) < 2 && Math.abs(after.y - before.y) < 2,
      `the card stayed in place (${JSON.stringify(before)} → ${JSON.stringify(after)})`,
    );
    await shoot(alice.page, 'accepted-in-place');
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

  v.step('the call row opens into Transcript, Canvas and Interpretation, switches for the panes', async () => {
    const row = treeRow(alice.page, 'Call Live');
    await row.waitFor({ timeout: 60_000 });
    if ((await row.getAttribute('aria-expanded')) !== 'true') await row.locator('[part="caret"]').click();
    for (const part of ['Transcript', 'Canvas', 'Interpretation']) {
      await treeRow(alice.page, part).first().waitFor({ timeout: 30_000 });
    }
    await shoot(alice.page, 'call-rows');
    // On the call's page with its canvas showing, the Canvas row says it is on. Pressing it swaps the main view
    // for the media, which the address keeps (`?view=media`), and pressing it again brings the canvas back with
    // its cards. The panes beside are not touched.
    const canvasRow = treeRow(alice.page, 'Canvas').first();
    await until(
      () => canvasRow.getAttribute('aria-checked'),
      (v) => v === 'true',
      {
        timeout: 30_000,
        what: 'the Canvas row to say the canvas is on',
      },
    );
    await canvasRow.click();
    await alice.page.waitForURL(/[?&]view=media/, { timeout: 30_000 });
    await alice.page.locator('.we-graph').first().waitFor({ state: 'detached', timeout: 30_000 });
    assert.equal(await canvasRow.getAttribute('aria-checked'), 'false', 'the Canvas row is off over the media');
    await canvasRow.click();
    await alice.page.waitForURL(/[?&]view=canvas/, { timeout: 30_000 });
    await showThisCall(alice.page);
    await shoot(alice.page, 'call-rows-toggled');
  });

  v.step('Alice accepts the other find, so every card can be linked', async () => {
    if (!STUB) return;
    // The first and the third are accepted above (from the inspector and from the pane); a find nobody has
    // agreed is not linked. They are on the call's canvas,
    // which the page above shows. A card can lie under the sidebar, so the view is fitted to all of them first,
    // with the canvas's own button.
    for (const card of space().cards.slice(1, 2)) {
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
    // An ended call has no media: its page is the canvas, with no switch to media, and the side panes beside.
    await openCallPage(alice.page, /^Call\b/);
    await alice.page.locator('.we-graph').first().waitFor({ timeout: 60_000 });
    assert.equal(
      await alice.page.getByRole('button', { name: /^Show (canvas|call)$/ }).count(),
      0,
      'an ended call offers no switch between media and canvas',
    );
    for (const w of [1280, 1760]) await shoot(alice.page, `call-ended-${w}`, w);
  });

  v.todo('the "Big picture" graph: what the call found, with its tags');
});
