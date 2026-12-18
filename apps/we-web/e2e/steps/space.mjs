/**
 * What a person does in the web app that more than one journey needs: answer the first-run name
 * prompt, make a shared space, open one, and read how many are in its call.
 *
 * Used by `calls.e2e.mjs` and the `coasys-spaces/` suite. Each step is done through the screen, the
 * way a person does it; only what the screen cannot say (the space's neighbourhood URL) is read back
 * from the account's client.
 */
import assert from 'node:assert/strict';

import { LinkQuery } from '@coasys/ad4m';

import { until } from '@we/e2e/waits';

/**
 * How many are in this page's call, or null when the page is not in a call.
 *
 * Counted on the stage, the way a person would: the participant tiles it shows (`data-call-tile`,
 * one per person, yourself included). Alone with no picture the stage shows "Only you're here." in
 * place of the one tile, which counts as 1. Nothing is opened for the read.
 *
 * In a call means a "Leave the call" button on screen: the stage's bar, or the strip that stands in
 * for it while the stage is put away. The people are on the stage, so a call with the stage put
 * away is an error rather than a guess.
 */
export async function inTheCall(page) {
  const leave = page.getByRole('button', { name: 'Leave the call' });
  if (!(await anyVisible(leave))) return null;
  const tiles = await visibleCount(page.locator('[data-call-tile]'));
  if (tiles > 0) return tiles;
  if (await anyVisible(page.getByText("Only you're here.", { exact: true }))) return 1;
  // The call ended between the two looks, or the stage is not on screen to show anyone.
  if (!(await anyVisible(leave))) return null;
  throw new Error('in a call, but the stage is not on screen, so nothing says how many are in it');
}

async function visibleCount(locator) {
  let n = 0;
  for (const el of await locator.all()) if (await el.isVisible()) n += 1;
  return n;
}

async function anyVisible(locator) {
  for (const el of await locator.all()) if (await el.isVisible()) return true;
  return false;
}

/**
 * One of the sidebar's three trees, as its `we-tree` host: 'Knowledge' (the space and what it holds),
 * 'This space' (the Feed, the calls and the views placed there; the default) and 'Social DNA' (each
 * bundle's Shapes, Flows and Views). The `role=tree` element is in the host's shadow root and its rows
 * are slotted children, so they are not DOM descendants of it: rows are found from the host.
 */
export const spaceTree = (page, tree = 'This space') =>
  page.locator('we-tree').filter({ has: page.getByRole('tree', { name: tree, exact: true }) });

/** A row of one of the sidebar's trees (the Space list unless `tree` names another). */
export const treeRow = (page, name, tree = 'This space') => spaceTree(page, tree).getByRole('treeitem', { name });

/**
 * Opens a row of a sidebar tree, as a person does: the tree starts with every row closed, and a row
 * stays open for that person once opened. Waits for the row, and presses its caret only if it is closed,
 * so a row left open by an earlier step is not closed again. `row` is a locator.
 */
export async function expandRow(row) {
  await row.first().waitFor({ timeout: 60_000 });
  if ((await row.first().getAttribute('aria-expanded')) !== 'true') await row.first().locator('[part="caret"]').click();
  await until(
    () => row.first().getAttribute('aria-expanded'),
    (open) => open === 'true',
    { timeout: 30_000, what: 'the row to open' },
  );
}

/** The Calls group, open: the calls are its rows. */
export const openCalls = (page) => expandRow(treeRow(page, /^Calls\b/));

/** Answers the first-run name prompt, which is per account and covers the page until answered. */
export async function dismissNamePrompt(page, name = 'Dev') {
  // Exact: a role name matches by substring otherwise, and "Space name..." is a textbox too.
  const field = page.getByRole('textbox', { name: 'Name...', exact: true });
  if (await field.count()) {
    await field.fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
  }
  const later = page.getByRole('button', { name: 'Not now' });
  if (await later.count()) await later.first().click();
}

/**
 * A shared space made from the app's starter; returns its neighbourhood URL. With `mode`, the space's
 * call topology is set to it (`designated` or `mesh`), which is what decides it for a new call.
 */
export async function createSpace(page, account, name, mode) {
  await page
    .getByRole('button', { name: /^(Create a space|Add a space)$/ })
    .first()
    .click();
  const menu = page.getByRole('menuitem', { name: 'Create a space' });
  if (await menu.count()) await menu.click();
  await page.getByRole('textbox', { name: 'Space name...' }).fill(name);
  // Pressed where it is drawn, the `we-switch` itself: its input is visually hidden, so a click aimed
  // at the input is a click on a pixel, which may belong to something else (`enableTargets` in
  // coasys-spaces/steps.mjs).
  const drawn = page.locator('we-switch').first();
  const shared = drawn.getByRole('switch');
  if (!(await shared.evaluate((el) => el.checked))) await drawn.click();
  await page.getByRole('button', { name: 'Create Space' }).click();
  const perspective = await until(
    async () => (await account.client.perspective.all()).find((p) => p.name === name && p.sharedUrl),
    Boolean,
    { timeout: 180_000, what: `space "${name}" to be shared` },
  );
  // The app writes the address onto the space's record after publishing (SpaceStore `share`). A page
  // load before that write ends `share` and the record never gets it, so the space no longer matches
  // its own dataset. Waited for here, so a caller may load a page as soon as this returns.
  await until(
    async () => (await perspective.get(new LinkQuery({ predicate: 'we://url' }))).length,
    (n) => n > 0,
    { timeout: 120_000, what: `the app to record the address of "${name}"` },
  );
  if (mode) {
    const set = await perspective
      .getNeighbourhoodProxy()
      .setSfuConfig(perspective.sharedUrl, { mode, maxMeshParticipants: 6 });
    assert.equal(set, true, `setting the call topology of "${name}" to ${mode}`);
  }
  return perspective.sharedUrl;
}

/** Opens a space by its neighbourhood URL and waits for its Feed. */
export async function openSpace(page, app, sharedUrl) {
  await page.goto(`${app.url}/space/${sharedUrl.replace('neighbourhood://', '')}`);
  await page.getByText('Feed', { exact: true }).first().waitFor({ timeout: 120_000 });
  await dismissNamePrompt(page);
}
