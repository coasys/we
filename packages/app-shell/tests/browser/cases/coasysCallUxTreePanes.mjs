/**
 * The call's rows in the tree while its page is open: switches for the panes, lit for the ones the address
 * names (here Transcript and Interpretation), each announcing `aria-checked`, and none of them the tree's
 * selected row.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name = "the tree: a call's rows are lit for the panes that are on";
export const scenario = 'coasys:call-ux-tree-panes';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await evaluate(async () => {
    const row = [...document.querySelectorAll('we-tree-item')].find((i) => i.value === 'call|call-1');
    row?.dispatchEvent(new CustomEvent('we-open-change', { detail: { open: true }, bubbles: true }));
    if (row) row.open = true;
    await new Promise((r) => setTimeout(r, 500));
  });
  await screenshot('call-ux-tree-panes');
  const rows = await evaluate(() =>
    [...document.querySelectorAll('we-tree-item')]
      .filter((i) => i.value?.startsWith('callpart|call-1|'))
      .map((i) => ({
        pane: i.value.split('|')[2],
        pressed: i.pressed,
        checked: i.shadowRoot?.querySelector('[part="row"]')?.getAttribute('aria-checked'),
        selected: i.selected,
      })),
  );
  const want = { transcript: true, canvas: false, interpretation: true };
  if (rows.map((r) => r.pane).join(',') !== 'transcript,canvas,interpretation')
    problems.push(`the rows are ${JSON.stringify(rows)}`);
  for (const r of rows) {
    if (r.pressed !== want[r.pane] || r.checked !== String(want[r.pane]))
      problems.push(`the ${r.pane} row is pressed=${r.pressed} checked=${r.checked}, wanted ${want[r.pane]}`);
    if (r.selected) problems.push(`the ${r.pane} row is the tree's selected row`);
  }
  return problems;
}
