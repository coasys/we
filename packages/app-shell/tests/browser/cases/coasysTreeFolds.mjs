/**
 * The Coasys tree starts closed, and remembers what the person opened.
 *
 * - Nothing is open at the start: the space's own row, the Calls group and the call row are all folded,
 *   so what is under them is not on the page.
 * - Two rows opened are the only ones open, and are written to the device under the signed-in agent
 *   (`we-local:<did>:coasys.tree.open`), not under a key every account shares.
 * - The tree mounted again (a reload) finds the same two open and the rest closed.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes pictures.
 */
export const name = 'the tree: starts closed, and what was opened is open again after a remount';
export const scenario = 'coasys:call-ux-tree';
export const widths = [1280];

const KEY = 'we-local:did:me:coasys.tree.open';
const TWO = ['group|calls', 'knowledge|root'];

export async function check({ evaluate, call, screenshot }) {
  const problems = [];
  const settle = (ms = 500) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  /** Every row's value and label, whether it is open, and whether it is on the page. */
  const rows = () =>
    evaluate(() =>
      [...document.querySelectorAll('we-tree-item')].map((i) => ({
        value: i.value,
        label: i.label ?? '',
        open: Boolean(i.open),
        shown: i.getBoundingClientRect().height > 0,
      })),
    );
  const openValues = async () =>
    (await rows())
      .filter((r) => r.open)
      .map((r) => r.value)
      .sort();
  const stored = (key) => evaluate((k) => localStorage.getItem(k), key);

  await settle();
  await screenshot('tree-folds-closed');
  const closed = await rows();
  if (!closed.some((r) => r.value === 'knowledge|root' && r.shown)) problems.push('no "Space canvas" row on the page');
  if (!closed.some((r) => r.value === 'group|calls' && r.shown)) problems.push('no Calls row on the page');
  const first = await openValues();
  if (first.length) problems.push(`the tree starts with rows open: ${first.join(', ')}`);
  for (const hidden of ['Ship the beta', 'Weekly sync']) {
    if (closed.some((r) => r.label === hidden && r.shown))
      problems.push(`"${hidden}" is on the page with its group closed`);
  }
  if (await stored(KEY)) problems.push('something is remembered before anything was opened');

  // Open two rows, the way a press on a caret does: the row asks the template, whose state opens it.
  await evaluate(async () => {
    for (const v of ['knowledge|root', 'group|calls']) {
      const row = [...document.querySelectorAll('we-tree-item')].find((i) => i.value === v);
      row?.setOpen(true);
      await new Promise((r) => setTimeout(r, 250));
    }
  });
  await settle();
  await screenshot('tree-folds-two-open');
  const opened = await openValues();
  if (opened.join() !== TWO.join()) problems.push(`opening two rows left these open: ${opened.join(', ')}`);
  const text = await stored(KEY);
  if ((text ? JSON.parse(text).sort() : []).join() !== TWO.join())
    problems.push(`the device holds ${text} under ${KEY}, not the two rows`);
  if (await stored('we-local:coasys.tree.open')) problems.push('an entry was written without the agent in its key');

  // The tree drawn again, as after a reload: the same two open, nothing else.
  await call('mount', scenario, 1280);
  await settle(750);
  await screenshot('tree-folds-remounted');
  const again = await openValues();
  if (again.join() !== TWO.join())
    problems.push(`after a remount these are open: ${again.join(', ') || 'none'}; expected the two opened`);
  const after = await rows();
  for (const shown of ['Ship the beta', 'Weekly sync']) {
    if (!after.some((r) => r.label === shown && r.shown))
      problems.push(`"${shown}" is not on the page under its open row`);
  }
  return problems;
}
