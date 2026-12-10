/**
 * A call's settings on the SFU with no refusal: the topology and the switch, and no refusal message.
 *
 * The pair to `callSettingsRefused`. A refusal message that showed without a refusal would tell
 * every member of a working call that the relay turned them away.
 */
export const name = "a call's settings: no refusal message while the relay lets you in";
export const scenario = 'call:settings';
export const widths = [420];

export async function check({ evaluate, screenshot }) {
  await screenshot('call-settings');
  const seen = await evaluate(() => ({
    settings: [...document.querySelectorAll('we-text')].some((t) => (t.textContent ?? '').trim() === 'Call settings'),
    refusal: [...document.querySelectorAll('we-text')].some((t) =>
      /relay (didn't let|from here)/.test(t.textContent ?? ''),
    ),
  }));
  const problems = [];
  if (!seen.settings) problems.push('the call settings did not render');
  if (seen.refusal) problems.push('a refusal message shows with no refusal');
  return problems;
}
