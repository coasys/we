/**
 * Group 5, calls: the Calls page of a space with no call yet, and with ended calls; and the page of one
 * ended call. Every row is opened through the space's tree, as a person does: the Calls group is opened,
 * then the page, or a call, is pressed.
 */
import { expandRow, spaceTree, treeRow } from '../../steps/space.mjs';

/** The call rows of the tree: the rows under "Calls", whose own row is the group. */
const callRows = (page) => treeRow(page, /^Call(?!s\b)/);

/** The page of a space, once its tree is drawn. */
const openSpace = async (page, world, name) => {
  await page.goto(`${world.app.url}${world.spacePath(name)}`);
  await spaceTree(page).waitFor({ timeout: 120_000 });
};

export default {
  group: 'calls',
  needs: ['quiet', 'studio'],
  views: [
    {
      view: 'calls-page',
      component: 'Calls',
      states: [
        {
          state: 'none',
          as: 'alice',
          open: async ({ page, world }) => {
            // A space with no call has a Calls row that is a leaf: there is nothing to open.
            await openSpace(page, world, 'Quiet');
          },
          ready: (page) => treeRow(page, /^Calls\b/).first(),
          checks: async ({ page, expect }) => {
            expect.equal(await callRows(page).count(), 0, 'a space just made has no call row');
          },
          masks: ['avatars', 'relative-times'],
        },
        {
          state: 'ended',
          as: 'alice',
          open: async ({ page, world }) => {
            await openSpace(page, world, 'Studio');
            await expandRow(treeRow(page, /^Calls\b/));
          },
          ready: (page) => callRows(page).first(),
          checks: async ({ page, expect }) => {
            expect.ok((await callRows(page).count()) >= 1, 'the ended calls are rows of the tree');
          },
          masks: ['avatars', 'relative-times'],
        },
      ],
    },
    {
      view: 'call-page',
      component: 'Call page (ended)',
      states: [
        {
          state: 'ended-call',
          as: 'alice',
          open: async ({ page, world }) => {
            await openSpace(page, world, 'Studio');
            await expandRow(treeRow(page, /^Calls\b/));
            await callRows(page).first().click();
          },
          ready: (page) => page.getByRole('tab').or(page.getByRole('button', { name: /Transcript|Interpretation/ })),
          checks: async ({ page, expect }) => {
            expect.equal(
              await page.getByRole('button', { name: 'Leave the call' }).count(),
              0,
              'an ended call has no way to leave it',
            );
          },
          masks: ['avatars', 'relative-times'],
        },
      ],
    },
  ],
};
