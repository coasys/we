/** The Coasys base app's first run on a computer, in Glow: the guest row says "Continue as guest". */
import { guestRowProblems, readFirstRun } from '../firstRunProbe.mjs';

export const name = 'the Coasys base first run on a computer';
export const scenario = 'coasys:base-first-run';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  const seen = await readFirstRun(evaluate);
  const problems = guestRowProblems(seen);
  if (seen.alerts.length) problems.push(`an alert shows: ${JSON.stringify(seen.alerts)}`);
  await screenshot('base-first-run');
  return problems;
}
