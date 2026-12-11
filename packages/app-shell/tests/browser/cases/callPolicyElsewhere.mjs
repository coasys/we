/**
 * The call policy of a space that is not the open one.
 *
 * The call module reads and writes the open space's policy, so controls drawn on another space's
 * settings would show one space's choices and save them to another. The section says to open the
 * space instead.
 */
export const name = "a space's call policy: not shown for a space that is not open";
export const scenario = 'call:policy-elsewhere';
export const widths = [420];

export async function check({ evaluate, screenshot }) {
  await screenshot('policy-space-not-open');
  const seen = await evaluate(() => ({
    controls: document.querySelectorAll('we-switch, we-select, we-input').length,
    note: [...document.querySelectorAll('we-text')].some(
      (t) => (t.textContent ?? '').trim() === 'Open this space to change its call settings.',
    ),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  }));
  const problems = [];
  if (seen.controls) problems.push(`${seen.controls} call controls show for a space that is not open`);
  if (!seen.note) problems.push('nothing says to open the space');
  if (seen.overflow > 0) problems.push(`the page overflows by ${seen.overflow}px`);
  return problems;
}
