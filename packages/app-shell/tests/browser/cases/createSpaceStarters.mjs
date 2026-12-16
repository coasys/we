/**
 * The create dialog offers Project management as a starter beside the app's kit and the empty space: the
 * kit stays the default (first), and Project management is only a choice made on purpose.
 */
export const name = 'the create dialog offers Project management as a starter, after the default';
export const scenario = 'space:create-starters';
export const widths = [1280];

export async function check({ click, count, type, hover, screenshot }) {
  const problems = [];
  await type('we-input input', 'Garden');
  await hover('text=Starts with');
  if (!(await count("text=Coasys's starter kit"))) problems.push('the app’s kit is not the default');
  if (await count('text=Project management')) problems.push('Project management shows before anybody asks to change');
  await click('we-button:has-text("Change")');
  await hover('text=Empty space');
  await screenshot?.('create-space-starters');
  for (const choice of ["Coasys's starter kit", 'Empty space', 'Project management'])
    if (!(await count(`we-button:has-text("${choice}")`))) problems.push(`Change does not offer ${choice}`);
  return problems;
}
