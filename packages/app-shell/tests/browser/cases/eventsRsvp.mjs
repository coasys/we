/**
 * Answering an event in the Events template: one button per answer the space offers, the press a
 * `core.respond` drawn before it lands — the chosen answer filled and the person on the roster — and
 * a second answer replacing the first, since a person gives one answer to a thing.
 */
export const name = 'answering an event';
export const scenario = 'blank';
export const widths = [420];

export async function check({ click, evaluate, screenshot }) {
  const problems = [];
  const settle = () => evaluate(() => new Promise((r) => setTimeout(r, 200)));
  const answers = () =>
    evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('#mount we-button')]
          .filter((b) => /^(Going|Maybe)$/.test((b.textContent ?? '').trim()))
          .map((b) => [(b.textContent ?? '').trim(), b.variant]),
      ),
    );
  // A real press: a click the page did not make itself is not somebody asking, and writes nothing.
  const press = async (label) => {
    await click(`#mount we-button:has-text("${label}")`);
    return true;
  };

  await evaluate(() => window.__harness.operationsProbe('events'));
  await settle();
  const before = await answers();
  if (before.Going !== 'soft' || before.Maybe !== 'soft')
    return [`the answers did not draw unchosen: ${JSON.stringify(before)}`];

  if (!(await press('Going'))) return ['no Going button'];
  await settle();
  const drawn = await answers();
  if (drawn.Going !== 'solid') problems.push(`Going was not drawn chosen before it landed: ${JSON.stringify(drawn)}`);

  await evaluate(() => window.__harness.operationsLand());
  await settle();
  const landed = await answers();
  if (landed.Going !== 'solid') problems.push(`Going went once it landed: ${JSON.stringify(landed)}`);

  await press('Maybe');
  await settle();
  const replaced = await answers();
  if (replaced.Maybe !== 'solid' || replaced.Going !== 'soft')
    problems.push(`Maybe did not replace Going: ${JSON.stringify(replaced)}`);
  await screenshot('events-rsvp');
  return problems;
}
