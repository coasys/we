/** Hosting wizard, step "prices": real Settings page, Coasys theme, fixture runtime. */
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

export const name = 'hosting prices step';
export const scenario = 'hosting:prices';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'prices')), ...(await noOverflow(evaluate))];

  for (const t of ['Local LLM (LLM)', 'Continue to connectivity'])
    if (!(await measureText(t))) problems.push(`${t} missing`);
  await screenshot('harness-fixture-hosting-prices');
  await click('we-button:text-is("Edit")');
  if (!(await measureText('Rate for link write'))) problems.push('metered rate Edit does not open its editor');
  await click('we-button:text-is("Continue to connectivity")');
  problems.push(...(await onlyStep(evaluate, 'reachability')).map((p) => `paid connectivity: ${p}`));
  return problems;
}
