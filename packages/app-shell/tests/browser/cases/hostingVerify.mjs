/** Hosting wizard, step "verify": real Settings page, Coasys theme, fixture runtime. */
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

export const name = 'hosting verify step';
export const scenario = 'hosting:verify';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'verify')), ...(await noOverflow(evaluate))];

  const label = await evaluate(() => [...document.querySelectorAll('we-form-field')].map((f) => f.label));
  if (!label.includes('Email verification code')) problems.push(`code field missing: ${JSON.stringify(label)}`);
  if (
    !(await measureText(
      'Enter the code sent to operator@example.org. The index needs it before it can invite this computer to HoloFuel.',
    ))
  )
    problems.push('verify explanation missing');
  await screenshot('harness-fixture-hosting-verify');
  return problems;
}
