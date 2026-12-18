/** UI fixture, not a live-executor custody proof (covered in AD4M's Rust tests). */
export const name = 'current executor permits desktop hosting';
export const scenario = 'hosting:enable';
export const widths = [390, 1280];
export async function check({ click, evaluate, screenshot, measureText }) {
  const problems = [];
  await click('we-switch');
  await evaluate(async () => new Promise((resolve) => setTimeout(resolve, 30)));
  const state = await evaluate(() => {
    const control = document.querySelector('we-switch');
    return { checked: control.checked, disabled: control.disabled };
  });
  if (!state.checked || state.disabled) problems.push(`hosting toggle not enabled: ${JSON.stringify(state)}`);
  if (!(await measureText('How would you like to host?'))) problems.push('hosting mode step missing');
  if (await measureText('Update the AD4M executor, then reconnect and enable hosting again.'))
    problems.push('legacy refusal shown after a successful enable');
  await screenshot('harness-fixture-hosting-enabled');
  return problems;
}
