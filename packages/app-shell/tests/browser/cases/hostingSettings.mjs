/** Local operator settings render with the real schema and design system, without a live executor. */
export const name = 'hosting signup and replacement are gated';
export const scenario = 'hosting:signup';
export const widths = [540, 1000];
export async function check({ evaluate, measureText, screenshot, click }) {
  const problems = [];
  if (!(await measureText('Hosting'))) problems.push('hosting heading missing');
  const flags = await evaluate(() => {
    const buttons = [...document.querySelectorAll('we-button')];
    const disabled = (text) => buttons.find((b) => b.textContent.trim() === text)?.disabled;
    return {
      signup: disabled('Sign up'),
      join: disabled('Join HoloFuel'),
      replace: disabled('Replace network and join'),
      credential: !!document.querySelector('input[type="password"], we-input[type="password"]'),
    };
  });
  if (!flags.signup || !flags.join || !flags.replace)
    problems.push('signup/join/replacement enabled without prerequisites');
  if (!flags.credential) problems.push('protected index password field missing');
  await screenshot('hosting-signup');
  await click('we-checkbox');
  const enabled = await evaluate(
    () =>
      [...document.querySelectorAll('we-button')].find((button) => button.textContent.trim() === 'Sign up')
        ?.disabled === false,
  );
  if (!enabled) problems.push('accepting displayed terms does not enable sign-up');
  return problems;
}
