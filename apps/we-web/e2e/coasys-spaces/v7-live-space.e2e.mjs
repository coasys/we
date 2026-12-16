/**
 * V7 — A shared space is read live. Alice and Bob both have the space open. Alice sets the space up for
 * an app (Settings → Apps & templates → "Set up a space…" on Project management). Bob's page, which
 * never reloads and never leaves the space, shows the app's shapes and views in the Social DNA tree, and
 * his perspective holds the app's SHACL shapes. The app's shapes reach Bob through the link language; his
 * page reads them as they arrive (DatasetStore's schema watch), not when he next opens the space.
 */
import assert from 'node:assert/strict';

import { createSpace } from '../steps/space.mjs';
import { SLOW, until, vertical } from './context.mjs';
import { shaclNames, spacePerspective } from './dna.mjs';
import { joinByInvite, openSpacePath, spaceTree, treeRow } from './steps.mjs';

const SPACE = 'Live together';
const APP = 'Project management';
/** The shapes the app brings (packages/templates/cartridges/src/project-management/model.ts). */
const SHAPES = ['StateOfAffair', 'WorkItem'];
/** How the tree names them: the models' labels. */
const SHAPE_LABELS = ['Goal', 'Work item'];
/** The views the app places in a space (project-management/views.ts). */
const VIEWS = ['Goals', 'Backlog', 'Board'];

vertical('V7 live space: what Alice sets up, Bob sees without a reload', (v) => {
  let alice, bob, shared, perspective, bobPerspective;
  /** Set on Bob's page before Alice acts; it is gone from a page that reloads or loads a new document. */
  const NOT_RELOADED = '__coasysSpacesNotReloaded';

  v.step('Alice makes a shared space and Bob joins; both have it open', async () => {
    alice = await v.person('Alice');
    shared = await createSpace(alice.page, alice.account, SPACE, 'mesh');
    perspective = await spacePerspective(alice.client, shared);
    await openSpacePath(alice.page, shared);
    bob = await v.person('Bob');
    bobPerspective = await joinByInvite(bob, shared);
    await treeRow(bob.page, /^This space\b/, 'Social DNA')
      .first()
      .waitFor({ timeout: 120_000 });
  });

  v.step('before Alice sets it up, the space has neither the app’s shapes nor its row', async () => {
    const names = await shaclNames(perspective);
    for (const shape of SHAPES) assert.ok(!names.includes(shape), `${shape} is not in the space yet (${names})`);
    assert.equal(await treeRow(bob.page, new RegExp(`^${APP}\\b`), 'Social DNA').count(), 0);
    await bob.page.evaluate((key) => {
      window[key] = true;
    }, NOT_RELOADED);
  });

  v.step('Alice sets the space up for Project management from Settings', async () => {
    const { page } = alice;
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Apps & templates' }).click();
    // The app's row: the smallest block that holds its name and its "Set up a space…" button.
    const setUp = page
      .locator('div')
      .filter({ hasText: new RegExp(`^${APP}`) })
      .filter({ has: page.getByRole('button', { name: 'Set up a space…' }) })
      .last()
      .getByRole('button', { name: 'Set up a space…' });
    await setUp.click({ timeout: 60_000 });
    const dialog = page.locator('we-modal').filter({ hasText: `Set up spaces for ${APP}` });
    const space = dialog.getByRole('checkbox', { name: SPACE });
    await space.waitFor({ timeout: 60_000 });
    if (!(await space.isChecked())) await space.click();
    assert.ok(await space.isChecked(), 'the space is ticked');
    await dialog.getByRole('button', { name: 'Set up', exact: true }).click();
    await dialog.waitFor({ state: 'hidden', timeout: SLOW });
    await page.getByRole('button', { name: SPACE, exact: true }).first().click();
    await page.getByRole('tree', { name: 'This space' }).waitFor({ timeout: 60_000 });
  });

  v.step('Bob’s perspective holds the app’s shapes', async () => {
    const names = await until(
      () => shaclNames(bobPerspective),
      (n) => SHAPES.every((s) => n.includes(s)),
      { timeout: SLOW, what: `${SHAPES.join(' and ')} in Bob's SHACL, synced from Alice` },
    );
    assert.ok(SHAPES.every((s) => names.includes(s)));
  });

  v.step('Bob’s open page shows the app under Social DNA, with its views, and was not reloaded', async () => {
    const { page } = bob;
    // No reload, no navigation, no space switch: the row appears on the page Bob already has open.
    const row = treeRow(page, new RegExp(`^${APP}\\b`), 'Social DNA').first();
    await row.waitFor({ timeout: SLOW });
    await row.press('ArrowRight');
    // The row alone does not say the shapes arrived: it also stands for the app's flow, which another
    // watch brings in. A bundle lists a shape once the space can make it, so the shapes' own rows are
    // what says the space's classes were read again (the "Shapes" heading is under that row only then).
    for (const label of SHAPE_LABELS) {
      await treeRow(page, new RegExp(`^${label}\\b`), 'Social DNA')
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: SLOW });
    }
    for (const view of VIEWS) {
      await spaceTree(page, 'Social DNA')
        .getByText(view, { exact: true })
        .filter({ visible: true })
        .first()
        .waitFor({ timeout: 30_000 });
    }
    assert.equal(await page.evaluate((key) => window[key] === true, NOT_RELOADED), true, 'Bob’s page was not reloaded');
  });
});
