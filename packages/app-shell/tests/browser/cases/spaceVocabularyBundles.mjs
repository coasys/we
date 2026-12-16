/**
 * The space settings' Vocabulary section lists the built-in bundles that can be added to this space —
 * Project management — each with an Add button that reaches the bundle store with the bundle's id.
 */
export const name = "the space settings' vocabulary lists the bundles that can be added, with an Add button";
export const scenario = 'space:vocabulary-bundles';
export const widths = [1280];

export async function check({ count, evaluate, pressAt, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  await screenshot?.('space-vocabulary-bundles');
  if (!(await count('text=Bundles'))) problems.push('no Bundles card in the vocabulary section');
  if (!(await count('text=Project management'))) return [...problems, 'no Project management row'];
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
