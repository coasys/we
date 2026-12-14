/** Hosting wizard, step "dashboard": real Settings page, Coasys theme, fixture runtime. */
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

export const name = 'hosting paid dashboard';
export const scenario = 'hosting:dashboard';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'dashboard')), ...(await noOverflow(evaluate))];

  for (const t of [
    'tenant@example.org',
    '25.00 credits · Metered',
    'Incoming total: 1.00 HOT (1 payment)',
    'Wallet & earnings',
    'Transfer out',
  ])
    if (!(await measureText(t))) problems.push(`${t} missing`);
  const unreviewed = await evaluate(() =>
    [...document.querySelectorAll('we-button')].some((b) => b.textContent.trim() === 'Send HOT'),
  );
  if (unreviewed) problems.push('send action is available without reviewing a transfer');
  await screenshot('harness-fixture-hosting-dashboard');
  await click('we-button:text-is("✓ Prices · edit")');
  problems.push(...(await onlyStep(evaluate, 'prices')).map((p) => `back to prices: ${p}`));
  return problems;
}
