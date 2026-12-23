/**
 * The Coasys tree's Social DNA: under it, "This space" holds the space's own definitions under three
 * headings, in order: Shape types (its classes, in the app's word for them), Flows (the flows written) and Views. A shape is a leaf: its
 * records are on its page, not rows under it. A flow put away is not listed, WE's plumbing and built-in
 * blocks are not shapes of the space, and there are no list rows for record types, templates, the
 * policy or the flows in progress. The Look section below holds templates and themes, so its rows are
 * left out of what is read here.
 *
 * Rows are opened by setting `open` on them, as the tree's own state would; choosing one would also
 * navigate, which this case has nowhere to do.
 */
export const name = "the Coasys tree's Social DNA";
export const scenario = 'coasys:tree-dna';
export const widths = [320];

const ROWS = ['Social DNA', 'This space'];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  // A row by its label exactly, allowing the count a kind carries after it.
  await evaluate(async (rows) => {
    const label = (item) => item.firstElementChild?.textContent?.trim() ?? '';
    for (const text of rows) {
      for (const item of [...document.querySelectorAll('we-tree-item')].filter((i) =>
        new RegExp(`^${text}\\d*$`, 'i').test(label(i)),
      ))
        item.open = true;
      // Each level's rows are drawn once the level above is open.
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, ROWS);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  const shown = await evaluate(() =>
    [...document.querySelectorAll('we-tree-item')]
      .filter((i) => i.closest('we-tree')?.label !== 'Look' && i.closest('we-tree')?.getAttribute('label') !== 'Look')
      .filter((i) => i.getBoundingClientRect().height > 0)
      .map((i) => [...i.children].find((c) => c.getAttribute('slot') !== 'children')?.textContent?.trim() ?? ''),
  );
  const at = (text) => shown.findIndex((row) => new RegExp(`^${text}\\d*$`, 'i').test(row));
  // This space's rows, in order: the Shape types heading and its shape, the Flows heading and its flow, then Views.
  const order = ['This space', 'Shape types', 'Hive', 'Flows', 'Review', 'Views'].map(at);
  for (const [n, text] of ['This space', 'Shape types', 'Hive', 'Flows', 'Review', 'Views'].entries())
    if (order[n] < 0) problems.push(`no "${text}" row`);
  if (order.every((i) => i >= 0) && order.some((i, n) => n > 0 && i < order[n - 1]))
    problems.push(`This space's rows are out of order: ${order.join(', ')}`);
  // A shape is a leaf, a flow put away is not listed, plumbing and built-in blocks are not the space's,
  // and the old list rows are gone.
  for (const row of [
    'Like',
    'In review',
    'Old process',
    'Placement',
    'Task',
    'Record types',
    'Flow types',
    'Templates',
    'Blocks',
    'Built in',
    'Policy',
    'Models',
    'Workflows',
    'Active flows',
    'Fix the roof',
    'Paint the gate',
  ])
    if (at(row) >= 0) problems.push(`a "${row}" row`);
  // A flow is a definition, so its own row carries no count, as a shape's does not.
  if (shown.some((row) => /^Review\d+$/.test(row))) problems.push('the flow written carries a count');
  if (problems.length) problems.push(`rows shown: ${shown.join(' | ')}`);
  await screenshot?.('coasys-tree-dna');
  return problems;
}
