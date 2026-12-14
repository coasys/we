/** Hosting wizard, step "join": real Settings page, Coasys theme, fixture runtime. */
const TITLES = {
  mode: 'How would you like to host?',
  account: 'Step 1 of 5 · Hosting-index account',
  verify: 'Step 2 of 5 · Verify your email',
  join: 'Step 3 of 5 · Join HoloFuel',
  prices: 'Step 4 of 5 · Set your prices',
  dashboard: 'Step 5 of 5 · Hosting dashboard',
  reachability: 'Connect your host to the internet',
  free: 'Free hosting is ready',
};
/** Exactly the wanted step card is drawn; every other step stays collapsed. */
async function onlyStep(evaluate, want) {
  const text = await evaluate(() => document.getElementById('mount').textContent);
  const open = Object.entries(TITLES)
    .filter(([, title]) => text.includes(title))
    .map(([id]) => id);
  const expected = want ? [want] : [];
  return JSON.stringify(open) === JSON.stringify(expected)
    ? []
    : [`expanded steps ${JSON.stringify(open)}, want ${JSON.stringify(expected)}`];
}
async function noOverflow(evaluate) {
  const m = await evaluate(() => {
    const e = document.getElementById('mount');
    return e.scrollWidth > e.clientWidth;
  });
  return m ? ['hosting settings overflow their surface'] : [];
}

export const name = 'hosting join keeps replacement in Advanced';
export const scenario = 'hosting:join';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'join')), ...(await noOverflow(evaluate))];

  const replaceVisible = await evaluate(() =>
    [...document.querySelectorAll('we-button')].some((b) => b.textContent.trim() === 'Replace network and join'),
  );
  if (replaceVisible) problems.push('network replacement visible outside Advanced');
  await screenshot('harness-fixture-hosting-join');
  await click('we-button:text-is("Advanced · network replacement")');
  await type('we-input input', 'REPLACE');
  const replaceEnabled = await evaluate(
    () =>
      [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Replace network and join')
        ?.disabled === false,
  );
  if (!replaceEnabled) problems.push('typed REPLACE does not enable replacement for a verified account');
  await screenshot('harness-fixture-hosting-join-advanced');
  return problems;
}
