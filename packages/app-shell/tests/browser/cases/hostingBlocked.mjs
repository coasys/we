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
  if (!(await measureText('Hosting from the desktop app needs a design decision — see PR')))
    problems.push('next-step placeholder missing');
  if (
    !(await measureText(
      "This desktop app keeps your identity's master key on this computer (custody channel). Hosting other people needs multi-user mode, which the executor refuses while that channel is open, so another person's session could never reach your key.",
    ))
  )
    problems.push('plain-language custody explanation missing');
  await screenshot('hosting-blocked');
  await click('we-button:text-is("Details")');
  const raw = await evaluate(() => document.getElementById('mount').textContent.includes('RPC 403'));
  if (!raw) problems.push('Details does not disclose the original refusal');
  return problems;
}
