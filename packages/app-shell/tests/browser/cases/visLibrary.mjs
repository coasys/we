/**
 * The chart library draws: every part's chart lays out marks, and nothing it asks for is outside the
 * grammar. Run under the light and the dark theme; `WE_BROWSER_SHOTS=<dir>` photographs each card
 * for the side-by-side against its hand-built target.
 */
export const name = 'Chart library: seventeen parts drawn in light and dark';
export const scenario = 'vis:library';
export const widths = [1400];
export const scales = [0, 1];

export async function check({ evaluate, screenshot }, _width, scale) {
  await evaluate(() => new Promise((r) => setTimeout(r, 600)));
  const ids = await evaluate(() => [...document.querySelectorAll('[id^="vis-"]')].map((el) => el.id));
  for (const id of ids) await screenshot(`${id}-${scale === 1 ? 'dark' : 'light'}`, `#${id}`);
  const counts = await evaluate(() =>
    [...document.querySelectorAll('[id^="vis-"]')].map((el) => ({
      id: el.id,
      charts: el.querySelectorAll('.we-vis svg').length,
      marks: el.querySelectorAll('[data-mark]').length,
    })),
  );
  const problems = [];
  if (counts.length !== 17) problems.push(`expected 17 parts, found ${counts.length}`);
  for (const c of counts)
    if (!c.charts || !c.marks) problems.push(`${c.id} drew ${c.marks} marks in ${c.charts} charts`);
  return problems;
}
