/**
 * The phone's tabs: Spaces, Messages, Activity and Search across the foot of the window, the one
 * the person is on pressed, counts on Messages and Activity (past 99 said as 99+), and each tab going
 * where it says. Where the app has neither Messages nor Activity, those two tabs are not drawn.
 *
 * Scale 1 is the app with neither.
 */
export const name = 'The phone’s tabs go where they say, count what waits, and leave out what the app lacks';
export const scenario = 'phone:tabs';
export const widths = [390];
export const scales = [undefined, 1];

export async function check({ count, click, evaluate, screenshot }, _width, scale) {
  const problems = [];
  const bare = scale === 1;
  await screenshot?.(bare ? 'tabs-bare' : 'tabs');
  const tabs = ['Spaces', 'Messages', 'Activity', 'Search'];
  for (const tab of tabs) {
    const drawn = await count(`we-button:has-text("${tab}")`);
    const wanted = !bare || tab === 'Spaces' || tab === 'Search';
    if (wanted && !drawn) problems.push(`no ${tab} tab`);
    if (!wanted && drawn) problems.push(`a ${tab} tab for an app without it`);
  }
  if (bare) return problems;

  if (!(await count('we-button:has-text("Messages") >> button[aria-pressed="true"]')))
    problems.push('the tab the person is on is not pressed');
  if (!(await count('text=3'))) problems.push('Messages does not count two unread and one request');
  if (!(await count('text=99+'))) problems.push('Activity does not say 99+');

  await click('we-button:has-text("Search")');
  if ((await evaluate(() => document.body.getAttribute('data-view'))) !== JSON.stringify(['search']))
    problems.push('Search did not open search');
  await click('we-button:has-text("Activity")');
  if (!(await evaluate(() => document.body.getAttribute('data-seen'))))
    problems.push('Activity did not say it was seen');
  await click('we-button:has-text("Spaces")');
  if (!(await evaluate(() => document.body.getAttribute('data-closed'))))
    problems.push('Spaces did not close the view');
  return problems;
}
