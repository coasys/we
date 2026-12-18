/**
 * The space settings' Vocabulary section lists the social DNAs this space can have, from the same
 * registry as the create dialog: the one it has is marked Added, each other has an Add button that
 * reaches the bundle store with the bundle's id. Nothing is filtered by what a bundle holds.
 */
export const name = "the space settings' vocabulary lists the social DNA, the space's marked and the rest with Add";
export const scenario = 'space:vocabulary-bundles';
export const widths = [1280, 560];

export async function check({ count, evaluate, pressAt, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  await screenshot?.('space-vocabulary-bundles');
  if (!(await count('text=Social DNA'))) problems.push('no Social DNA card in the vocabulary section');
  if (!(await count('text=Project management'))) return [...problems, 'no Project management row'];
  if (!(await count('text=Goals as a tree'))) problems.push('a row does not show its own description');
  if (!(await count('text=Added'))) problems.push('the social DNA the space has is not marked');
  const adds = await evaluate(() =>
    [...document.querySelectorAll('we-button')]
      .map((b) => b.label)
      .filter((label) => /^Add .* to this space$/.test(label)),
  );
  if (JSON.stringify(adds) !== JSON.stringify(['Add Project management to this space']))
    problems.push(`the Add buttons are ${JSON.stringify(adds)}, not one for the entry the space lacks`);
  const at = await evaluate(() => {
    const box = [...document.querySelectorAll('we-button')]
      .find((b) => b.label === 'Add Project management to this space')
      ?.getBoundingClientRect();
    return box && box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
  });
  if (!at) return [...problems, 'no Add button on the Project management row'];
  await pressAt(at.x, at.y);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  const added = await evaluate(() => document.body.getAttribute('data-added'));
  if (added !== 'project-management') problems.push(`Add reached the store with ${added}, not project-management`);
  return problems;
}
