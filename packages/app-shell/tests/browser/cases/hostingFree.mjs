/** Hosting wizard, step "free": real Settings page, Coasys theme, fixture runtime. */
const TITLES = {
  mode: 'How would you like to host?',
  account: 'Step 1 of 5',
  verify: 'Step 2 of 5',
  join: 'Step 3 of 5',
  prices: 'Step 4 of 5',
  dashboard: 'Step 5 of 5',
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

export const name = 'hosting free dashboard needs no wallet';
export const scenario = 'hosting:free';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'free')), ...(await noOverflow(evaluate))];

  if (!(await measureText('2 users · 1 online · 0 metered'))) problems.push('free user missing');
  const paid = await evaluate(() =>
    /Review transfer|Show history|HoloFuel · details/.test(document.getElementById('mount').textContent),
  );
  if (paid) problems.push('paid-only cards shown in free mode');
  await screenshot('harness-fixture-hosting-free');
  return problems;
}
