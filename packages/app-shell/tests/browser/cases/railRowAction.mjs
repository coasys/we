/**
 * A rail row's own control at its end: WE's sidebar puts a space's settings beside each space.
 *
 * Closed, the rail has no room for it, so it is not drawn. Open, it sits inside its row at the right,
 * a long name truncates before it rather than running under it, and pressing it is the control's own
 * press, not the row's.
 */
export const name = 'a rail row’s end control';
export const scenario = 'rail:app';
export const widths = [900];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function check({ measureAll, count, hover, click, evaluate, screenshot }) {
  const problems = [];
  const cogs = () => measureAll('we-button[square] we-icon[name="gear"]');

  if ((await cogs()).length) problems.push('a cog is drawn while the rail is closed');

  await hover('#rail-host > *');
  await sleep(450);
  await screenshot('rail-row-action-open');

  const open = await cogs();
  if (open.length !== 2) return [...problems, `expected a cog beside each of the 2 spaces, found ${open.length}`];
  const rows = (await measureAll('[data-we-id] we-button[size="lg"]')).filter((b) => b.w > 0);
  const labels = (await measureAll('[data-we-id] we-text')).filter((b) => b.w > 0);
  open.forEach((cog, i) => {
    const row = rows[i];
    if (!row) return;
    if (cog.x + cog.w > row.x + row.w || cog.x < row.x + row.w / 2)
      problems.push(`cog ${i} at x=${cog.x} is not at the right end of its row (${row.x}–${row.x + row.w})`);
    if (cog.y < row.y || cog.y + cog.h > row.y + row.h) problems.push(`cog ${i} is not within its row's height`);
    const label = labels[i];
    if (label && label.x + label.w > cog.x - 2)
      problems.push(`label ${i} runs under its cog (ends ${label.x + label.w}, cog at ${cog.x})`);
  });

  const nested = await count('we-button we-button');
  if (nested) problems.push(`${nested} buttons sit inside another button`);

  await click('[data-we-id="s2"] we-button[square]');
  await sleep(100);
  const pressed = await evaluate(() => document.querySelector('#cog-pressed')?.getAttribute('data-cog'));
  if (pressed !== 's2') problems.push(`pressing the second cog set "${pressed}", not s2`);
  return problems;
}
