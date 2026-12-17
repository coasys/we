/**
 * The create dialog has one list, "Social DNA": a row per entry of the registry, each with a checkbox,
 * its icon, its own name and description and what it brings. The app in use (Coasys) is ticked until
 * somebody ticks otherwise; ticking Project management too, or unticking everything, reaches
 * `createSpace` as the one list of ids. Nothing in it is a starter picker or an "Also add" group.
 *
 * `WE_BROWSER_SHOTS` photographs the list at each width.
 */
export const name = 'the create dialog lists the social DNA to install, the app’s ticked, and passes the ticked ids';
export const scenario = 'space:create-shared';
export const widths = [1280, 560];

export async function check({ click, count, type, hover, evaluate, screenshot }) {
  const problems = [];
  await type('we-input input', 'Garden');
  await hover('text=Social DNA');
  for (const gone of ['Starts with', 'Also add', 'Change', 'Empty space'])
    if (await count(`text=${gone}`)) problems.push(`the old “${gone}” is still in the dialog`);
  const rows = () =>
    evaluate(() => [...document.querySelectorAll('we-checkbox')].map((box) => [box.label, Boolean(box.checked)]));
  const sent = () => evaluate(() => document.body.getAttribute('data-social-dna'));

  const first = await rows();
  if (
    JSON.stringify(first) !==
    JSON.stringify([
      ['Discussions', true],
      ['Project management', false],
    ])
  )
    problems.push(`the list starts as ${JSON.stringify(first)}, not the app ticked and the rest not`);
  // Each row says what it is in the bundle's own words, with what it brings.
  for (const text of ['Your community’s conversations', 'Goals as a tree', '5 record types · 2 workflows'])
    if (!(await count(`text=${text}`))) problems.push(`no row says “${text}”`);
  const icons = await evaluate(() =>
    [...document.querySelectorAll('we-icon')]
      .map((icon) => icon.name)
      .filter((n) => n === 'tree-structure' || n === 'kanban'),
  );
  if (icons.length !== 2) problems.push(`rows do not show their own icons: ${JSON.stringify(icons)}`);
  await screenshot?.('create-space-social-dna');

  await click('we-checkbox >> nth=1');
  const both = await rows();
  if (
    JSON.stringify(both) !==
    JSON.stringify([
      ['Discussions', true],
      ['Project management', true],
    ])
  )
    problems.push(`ticking Project management left ${JSON.stringify(both)}`);
  await click('we-button:has-text("Create Space")');
  if ((await sent()) !== '["coasys","project-management"]')
    problems.push(`createSpace got ${await sent()}, not both ticked ids`);

  // Unticking everything is an empty space: an empty list, not the default.
  await click('we-checkbox >> nth=0');
  await click('we-checkbox >> nth=1');
  const none = await rows();
  if (
    JSON.stringify(none) !==
    JSON.stringify([
      ['Discussions', false],
      ['Project management', false],
    ])
  )
    problems.push(`unticking left ${JSON.stringify(none)}`);
  await screenshot?.('create-space-social-dna-none');
  await click('we-button:has-text("Create Space")');
  if ((await sent()) !== '[]')
    problems.push(`nothing ticked reached createSpace as ${await sent()}, not an empty list`);
  return problems;
}
