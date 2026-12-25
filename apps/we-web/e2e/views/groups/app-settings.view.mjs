/**
 * Group 9, the app's settings: Appearance in three themes, and Spaces & data for the person who made the
 * spaces (admin) and the one who joined one (member).
 *
 * Settings is an overlay with its own router: it has no address of its own, so each state opens the app,
 * presses Settings, then the page's row, as a person does. The three themes are chosen on the Appearance
 * page itself; each theme state has its own browser context (`isolated`), so no page keeps another's local
 * state. A chosen theme is also written to the account (`AgentSettings.defaultThemeId`), which a new context
 * does not undo. So the last theme state is Coasys Glow, the default: the states after it show the theme
 * that a run without this group shows.
 */
const openSettings = async (page, world, row) => {
  await page.goto(world.app.url);
  // At phone size the app's buttons sit behind the Menu button.
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  await settings.or(menu).first().waitFor({ timeout: 120_000 });
  if (!(await settings.isVisible())) await menu.click();
  await settings.click();
  await page.getByRole('button', { name: row, exact: true }).click();
};

const theme = (name) => ({
  state: `theme-${name.toLowerCase().replace(/\s+/g, '-')}`,
  as: 'alice',
  isolated: true,
  open: async ({ page, world }) => {
    await openSettings(page, world, 'Appearance');
    const card = page.getByText(name, { exact: true }).first();
    await card.waitFor({ timeout: 60_000 });
    // The cards settle as the page loads what each theme offers; the press goes where the card is now.
    await card.click({ force: true });
  },
  ready: (page) => page.getByText('Light or dark'),
  checks: async ({ page, expect }) => {
    expect.equal((await page.getByRole('radio', { checked: true }).count()) >= 1, true, 'a theme is chosen');
    expect.equal((await page.getByText('Themes', { exact: true }).count()) >= 1, true, 'the Themes section is drawn');
  },
  masks: ['avatars'],
});

export default {
  group: 'app-settings',
  needs: ['quiet', 'studio'],
  views: [
    {
      view: 'appearance',
      component: 'Settings: Appearance',
      // Coasys Glow, the Coasys default, goes last: the account keeps the last chosen theme for later states.
      states: [theme('Light'), theme('Dark'), theme('Coasys Glow')],
    },
    {
      view: 'spaces-and-data',
      component: 'Settings: Spaces & data',
      states: [
        {
          state: 'admin',
          as: 'alice',
          open: ({ page, world }) => openSettings(page, world, 'Spaces & data'),
          ready: (page) => page.getByRole('button', { name: 'Create New Space' }),
          checks: async ({ page, expect }) => {
            for (const name of ['Quiet', 'Studio']) {
              expect.ok(
                (await page.getByText(name, { exact: true }).count()) >= 1,
                `${name} is listed for the person who made it`,
              );
            }
          },
          masks: ['avatars'],
        },
        {
          state: 'member',
          as: 'bob',
          open: ({ page, world }) => openSettings(page, world, 'Spaces & data'),
          ready: (page) => page.getByRole('button', { name: 'Create New Space' }),
          checks: async ({ page, expect }) => {
            expect.ok(
              (await page.getByText('Studio', { exact: true }).count()) >= 1,
              'Studio is listed for the member who joined it',
            );
            expect.equal(
              await page.getByText('Quiet', { exact: true }).count(),
              0,
              'a space Bob is not in is not listed',
            );
          },
          masks: ['avatars'],
        },
      ],
    },
  ],
};
