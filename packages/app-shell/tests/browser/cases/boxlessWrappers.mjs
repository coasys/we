/**
 * A stylesheet that looks through the renderer's box-less wrappers finds what is inside them.
 *
 * The artboard's placement and the rules of `dividers` both reach past a `display: contents` wrapper
 * by its `data-we-boxless` mark. What a missed one looks like is measured here, as jsdom does no
 * layout: a scrap below the one before it rather than at its coordinates, a row with no line.
 *
 * The last check is about cost. A rule that reads the `style` attribute, as these two did, makes
 * Chrome restyle everything below an element on every write to its inline style.
 */
export const name = 'an artboard and a ruled list reach through box-less wrappers';
export const scenario = 'ds:boxless-wrappers';
export const widths = [480];

/** Where each scrap belongs, from the artboard's corner. */
const PLACES = {
  one: [10, 10],
  'one-later': [110, 10],
  two: [10, 70],
  'two-later': [110, 70],
  styled: [10, 130],
  flowed: [210, 10],
};

export async function check({ evaluate, measure, screenshot }) {
  const problems = [];
  await screenshot('boxless-wrappers');

  const board = await measure('[data-we-artboard]');
  if (!board) return ['no artboard was drawn'];
  for (const [id, [x, y]] of Object.entries(PLACES)) {
    const at = await measure(`#${id}`);
    if (!at) problems.push(`scrap "${id}" was not drawn`);
    else if (at.x - board.x !== x || at.y - board.y !== y)
      problems.push(`scrap "${id}" is at ${at.x - board.x},${at.y - board.y}, not ${x},${y}`);
  }

  const lines = await evaluate(() =>
    ['row-1', 'row-2', 'row-3', 'row-4'].map((id) => getComputedStyle(document.getElementById(id)).borderTopWidth),
  );
  if (lines.join() !== '0px,1px,1px,1px') problems.push(`the list's rules are ${lines.join()}, not 0px,1px,1px,1px`);

  const costly = await evaluate(() => {
    // A rule inside `@media`, `@layer` or another rule costs the same.
    const selectors = (rules) =>
      [...rules].flatMap((rule) => [rule.selectorText ?? '', ...(rule.cssRules ? selectors(rule.cssRules) : [])]);
    return [...document.styleSheets]
      .flatMap((sheet) => selectors(sheet.cssRules))
      .filter((selector) => /\[style\b/.test(selector));
  });
  for (const selector of costly) problems.push(`a rule selects on the style attribute: ${selector}`);

  return problems;
}
