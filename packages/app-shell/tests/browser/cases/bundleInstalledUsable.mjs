/**
 * An app already installed can still go into a space: the prompt asks only where, and its button says
 * what it does rather than Install or Update.
 */
export const name = 'an app already installed can be added to a space';
export const scenario = 'bundle:installed-usable';
export const widths = [420];

export async function check({ count, click }) {
  const problems = [];
  if (!(await count('text=You can still use it in a space')))
    problems.push('it does not say it can be used in a space');
  if (await count('text=Just save it to my library')) problems.push('it offers the library, where it already is');
  if (await count('we-button:has-text("Update")')) problems.push('it offers an Update that would change nothing');
  await click('we-button:has-text("Add to space")');
  if (!(await count('body[data-bundle-confirmed]'))) problems.push('Add to space did not confirm');
  return problems;
}
