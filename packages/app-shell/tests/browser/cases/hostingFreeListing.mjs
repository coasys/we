/** A free host can sign in to list itself without enabling paid hosting. */
export const name = 'free hosting offers index sign-in only for an optional listing';
export const scenario = 'hosting:reachability-free';
export const widths = [390, 1280];
export async function check({ click, measureText, evaluate, screenshot }) {
  const problems = [];
  if (await measureText('Log in')) problems.push('index sign-in starts expanded');
  await click('we-button:text-is("Sign in to the hosting index (only for listing)")');
  if (!(await measureText('Log in'))) problems.push('free listing has no account sign-in');
  await click('we-button:text-is("Log in")');
  const calls = await evaluate(() => ({
    login: document.body.getAttribute('data-hosting-login'),
    mode: document.body.getAttribute('data-hosting-free'),
  }));
  if (calls.login === null) problems.push('listing login action missing');
  if (calls.mode !== null) problems.push('listing login changed the free-hosting setting');
  await screenshot('harness-fixture-hosting-free-listing');
  return problems;
}
