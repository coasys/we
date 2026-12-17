/**
 * The Coasys tree with a finished call, and the records its interpretation filed.
 *
 * - The call row opens into Transcript, Canvas and Interpretation: switches for the panes of its page,
 *   none lit while the call's page is not open.
 * - The tree under the root lists the filed records (none is placed on the space's canvas) and the
 *   connections between them.
 * - The root row says "Space canvas".
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes pictures.
 */
export const name = 'the tree: a call opens into three rows, and the root holds what the call filed';
export const scenario = 'coasys:call-ux-tree';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  const text = () =>
    evaluate(
      () =>
        document.body.innerText +
        ' ' +
        [...document.querySelectorAll('we-tree-item')].map((i) => i.label ?? '').join(' | '),
    );
  const labels = () =>
    evaluate(() => [...document.querySelectorAll('we-tree-item')].map((i) => `${i.value}=${i.label ?? ''}`));
  await evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await screenshot('call-ux-tree-closed');
  const before = await labels();
  if (!before.some((l) => l.includes('Space canvas'))) problems.push(`no "Space canvas" row: ${before.join(' ; ')}`);
  if (!before.some((l) => l.startsWith('call|call-1'))) problems.push(`no call row: ${before.join(' ; ')}`);

  await evaluate(async () => {
    for (const v of ['call|call-1', 'knowledge|root']) {
      const row = [...document.querySelectorAll('we-tree-item')].find((i) => i.value === v);
      row?.dispatchEvent(new CustomEvent('we-open-change', { detail: { open: true }, bubbles: true }));
      if (row) row.open = true;
      await new Promise((r) => setTimeout(r, 200));
    }
  });
  await evaluate(() => new Promise((r) => setTimeout(r, 500)));
  await screenshot('call-ux-tree-open');
  const open = await labels();
  const partRows = open.filter((l) => l.startsWith('callpart|call-1|')).map((l) => l.split('=')[0].split('|')[2]);
  if (partRows.join(',') !== 'transcript,canvas,interpretation')
    problems.push(`the rows under the call are ${partRows.join(',')}, not transcript,canvas,interpretation`);
  const lit = await evaluate(() =>
    [...document.querySelectorAll('we-tree-item')].filter((i) => i.value?.startsWith('callpart|') && i.pressed),
  );
  if (lit.length) problems.push(`${lit.length} pane rows are lit though the call's page is not open`);
  for (const t of ['Ship the beta', 'Write the guide', 'Test with a friend']) {
    if (!(await text()).includes(t)) problems.push(`"${t}" is not in the tree: ${open.join(' ; ')}`);
  }
  return problems;
}
