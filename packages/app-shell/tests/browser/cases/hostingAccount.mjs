/** Hosting wizard, step "account": real Settings page, Coasys theme, fixture runtime. */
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

export const name = 'hosting account step gates sign-up on terms';
export const scenario = 'hosting:account';
export const widths = [390, 1280];
export async function check({ evaluate, measureText, screenshot, click, type }) {
  const problems = [...(await onlyStep(evaluate, 'account')), ...(await noOverflow(evaluate))];

  const flags = await evaluate(() => {
    const buttons = [...document.querySelectorAll('we-button')];
    return {
      signup: buttons.find((b) => b.textContent.trim() === 'Sign up')?.disabled,
      credential: !!document.querySelector(
        'input[type="password"], we-input[type="password"], we-credential-field, [type="password"]',
      ),
      markdown: !!document.querySelector('we-markdown'),
    };
  });
  if (!flags.signup) problems.push('sign-up enabled before terms are accepted');
  if (flags.markdown) problems.push('terms shown before they are opened');
  await click('we-button:text-is("Read beta terms")');
  const md = await evaluate(() => {
    const el = document.querySelector('we-markdown');
    const root = el?.shadowRoot ?? el;
    return {
      h1: !!root?.querySelector('h1'),
      strong: !!root?.querySelector('strong'),
      li: root?.querySelectorAll('li').length ?? 0,
    };
  });
  if (!md.h1 || !md.strong || md.li < 1) problems.push(`terms not rendered as markdown: ${JSON.stringify(md)}`);
  const box = await evaluate(() => {
    const sa = document.querySelector('we-scroll-area');
    const base = sa?.shadowRoot?.querySelector("[part='base']");
    return { top: base?.scrollTop ?? -1, height: sa?.getBoundingClientRect().height ?? -1 };
  });
  if (box.top !== 0) problems.push(`terms box opened scrolled to ${box.top}`);
  if (Math.abs(box.height - 240) > 2) problems.push(`terms box height ${box.height}, want a fixed 240`);
  await screenshot('harness-fixture-hosting-account');
  await click('we-checkbox');
  const enabled = await evaluate(
    () =>
      [...document.querySelectorAll('we-button')].find((b) => b.textContent.trim() === 'Sign up')?.disabled === false,
  );
  if (!enabled) problems.push('accepting displayed terms does not enable sign-up');
  return problems;
}
