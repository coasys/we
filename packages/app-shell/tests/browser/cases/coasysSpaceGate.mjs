/**
 * The space gate under the Coasys app, which brings none of its own: WE's, in Glow, the same join
 * part and button.
 */
import { placed, read } from './spaceGate.mjs';

export const name = 'the space gate in the Coasys app';
export const scenario = 'spaceGate:coasys';
export const widths = [1200];

export async function check({ evaluate, screenshot }, width) {
  const seen = await evaluate(read);
  const problems = await placed(seen, 'Join this Space', width);
  if (!seen.buttons.includes('Join Space')) problems.push(`no Join Space button — ${seen.buttons.join(', ')}`);
  await screenshot('space-gate-coasys');
  return problems;
}
