/**
 * The Coasys tree's Social DNA: Record types (the space's own classes, then other apps', each with its
 * namespace), Flow types (the flows written) and Templates, which holds the space's templates and then its
 * Themes, Views and Blocks. A class is a leaf: its records are on its page, not rows under it. At the
 * top, Flows lists each record still running, latest first. Built in and Policy are not in the tree;
 * they are on the Social DNA page.
 *
 * Rows are opened by setting `open` on them, as the tree's own state would; choosing one would also
 * navigate, which this case has nowhere to do.
 */
export const name = "the Coasys tree's Social DNA";
export const scenario = 'coasys:tree-dna';
export const widths = [320];

const ROWS = ['Flows', 'Social DNA', 'Record types', 'Flow types', 'Templates'];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  // A row by its label exactly, allowing the count a kind carries after it: "Hive" must not find a
  // topic described as "Hives, honey and swarms".
  await evaluate(async (rows) => {
    const label = (item) => item.firstElementChild?.textContent?.trim() ?? '';
    for (const text of rows) {
      for (const item of [...document.querySelectorAll('we-tree-item')].filter((i) =>
        new RegExp(`^${text}\\d*$`).test(label(i)),
      ))
        item.open = true;
      // Each level's rows are drawn once the level above is open.
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }, ROWS);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  const shown = await evaluate(() =>
    [...document.querySelectorAll('we-tree-item')]
      .filter((i) => i.getBoundingClientRect().height > 0)
      .map((i) => [...i.children].find((c) => c.getAttribute('slot') !== 'children')?.textContent?.trim() ?? ''),
  );
  const has = (text) => shown.some((row) => row.startsWith(text));
  for (const row of [
    'Social DNA',
    'Record types',
    'Hive',
    'Questionconv://',
    'Review',
    'Templates',
    'Themes',
    'Views',
    'Blocks',
  ])
    if (!has(row)) problems.push(`no "${row}" row`);
  // A class is a leaf; the old groups are gone; the builder's rows are in the settings, not the tree;
  // WE's plumbing is not a class of the space's; a flow put away is not listed.
  for (const row of [
    'Like',
    'In review',
    'This space',
    'Other apps',
    'Workflows',
    'Models',
    'Built in',
    'Policy',
    'Space templates',
    'Active flows',
    'Placement',
    'Old process',
  ])
    if (has(row)) problems.push(`a "${row}" row`);
  // Social DNA's rows, in order: Record types, Flow types, Templates; and Templates' own, after it: Themes, Views, Blocks.
  const dna = shown.findIndex((row) => /^Social DNA$/.test(row));
  if (dna < 0) problems.push('no Social DNA row without a count');
  const order = ['Record types', 'Flow types', 'Templates', 'Themes', 'Views', 'Blocks'].map((t) =>
    shown.findIndex((row, i) => i > dna && new RegExp(`^${t}\\d*$`).test(row)),
  );
  if (order.some((i, n) => i < 0 || (n > 0 && i < order[n - 1])))
    problems.push(`Social DNA's rows are out of order: ${order.join(', ')}`);
  // Flows at the top counts its two rows, each a record by name and its step, the latest first.
  if (!shown.includes('Flows2')) problems.push('Flows does not count the two running');
  const roof = shown.findIndex((row) => row.startsWith('Fix the roof'));
  const gate = shown.findIndex((row) => row.startsWith('Paint the gate'));
  if (roof < 0 || gate < 0) problems.push('the running records are not listed under Flows');
  else if (roof > gate) problems.push('the running records are not latest first');
  if (roof >= 0 && !shown[roof].endsWith('Checking'))
    problems.push(`a running record does not show its step: ${shown[roof]}`);
  // One Flows row, the running ones at the top; the flows written are Flow types, inside Social DNA.
  const flows = shown.filter((row) => /^Flows\d*$/.test(row));
  if (flows.length !== 1) problems.push(`${flows.length} Flows rows, not one`);
  // A flow is a definition, so its own row carries no count, as a class's does not.
  if (!shown.includes('Review'))
    problems.push(`the flow written carries a count: ${shown.find((r) => r.startsWith('Review'))}`);
  await screenshot?.('coasys-tree-dna');
  return problems;
}
