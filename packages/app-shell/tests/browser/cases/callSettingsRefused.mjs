/**
 * A call's settings after this agent could not reach the call's relay.
 *
 * The refusal shows beside the topology switch, in the danger colour, and the switch to mesh stays
 * there to get past it. The case also renders the popover with no refusal, which is how it looked
 * before, so the two screenshots compare.
 */
export const name = "a call's settings: an unreachable relay beside the switch to mesh";
export const scenario = 'call:settings-refused';
export const widths = [420];

const read = () => {
  const texts = [...document.querySelectorAll('we-text')].map((t) => (t.textContent ?? '').trim());
  const switchButton = [...document.querySelectorAll('we-button')].find((b) =>
    /switch/i.test((b.textContent ?? '').trim()),
  );
  return {
    refusal: texts.find((t) => t.includes("can't reach this call's relay")) ?? null,
    switchLabel: switchButton ? (switchButton.textContent ?? '').trim() : null,
  };
};

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await screenshot('call-settings-refused');
  const seen = await evaluate(read);
  if (!seen.refusal) problems.push('no refusal message in the call settings');
  if (!seen.switchLabel) problems.push('no switch beside the refusal');
  return problems;
}
