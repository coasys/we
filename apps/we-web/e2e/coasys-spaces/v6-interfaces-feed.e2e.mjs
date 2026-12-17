/**
 * V6 — Interfaces and the Feed. After a call, the Feed shows the call, what was said in it and what
 * was found; the same space reads as a page or as a canvas; and a theme chosen in Space settings
 * changes how the space looks for the person who chose it.
 */
import assert from 'node:assert/strict';

import { getEntityForDataset } from '@we/backend-ad4m';

import { createSpace } from '../steps/space.mjs';
import { spaceRoot } from './call.mjs';
import { acceptInPane, feedPositions, linkAllToSpaceCanvas, showCallCanvas, showCanvas, showFeed } from './canvas.mjs';
import { CALL_STEP, SLOW, STUB, until, vertical } from './context.mjs';
import { DNA, installDnaThroughUi, spacePerspective } from './dna.mjs';
import { callThatFinds, enableTargets, expectedRecords, FEED_BUG, openSpacePath, openSpaceSettings } from './steps.mjs';

const SPACE = 'Our interfaces';
const THEME = 'Retro';

/**
 * What the space's theme paints. A space's theme reaches the space's content, inside
 * `[data-we-theme-scope]`, and not the app's chrome (docs/architecture/theming.md), so the colour
 * roles are read as that element resolves them.
 */
const painted = (page) =>
  page.evaluate(() => {
    const scope = document.querySelector('[data-we-theme-scope]');
    if (!scope) return 'no theme scope';
    const style = getComputedStyle(scope);
    const roles = ['page', 'surface', 'text', 'accent', 'border', 'font-body'].map((r) =>
      style.getPropertyValue(`--we-role-${r}`).trim(),
    );
    return JSON.stringify([style.backgroundColor, style.color, style.fontFamily, ...roles]);
  });

vertical('V6 interfaces: the Feed, page and canvas, a theme', (v) => {
  let alice, shared, perspective, titles;

  v.step('Alice makes a space with the package', async () => {
    alice = await v.person('Alice');
    shared = await createSpace(alice.page, alice.account, SPACE);
    perspective = await spacePerspective(alice.client, shared);
    await openSpacePath(alice.page, shared);
    await installDnaThroughUi(alice, SPACE, perspective);
    await enableTargets(
      alice.page,
      DNA.classes.map((c) => c.name),
      perspective,
    );
  });

  v.step(
    'a call in the space finds what was said',
    async () => {
      const result = await callThatFinds(alice, perspective);
      titles = STUB ? expectedRecords().map((r) => r.title) : [[...result.found.values()].flat()[0].title];
      const Collection = getEntityForDataset('CollectionBlock', perspective);
      const [call] = await Collection.findAll(perspective, { where: { id: result.callId } });
      assert.ok(call, 'the call is a record of the space');
      assert.equal(call.kind, 'call');
    },
    { timeout: CALL_STEP },
  );

  v.todo(`the Feed shows the call, its lines and what was found: ${FEED_BUG}`);
  v.todo(`a line's call in the Feed opens the call it was said in: ${FEED_BUG}`);

  v.step('the space reads as a canvas, and as the Feed again', async () => {
    const { page } = alice;
    // A card made by hand in the space, with no call: the canvas draws it from the same read that would
    // draw a find, so once it is there the read is done and a find that is not there is absent.
    const note = 'Pinned by hand';
    await getEntityForDataset('TaskBlock', perspective).create(
      perspective,
      { title: note },
      { parent: { id: await spaceRoot(perspective), relation: 'children', entity: 'CollectionBlock' } },
    );
    await openSpacePath(page, shared);
    await showCanvas(page);
    const canvas = page.locator('.we-graph').first();
    await canvas.waitFor({ timeout: SLOW });
    await canvas.getByText(note, { exact: true }).first().waitFor({ timeout: SLOW });
    // A call is a place, never a card: the space's canvas has no node for it, linked finds or not.
    assert.equal(await canvas.locator('.we-graph__node[data-type="origin"]').count(), 0, 'no node for the call');
    // What the call found is not on the space's canvas: it lives on the call's own canvas until a person
    // links it. The hand-made card above is drawn, so the canvas has read what the space holds: none is there.
    for (const title of titles) {
      assert.equal(await canvas.getByText(title, { exact: true }).count(), 0, `"${title}" is not on the space canvas`);
    }
    // Kept and linked from the call's canvas, each find is drawn here, as a person's own card is. A find
    // nobody has kept is a suggestion, and a suggestion is never linked, so each is accepted first.
    await showCallCanvas(page);
    for (const title of titles) await acceptInPane(page, title);
    const answer = await linkAllToSpaceCanvas(page);
    assert.match(answer, /^Linked \d+ cards? to the space canvas\./, `Link all answered "${answer}"`);
    await showCanvas(page);
    await canvas.waitFor({ timeout: SLOW });
    for (const title of titles) await canvas.getByText(title, { exact: true }).first().waitFor({ timeout: SLOW });
    const loose = await feedPositions(page);

    await showFeed(page);
    // The Feed in place of the canvas. What the Feed lists is a todo above.
    await canvas.waitFor({ state: 'detached', timeout: 30_000 });
    // The canvas mounts again, with nothing moved.
    await showCanvas(page);
    await canvas.waitFor({ timeout: SLOW });
    assert.deepEqual(await feedPositions(page), loose, 'leaving and returning moved nothing on the canvas');
    await showFeed(page);
    await canvas.waitFor({ state: 'detached', timeout: 30_000 });
  });

  v.step(`Alice switches the space to the ${THEME} theme, for herself`, async () => {
    const { page } = alice;
    const before = await painted(page);
    assert.notEqual(before, 'no theme scope', "the space's content is a theme scope");
    await openSpaceSettings(page, 'Appearance');
    // The field's name is on its group, not on the combobox. The group is in `we-form-field`'s shadow
    // root and the select is slotted, so the select is not a DOM descendant of the group: the field is
    // found from its host. The Template field above it has the same parts.
    const theme = page
      .locator('we-form-field')
      .filter({ has: page.getByRole('group', { name: 'Theme', exact: true }) });
    const field = theme.getByRole('combobox');
    await theme.getByRole('button', { name: 'Toggle options' }).click();
    // Only the open list's options are visible, so the page's one "Retro" option is this field's.
    await page.getByRole('option', { name: THEME, exact: true }).click();
    await until(
      () => field.inputValue().catch(() => field.textContent()),
      (t) => String(t).includes(THEME),
      {
        timeout: 30_000,
        what: `the Theme field to read ${THEME}`,
      },
    );
    await until(
      () => painted(page),
      (now) => now !== 'no theme scope' && now !== before,
      { timeout: 30_000, what: `the page painted in ${THEME}` },
    );
  });

  v.todo('a Board for the Build flow: its states as columns, its tasks as cards');
  v.todo('a Vote for the Decide flow: agreeing from a ballot rather than the inspector');
  v.todo('the Graph view of the space: the call, what it found, and how they link');
});
