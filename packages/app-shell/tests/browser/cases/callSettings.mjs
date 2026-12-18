/**
 * The call's More menu on the SFU with no refusal: the relay line, and no refusal message.
 *
 * The pair to `callSettingsRefused`. A refusal message that showed without a refusal would tell
 * every member of a working call that the relay turned them away.
 */
export const name = "the call's More menu: no refusal message while the relay lets you in";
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
    const texts = [...document.querySelectorAll('we-text')].map((t) => (t.textContent ?? '').trim());
    return {
      relayLine: texts.includes('Turn off relay'),
      refusal: texts.some((t) => /relay/.test(t) && /reach|let/.test(t)),
    };
  });
  const problems = [];
  if (!seen.relayLine) problems.push('the relay line did not render');
  if (seen.refusal) problems.push('a refusal message shows with no refusal');
  return problems;
}
