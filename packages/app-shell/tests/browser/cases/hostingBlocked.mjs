export const name = 'custody refusal rolls switch back and explains the block';
export const scenario = 'hosting:blocked';
export const widths = [390, 1280];
export async function check({ click, evaluate, screenshot, measureText }) {
  const problems = [];
  await click('we-switch');
  // Flush both the failed write and authoritative read-back, then Lit's update.
  await evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  const state = await evaluate(() => {
    const s = document.querySelector('we-switch');
    return {
      checked: s.checked,
      disabled: s.disabled,
      raw: document.getElementById('mount').textContent.includes('RPC 403'),
    };
  });
  if (state.checked || !state.disabled) problems.push(`switch did not roll back and lock: ${JSON.stringify(state)}`);
  if (state.raw) problems.push('raw RPC error shown outside Details');
  if (!(await measureText('Update the AD4M executor, then reconnect and enable hosting again.')))
    problems.push('update guidance missing');
  if (
    !(await measureText(
      'This older AD4M executor cannot enable hosting while the desktop custody channel is open. Update AD4M to host other people here. Only your own master key may stay in custody on this computer; hosted users never put theirs in its custody.',
    ))
  )
    problems.push('plain-language custody explanation missing');
  await screenshot('harness-fixture-hosting-blocked');
  await click('we-button:text-is("Details")');
  const raw = await evaluate(() => document.getElementById('mount').textContent.includes('RPC 403'));
  if (!raw) problems.push('Details does not disclose the original refusal');
  return problems;
}
