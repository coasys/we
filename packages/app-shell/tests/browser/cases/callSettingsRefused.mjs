/**
 * The call's More menu after this agent could not reach the call's relay.
 *
 * The line that turns the relay off is enabled, although the space's call policy cannot be read:
 * it is the way into the call. The refusal itself shows in the call's problem banner.
 */
export const name = "the call's More menu: an unreachable relay enables the line that turns it off";
export const scenario = 'call:settings-refused';
export const widths = [420];

const open = () =>
  new Promise((resolve) => {
    const trigger = [...document.querySelectorAll('we-button')].find(
      (b) => (b.getAttribute('label') || b.label) === 'More controls',
    );
    trigger?.click();
    setTimeout(resolve, 200);
  });

const read = () => {
  const line = [...document.querySelectorAll('we-text')].find((t) => (t.textContent ?? '').trim() === 'Turn off relay');
  const item = line?.closest('we-menu-item');
  return { relayLine: !!line, disabled: !!item && (item.hasAttribute('disabled') || item.disabled === true) };
};

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(open);
  await screenshot('call-settings-refused');
  const seen = await evaluate(read);
  if (!seen.relayLine) problems.push('no relay line in the More menu');
  if (seen.disabled) problems.push('the relay line is disabled after a refused join');
  return problems;
}
