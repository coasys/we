/**
 * The bar of the canvas page says which canvas is open, and a call's canvas can be linked to the space's.
 *
 * - A call's canvas: "Garden club › Weekly sync › Canvas", and a Link all to space canvas button.
 * - A made canvas: its title.
 * - The space's canvas: "Space canvas" and a "root" badge, and no Link all.
 *
 * The store member that links is a stand-in in this tier: it records what it was asked to link, so the
 * case proves the control sends the records and never a call, a channel or a canvas. The write itself is
 * the unit tests' (tests/recordCanvas.test.ts).
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes pictures.
 */
export const name = 'the canvas bar: which canvas is open, and Link all to space canvas';
export const scenario = 'coasys:call-ux-bar-call';
export const widths = [1280];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 600)));
  await screenshot('call-ux-bar-call');
  const text = await evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const buttons = await evaluate(() =>
    [...document.querySelectorAll('we-button')].map(
      (b) => b.label || b.getAttribute('label') || (b.textContent ?? '').trim(),
    ),
  );
  if (!/Garden club\s*(›\s*)?Weekly sync\s*(›\s*)?Canvas/.test(text))
    problems.push(`the call canvas's path is not shown: "${text}"`);
  if (!buttons.includes('Link all to space canvas')) problems.push(`no Link all button: ${buttons.join(' | ')}`);
  const linked = await evaluate(async () => {
    const b = [...document.querySelectorAll('we-button')].find(
      (x) => (x.label || x.getAttribute('label')) === 'Link all to space canvas',
    );
    b?.click();
    await new Promise((r) => setTimeout(r, 300));
    return globalThis.__linked ?? null;
  });
  const ids = (linked ?? [])
    .map((r) => r.id)
    .sort()
    .join(',');
  if (ids !== 'goal-beta,goal-docs,goal-test') problems.push(`Link all sent ${JSON.stringify(linked)}`);
  if ((linked ?? []).some((r) => ['CollectionBlock', 'Placement'].includes(r.entity)))
    problems.push('Link all sent a call or canvas');
  return problems;
}
