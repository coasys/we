/** The Coasys in-session first run ("Set up Coasys"), in Glow: the guest row says "Continue as guest". */
import { guestRowProblems, readFirstRun } from '../firstRunProbe.mjs';

export const name = 'the Coasys in-session first run';
export const scenario = 'coasys:session-first-run';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  const seen = await readFirstRun(evaluate);
  const problems = guestRowProblems(seen);
  if (seen.alerts.length) problems.push(`an alert shows: ${JSON.stringify(seen.alerts)}`);
  if (seen.buttons.some((t) => t.startsWith('Try again')))
    problems.push('"Try again" is drawn while the identity is known');
  await screenshot('session-first-run');
  return problems;
}
