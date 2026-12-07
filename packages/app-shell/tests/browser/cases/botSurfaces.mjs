/**
 * Settings → Bots in each of its states: none, one, one open, paused, removed, and its activity.
 *
 * A warning box with nothing in it once stood above "Permissions", because a `!= ''` condition read a
 * member that was not there. So each state says how many alerts it draws: none, but for the one a
 * removed bot carries.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture of each, and of the remove confirmation.
 */
export const name = "the bots pages' states";
export const scenario = 'bots:empty';
export const widths = [1280];

const states = [
  { scenario: 'bots:empty', texts: ['No bots yet', 'Add a bot', 'Create bot from setup code'], alerts: 0 },
  { scenario: 'bots:list', texts: ['Test bot', 'Active', 'Manage'], alerts: 0 },
  { scenario: 'bots:detail', texts: ['Permissions', 'Pause or remove', 'Remove bot…'], alerts: 0 },
  { scenario: 'bots:paused', texts: ['Paused', 'Resume'], alerts: 0 },
  { scenario: 'bots:removed', texts: ['Removed', "can't be resumed", 'write in Test garden'], alerts: 1 },
  { scenario: 'bots:activity', texts: ['Allowed', 'Blocked: Not allowed', 'No reason given'], alerts: 0 },
];

export async function check({ call, count, click, evaluate, screenshot }, width) {
  const problems = [];
  const settle = () => evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));

  for (const state of states) {
    await call('mount', state.scenario, width);
    await settle();
    await screenshot(state.scenario.replace(':', '-'));
    for (const text of state.texts)
      if (!(await count(`text=${text}`))) problems.push(`${state.scenario}: "${text}" was not drawn`);
    const alerts = await count('we-alert');
    if (alerts !== state.alerts) problems.push(`${state.scenario}: ${alerts} alerts, not ${state.alerts}`);
  }

  await call('mount', 'bots:detail', width);
  await settle();
  await click('text=Remove bot…');
  await settle();
  if (!(await count('text=Remove Test bot?'))) problems.push('removing did not ask first');
  await screenshot('bots-remove-confirm');

  return problems;
}
