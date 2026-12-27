/** Supported live filtering must not require a startup configuration file. */
export const name = 'Runtime live filter without startup configuration';
export const scenario = 'settings:executor-log-live-only';
export const widths = [420, 1100];
export async function check({ count, click, screenshot, setViewport, evaluate }, width) {
  const problems = [];
  if (await count('text=Startup settings')) problems.push('startup settings visible without config');
  for (const text of ['Debug everything for 30 minutes', 'Revert live filter now', 'Refresh filter status']) {
    if (!(await count('we-button:has-text("' + text + '")'))) problems.push('missing live control: ' + text);
  }
  if (!(await count('text=Automatically reverts at 2026-12-11T15:00:00Z')))
    problems.push('live status absent without startup config');
  await click('we-button:has-text("Debug everything for 30 minutes")');
  await click('we-button:has-text("Revert live filter now")');
  await click('we-button:has-text("Refresh filter status")');
  if (!(await count('text=Live filter status could not be read: method not found')))
    problems.push('refresh error absent without startup config');
  await setViewport(width, 720);
  const overflow = await evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  if (overflow) problems.push('horizontal page overflow');
  await screenshot('executor-log-live-only');
  return problems;
}
