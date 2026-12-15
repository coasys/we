/**
 * The Coasys flows page opens the record chosen alone. A flow's row (under a bundle's or "This space"'s
 * Flows heading) opens the page at `/workflows?flow=<name>`; a record opens it with `?card=` as well; the page then shows that record and none of the others going through
 * the flow, and the bar's trail ends at it.
 */
export const name = 'the Coasys flows page opens the record chosen alone';
export const scenario = 'coasys:flows-record';
export const widths = [900];

const CHOSEN = 'Paint the gate';
const OTHERS = ['Fix the roof', 'Order the tiles'];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  await screenshot?.('coasys-flows-record');

  // How many times each title is drawn: the chosen one in the trail and as the page's heading.
  const drawn = await evaluate(
    (titles) => {
      const leaves = [...document.querySelectorAll('*')].filter(
        (el) => el.children.length === 0 && el.getBoundingClientRect().height > 0,
      );
      return titles.map((title) => leaves.filter((el) => el.textContent?.trim() === title).length);
    },
    [CHOSEN, ...OTHERS],
  );
  if (drawn[0] < 2) problems.push(`"${CHOSEN}" is drawn ${drawn[0]} time(s), not in the trail and as the heading`);
  OTHERS.forEach((title, i) => {
    if (drawn[i + 1]) problems.push(`"${title}" is drawn beside the chosen record`);
  });
  return problems;
}
