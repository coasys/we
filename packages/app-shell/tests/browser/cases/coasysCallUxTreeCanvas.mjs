/**
 * The call's rows in the tree while its page shows the canvas as the main view (`?view=canvas`, in the
 * call): Canvas is lit along with the side panes that are on. Its media is the other main view, so Canvas
 * being lit is what says the media is not showing (the sibling case, `coasys:call-ux-tree-panes`, has the
 * media up and Canvas off).
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name = "the tree: the call's Canvas row is lit while the canvas is the main view";
export const scenario = 'coasys:call-ux-tree-canvas';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 400)));
  await evaluate(async () => {
    const row = [...document.querySelectorAll('we-tree-item')].find((i) => i.value === 'call|call-1');
    row?.setOpen(true);
    await new Promise((r) => setTimeout(r, 500));
  });
  await screenshot('call-ux-tree-canvas');
  const rows = await evaluate(() =>
    [...document.querySelectorAll('we-tree-item')]
      .filter((i) => i.value?.startsWith('callpart|call-1|'))
      .map((i) => ({
        pane: i.value.split('|')[2],
        pressed: i.pressed,
        checked: i.shadowRoot?.querySelector('[part="row"]')?.getAttribute('aria-checked'),
      })),
  );
  const want = { transcript: true, canvas: true, interpretation: true };
  if (rows.map((r) => r.pane).join(',') !== 'transcript,canvas,interpretation')
    problems.push(`the rows are ${JSON.stringify(rows)}`);
  for (const r of rows) {
    if (r.pressed !== want[r.pane] || r.checked !== String(want[r.pane]))
      problems.push(`the ${r.pane} row is pressed=${r.pressed} checked=${r.checked}, wanted ${want[r.pane]}`);
  }
  return problems;
}
