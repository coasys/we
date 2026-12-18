/**
 * The space gate for a dataset another app made: its set-up part, in the middle of the template's
 * area, with the form prefilled from that app's own record.
 */
import { placed, read } from './spaceGate.mjs';

export const name = 'the space gate, setting up';
export const scenario = 'spaceGate:initialize';
export const widths = [1200, 390];

export async function check({ evaluate, screenshot }, width) {
  const seen = await evaluate(read);
  const problems = await placed(seen, 'Set Up This Space in WE', width);
  if (!seen.inputs.includes('Friends of the Allotment'))
    problems.push(`the name is not prefilled — the fields hold ${JSON.stringify(seen.inputs)}`);
  if (!seen.buttons.includes('Initialize as WE Space')) problems.push(`no set-up button — ${seen.buttons.join(', ')}`);
  await screenshot(`space-gate-initialize-${width}`);
  return problems;
}
