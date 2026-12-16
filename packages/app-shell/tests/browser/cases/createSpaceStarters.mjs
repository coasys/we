/**
 * The create dialog keeps the app's kit as the default starter and lists the built-in bundles with no
 * starter of their own under "Also add", unticked: Project management is not a starter, and ticking it
 * reaches `createSpace` beside the starter, so the space gets the kit and the bundle.
 */
export const name = 'the create dialog keeps the kit as the starter and offers Project management under Also add';
export const scenario = 'space:create-starters';
export const widths = [1280];

export async function check({ click, count, type, hover, evaluate, screenshot }) {
  const problems = [];
  await type('we-input input', 'Garden');
  await hover('text=Starts with');
  if (!(await count("text=Coasys's starter kit"))) problems.push('the app’s kit is not the default');
  if (!(await count('text=Also add'))) return [...problems, 'no Also add group'];
  if (!(await count('text=Project management'))) problems.push('Also add does not list Project management');
  const ticked = () =>
    evaluate(() => [...document.querySelectorAll('we-checkbox')].map((box) => [box.label, Boolean(box.checked)]));
  const before = await ticked();
  if (JSON.stringify(before) !== JSON.stringify([['Project management', false]]))
    problems.push(`Also add starts as ${JSON.stringify(before)}, not one unticked box`);

  await click('we-button:has-text("Change")');
  await hover('text=Empty space');
  for (const choice of ["Coasys's starter kit", 'Empty space'])
    if (!(await count(`we-button:has-text("${choice}")`))) problems.push(`Change does not offer ${choice}`);
  if (await count('we-button:has-text("Project management")')) problems.push('Project management is still a starter');
  await click('we-button:has-text("Coasys\'s starter kit")');

  await click('we-checkbox');
  const after = await ticked();
  if (JSON.stringify(after) !== JSON.stringify([['Project management', true]]))
    problems.push(`ticking left Also add as ${JSON.stringify(after)}`);
  await hover('text=Starts with');
  await screenshot?.('create-space-starters');

  await click('we-button:has-text("Create Space")');
  const added = await evaluate(() => document.body.getAttribute('data-also-add'));
  if (added !== '["project-management"]') problems.push(`createSpace got also-add ${added}`);
  const starter = await evaluate(() => document.body.getAttribute('data-starter'));
  if (starter !== 'coasys-default') problems.push(`the starter reached createSpace as ${starter}, not the kit`);
  return problems;
}
