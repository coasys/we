/**
 * Group 4, the pages of a space: the first slice is the Feed, in the three states a person finds it —
 * a space just made (empty), a team's space with its messages (loaded), and a crowded one (many items).
 *
 * The pictures of the people and the times beside each message are not the same twice (a DID the executor
 * draws, a time relative to now), so the loaded states mask them by name; the words stay in the page text
 * the run compares.
 */
import { treeRow } from '../../steps/space.mjs';

/** The Feed is drawn: its switch for call transcripts is on the page (the sidebar is not, at phone size). */
const feedDrawn = (page) => page.getByRole('switch', { name: 'Show call transcripts' });

/**
 * Opens a space's Feed. At phone size a space opens on its sidebar, and the Feed is the row that is pressed
 * to read it; at desktop the Feed is already beside the sidebar.
 */
const openFeed =
  (name) =>
  async ({ page, world }) => {
    await page.goto(`${world.app.url}${world.spacePath(name)}`);
    // At phone size a space opens on the page the person was last on in it: its sidebar, or its Feed.
    const row = treeRow(page, /^Feed$/);
    await row
      .or(page.getByRole('button', { name: 'Back', exact: true }))
      .first()
      .waitFor({ timeout: 120_000 });
    if (world.size === 'phone' && (await row.first().isVisible())) await row.first().click();
  };

export default {
  group: 'space-pages',
  needs: ['quiet', 'studio', 'crowded'],
  views: [
    {
      view: 'feed',
      component: 'Feed',
      states: [
        {
          state: 'empty',
          as: 'alice',
          open: openFeed('Quiet'),
          ready: (page) => feedDrawn(page),
          checks: async ({ page, expect, world }) => {
            await page.getByRole('button', { name: 'Send to the space' }).first().waitFor({ timeout: 60_000 });
            // Studio's last seeded message: if Quiet showed Studio's feed, this text would be on the page.
            expect.equal(
              await page.getByText(world.spaces.studio.lastMessage.text, { exact: false }).count(),
              0,
              'no seeded message in a space just made',
            );
          },
          masks: ['avatars', 'relative-times'],
        },
        {
          state: 'loaded',
          as: 'alice',
          open: openFeed('Studio'),
          ready: (page) => feedDrawn(page),
          checks: async ({ page, expect, world }) => {
            const last = world.spaces.studio.lastMessage;
            await page.getByText(last.text, { exact: false }).first().waitFor({ timeout: 60_000 });
            expect.ok(
              (await page.getByText(last.text, { exact: false }).count()) >= 1,
              'the newest seeded message is on the page',
            );
          },
          masks: ['avatars', 'relative-times'],
        },
        {
          state: 'many-items',
          as: 'alice',
          open: openFeed('Crowded'),
          ready: (page) => feedDrawn(page),
          checks: async ({ page, expect, world }) => {
            const last = world.spaces.crowded.lastMessage;
            await page.getByText(last.text, { exact: false }).first().waitFor({ timeout: 60_000 });
            expect.ok(
              (await page.getByText(last.text, { exact: false }).count()) >= 1,
              'the newest of 600 messages is on the page',
            );
          },
          masks: ['avatars', 'relative-times'],
        },
      ],
    },
  ],
};
