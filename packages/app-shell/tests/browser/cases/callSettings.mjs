/**
 * The call's More menu on the SFU with no refusal, where the space's call policy cannot be read:
 * the relay line shows, disabled.
 *
 * The pair to `callSettingsRefused`. A line enabled without a refusal would let a member switch a
 * call whose policy this executor cannot read.
 */
export const name = "the call's More menu: the relay line is disabled while the relay lets you in";
export const scenario = 'call:settings';
export const widths = [420];

export async function check({ evaluate, screenshot }) {
  await evaluate(
    () =>
      new Promise((resolve) => {
        const trigger = [...document.querySelectorAll('we-button')].find(
          (b) => (b.getAttribute('label') || b.label) === 'More controls',
        );
        trigger?.click();
        setTimeout(resolve, 200);
      }),
  );
  await screenshot('call-settings');
  const seen = await evaluate(() => {
    const line = [...document.querySelectorAll('we-text')].find(
      (t) => (t.textContent ?? '').trim() === 'Turn off relay',
    );
    const item = line?.closest('we-menu-item');
    return { relayLine: !!line, disabled: !!item && (item.hasAttribute('disabled') || item.disabled === true) };
  });
  const problems = [];
  if (!seen.relayLine) problems.push('the relay line did not render');
  if (!seen.disabled) problems.push('the relay line is enabled with no refusal and no readable policy');
  return problems;
}
