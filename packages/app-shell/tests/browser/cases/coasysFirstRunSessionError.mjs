/** The Coasys in-session first run after a custody read that failed: the alert says why. */
import { guestRowProblems, readFirstRun } from '../firstRunProbe.mjs';

export const name = 'the Coasys in-session first run with a failed identity read';
export const scenario = 'coasys:session-first-run-error';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  const seen = await readFirstRun(evaluate);
  const problems = guestRowProblems(seen);
  if (!seen.alerts.some((t) => t.includes('Something went wrong: Couldn’t read your identity')))
    problems.push(`no read-error alert — the alerts say ${JSON.stringify(seen.alerts)}`);
  await screenshot('session-first-run-error');
  return problems;
}
