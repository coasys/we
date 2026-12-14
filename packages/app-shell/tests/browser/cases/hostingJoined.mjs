export const name = 'joined hosting shows users, rates and wallet';
export const scenario = 'hosting:joined';
export const widths = [390, 1280];
export async function check({ measureText, screenshot, type, evaluate, click }) {
  const problems = [];
  for (const text of [
    'Network provision saved',
    'tenant@example.org',
    '25.00 credits · Metered',
    'Local LLM (LLM)',
    '0.05 HOT per token',
    'Incoming total: 1.00 HOT (1 payment)',
    '6. Transfer out',
    '5. Host wallet',
  ]) {
    if (!(await measureText(text))) problems.push(`${text} missing`);
  }
  const controls = await evaluate(() => ({
    arbitraryOperation: [...document.querySelectorAll('we-form-field')].some((field) =>
      field.label?.startsWith('Operation'),
    ),
    unreviewedSend: [...document.querySelectorAll('we-button')].some(
      (button) => button.textContent.trim() === 'Send HOT',
    ),
    overflows: document.getElementById('mount').scrollWidth > document.getElementById('mount').clientWidth,
  }));
  if (controls.arbitraryOperation) problems.push('arbitrary unmetered operation editor is still present');
  if (controls.unreviewedSend) problems.push('send action is available without reviewing a transfer');
  if (controls.overflows) problems.push('hosting settings overflow their surface');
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
  await click('we-button:text-is("Edit")');
  if (!(await measureText('Rate for link write'))) problems.push('metered rate Edit does not open its editor');
  return problems;
}
