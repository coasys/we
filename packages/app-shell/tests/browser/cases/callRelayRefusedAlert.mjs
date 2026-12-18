/**
 * The call's problem alert after the relay refused this agent's join: it says which line gets
 * this agent into the call.
 */
export const name = "the call's problem alert: an unreachable relay names the line that turns it off";
export const scenario = 'call:relay-refused-alert';
export const widths = [420];

export async function check({ evaluate, screenshot }) {
  await screenshot('call-relay-refused-alert');
  const text = await evaluate(() => (document.querySelector('we-alert')?.textContent ?? '').trim());
  const problems = [];
  if (!text.includes("can't reach this call's relay")) problems.push('the alert does not say the relay is unreachable');
  if (!text.includes('Turn off the relay')) problems.push('the alert does not name the relay line');
  return problems;
}
