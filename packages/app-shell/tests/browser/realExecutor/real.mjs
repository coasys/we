/**
 * What a real executor answered (`realOutcomes.ts` wrote it), when `WE_REAL_OUTCOMES=<file.json>` names
 * the file. A case that finds it puts the executor's own words on the screen it photographs, so that
 * picture is captioned "real executor". Without it, a case uses its fixed test words.
 */
import { readFileSync } from 'node:fs';

export const real = process.env.WE_REAL_OUTCOMES
  ? JSON.parse(readFileSync(process.env.WE_REAL_OUTCOMES, 'utf8'))
  : null;

/** Gives the page the outcomes, before a case moves through its states. */
export async function giveReal(evaluate) {
  if (real) await evaluate((outcomes) => (window.__REAL_OUTCOMES__ = outcomes), real);
}
