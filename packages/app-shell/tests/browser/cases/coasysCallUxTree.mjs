/**
 * The Coasys tree with a finished call, and the records its interpretation filed.
 *
 * - The call row opens into Transcript, Interpretation and Canvas.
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
  for (const part of ['transcript', 'interpretation', 'canvas']) {
    if (!open.some((l) => l.startsWith(`callpart|call-1|${part}`)))
      problems.push(`no ${part} row under the call: ${open.join(' ; ')}`);
  }
  for (const t of ['Ship the beta', 'Write the guide', 'Test with a friend']) {
    if (!(await text()).includes(t)) problems.push(`"${t}" is not in the tree: ${open.join(' ; ')}`);
  }
  return problems;
}
