/**
 * V3 — Social DNA. The package installs; its shapes show under Social DNA, are in the space's SHACL,
 * and are offered as what calls look for; a field added in the shape wizard, opened from the shape's
 * card, changes the shape.
 */
import assert from 'node:assert/strict';

import { getEntityForDataset } from '@we/backend-ad4m';

import { createSpace } from '../steps/space.mjs';
import { until, vertical } from './context.mjs';
import { DNA, installDnaThroughUi, shaclNames, spacePerspective } from './dna.mjs';
import { enableTargets, openSpacePath, openSpaceSettings, rowCount, treeRow } from './steps.mjs';

const SPACE = 'Team DNA';
const FIELD = 'priority';

vertical('V3 social DNA: install, shapes, targets, wizard', (v) => {
  let alice, shared, perspective;

  v.step('Alice installs the social DNA package from a file', async () => {
    alice = await v.person('Alice');
    shared = await createSpace(alice.page, alice.account, SPACE);
    perspective = await spacePerspective(alice.client, shared);
    await openSpacePath(alice.page, shared);
    await treeRow(alice.page, /^This space\b/, 'Social DNA')
      .first()
      .waitFor({ timeout: 60_000 });
    // Before the install the package has no row of its own under Social DNA.
    const before = await treeRow(alice.page, new RegExp(`^${DNA.name}\\b`), 'Social DNA').count();
    assert.equal(before, 0, `${DNA.name} is not under Social DNA before it is installed`);
    await installDnaThroughUi(alice, SPACE, perspective);
  });

  v.step("the package's shapes are in the space's SHACL", async () => {
    const names = await until(
      () => shaclNames(perspective),
      (n) => DNA.classes.every((c) => n.includes(c.name)),
      { timeout: 120_000, what: "the package's shapes in the SHACL" },
    );
    for (const cls of DNA.classes) assert.ok(names.includes(cls.name), `${cls.name} is a SHACL shape`);
  });

  v.step('the shapes show under Social DNA', async () => {
    await openSpacePath(alice.page, shared, '/dna');
    for (const cls of DNA.classes) {
      await alice.page
        .getByRole('button', { name: new RegExp(`^${cls.name}\\b`) })
        .first()
        .waitFor({ timeout: 60_000 });
    }
    await until(
      () => rowCount(alice.page, DNA.name),
      (n) => n >= DNA.classes.length,
      { timeout: 60_000, what: `the ${DNA.name} row under Social DNA to count the package's shapes` },
    );
  });

  v.step('Tab goes from card to card, bringing each into view', async () => {
    const { page } = alice;
    const names = DNA.classes.map((c) => c.name);
    await page.getByRole('button', { name: new RegExp(`^${names[0]} shape\\b`) }).waitFor({ timeout: 60_000 });
    // The first flow's card: the graph's first, so Tab from it passes through every other.
    await page.getByRole('button', { name: /^Build \d+ steps/ }).focus();
    // The card focus is on, or null past the last one: whether it is in view and ringed, and how far
    // any box around it has scrolled. The graph pans its camera; a scrolled box would carry its legend
    // and controls away.
    const focused = () =>
      page.evaluate(() => {
        const card = document.activeElement;
        if (!card?.matches('.we-graph__card-shape')) return null;
        const graph = card.closest('.we-graph');
        const a = card.getBoundingClientRect();
        const g = graph.getBoundingClientRect();
        let scrolled = 0;
        for (let box = card.parentElement; box && box !== document.body; box = box.parentElement) {
          scrolled += Math.abs(box.scrollTop) + Math.abs(box.scrollLeft);
        }
        const x = a.x + a.width / 2;
        const y = a.y + a.height / 2;
        const inView = x > g.left && x < g.right && y > g.top && y < g.bottom;
        const ring = getComputedStyle(card.parentElement).outlineStyle;
        return { name: card.textContent, inView, scrolled, ring };
      });
    const reached = [];
    for (let press = 0; press < 40; press += 1) {
      await page.keyboard.press('Tab');
      const at = await focused();
      if (!at) break;
      assert.equal(at.ring, 'solid', `"${at.name}" shows that it has focus`);
      // Both waited for: the browser may scroll a box to the card, which the graph takes back a frame
      // later, when the scroll event reaches it.
      await until(focused, (now) => now?.inView && now.scrolled === 0, {
        timeout: 10_000,
        what: `"${at.name}" in view, with no box left scrolled`,
      });
      reached.push(at.name);
    }
    for (const name of names) {
      assert.ok(
        reached.some((text) => text.startsWith(name)),
        `Tab reaches ${name}: ${reached.join(', ')}`,
      );
    }
  });

  v.step('the shapes are offered as what calls look for, and switch on', async () => {
    await enableTargets(
      alice.page,
      DNA.classes.map((c) => c.name),
      perspective,
    );
    const Space = getEntityForDataset('Space', perspective);
    const targets = await until(
      async () => (await Space.findAll(perspective))[0]?.extractionTargets ?? [],
      (t) => Array.isArray(t) && DNA.classes.every((c) => t.includes(c.name)),
      { timeout: 60_000, what: "the space's interpretation targets" },
    );
    for (const cls of DNA.classes) assert.ok(targets.includes(cls.name), `${cls.name} is an interpretation target`);
  });

  v.step('a field added in the shape wizard changes the shape', async () => {
    const cls = DNA.classes[0];
    const { page } = alice;
    // Space settings leads to the page, where the model's card opens its editor. The card is pressed
    // from the keyboard: a pointer's press goes to the graph's surface beneath it.
    await openSpaceSettings(page, 'Vocabulary');
    await page.getByRole('button', { name: 'Open Social DNA' }).click({ timeout: 60_000 });
    // By its label alone: a card out of view is named by that until it is brought in.
    const card = page.getByRole('button', { name: new RegExp(`^${cls.name}\\b`) });
    await card.press('Enter', { timeout: 60_000 });
    await page.getByRole('button', { name: 'Edit shape' }).click({ timeout: 60_000 });
    // A field is added by its kind, from the row under the list, and opens with its name to fill in.
    await page.getByRole('button', { name: 'Text', exact: true }).last().click();
    await page.getByPlaceholder('Field name…').last().fill(FIELD);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('button', { name: 'Save changes' }).waitFor({ state: 'detached', timeout: 60_000 });
    const fields = Object.keys(cls.properties).length + 1;
    // Read from the accessibility tree: the count is a `we-number`, whose digits `textContent` misses.
    await until(
      () => page.locator('body').ariaSnapshot({ timeout: 10_000 }),
      (aria) => new RegExp(`\\b${fields} fields · v\\d+`).test(aria),
      { timeout: 60_000, what: `${cls.name}'s editor to show ${fields} fields` },
    );
    // And its card, redrawn, lists the new field. Focused first: the graph draws a card out of view as
    // its label only, and focusing one brings it into view.
    await card.focus();
    await page
      .getByRole('button', { name: new RegExp(`^${cls.name} shape\\b.*\\b${FIELD}\\b`) })
      .waitFor({ timeout: 60_000 });
    const shacl = await until(
      async () => JSON.stringify((await perspective.shapes([cls.name]))[0]?.shape),
      (s) => s.includes(FIELD),
      { timeout: 60_000, what: `${FIELD} in the SHACL of ${cls.name}` },
    );
    assert.ok(shacl.includes(FIELD));
  });

  v.todo('the setup prompt "What are you doing together?" when a space is new');
  v.todo('suggested shapes, offered from what the space is for');
  v.todo('a shape edited by voice, in the call');
});
