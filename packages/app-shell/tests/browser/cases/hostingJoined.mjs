export const name = 'joined hosting shows users, rates and wallet';
export const scenario = 'hosting:joined';
export const widths = [1000];
export async function check({ measureText, screenshot, type, evaluate }) {
  const problems = [];
  for (const text of [
    'Network provision saved',
    'tenant@example.org',
    '25.00 credits · Metered',
    'compute: 0.001 HOT',
    '5. Host wallet',
  ]) {
    if (!(await measureText(text))) problems.push(`${text} missing`);
  }
  await screenshot('hosting-joined');
  await type('we-input input', 'REPLACE');
  const replaceEnabled = await evaluate(
    () =>
      [...document.querySelectorAll('we-button')].find(
        (button) => button.textContent.trim() === 'Replace network and join',
      )?.disabled === false,
  );
  if (!replaceEnabled)
    problems.push('typed replacement confirmation does not enable replacement for a verified account');
  return problems;
}
