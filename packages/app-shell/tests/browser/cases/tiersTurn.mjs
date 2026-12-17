/**
 * A breakpoint turns a column into a row and gives a grid its columns.
 *
 * Both validated, typechecked and did nothing: `direction` was stripped from every variant and a
 * grid's tracks had no variable to travel in, so a page written to open out on a desktop stayed a
 * phone's. Every template saying `mdUpProps: { columns: 3 }` was drawn in one column.
 */
export const name = 'a breakpoint turns a column to a row and gives a grid its columns';
export const scenario = 'ds:tiers-turn';
export const widths = [500, 1000];

export async function check({ measure, evaluate, hover }, width) {
  const problems = [];
  const wide = width >= 900;
  const read = async (when) => {
    const [stack, a, b, c, d, e] = await Promise.all(
      ['#stack', '#a', '#b', '#c', '#d', '#e'].map((selector) => measure(selector)),
    );
    if (wide) {
      if (a.y !== b.y || b.x <= a.x) problems.push(`${when}: the column did not become a row`);
      if (b.x + b.w !== stack.x + stack.w) problems.push(`${when}: the row is not at its far end (ax)`);
      if (a.y !== stack.y) problems.push(`${when}: the row is not at the top (ay)`);
      if (c.y !== d.y || d.y !== e.y) problems.push(`${when}: the grid has no third column`);
    } else {
      if (a.x !== b.x || b.y <= a.y) problems.push(`${when}: the column is not a column`);
      if (Math.abs(a.y - stack.y - (stack.h - 88) / 2) > 1) problems.push(`${when}: the column is not centred (ay)`);
      if (c.x !== d.x || d.y <= c.y) problems.push(`${when}: the grid is not one column`);
    }
  };
  await read('at rest');
  await hover('#stack');
  await read('under the pointer');

  const styles = await evaluate(() => ({
    leaf: getComputedStyle(document.querySelector('#leaf')).borderRadius,
    sides: getComputedStyle(document.querySelector('#sides')).padding,
  }));
  if (styles.leaf !== '0px 100% 0px 0px') problems.push(`a corner each was drawn as ${styles.leaf}`);
  if (styles.sides !== '10px 20px') problems.push(`px beside p was drawn as ${styles.sides}`);
  return problems;
}
