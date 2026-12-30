/**
 * The "+" at the end of the Coasys tree's Social DNA title opens the space's settings at its Social DNA
 * (the Vocabulary section), where the space's definitions are edited. It used to open the bundle library,
 * which is not where a space's Social DNA is changed.
 *
 * Pressed with the real pointer. The shell's two ways out are marked on the body by the scenario.
 */
export const name = 'the Coasys tree, the Social DNA plus opens the space settings at its vocabulary';
export const scenario = 'coasys:tree-dna-plus';
export const widths = [320];

export async function check({ evaluate, pressAt, screenshot }) {
  const problems = [];
  const at = await evaluate(() => {
    const button = [...document.querySelectorAll('we-button')].find((b) =>
      ['Edit Social DNA', 'Add a bundle'].includes(b.getAttribute('label') ?? b.label),
    );
    const box = button?.getBoundingClientRect();
    return box && box.width > 0 ? { x: box.x + box.width / 2, y: box.y + box.height / 2, label: button.label } : null;
  });
  if (!at) return ['no "+" on the Social DNA title'];
  if (at.label !== 'Edit Social DNA') problems.push(`the plus is labelled "${at.label}", not "Edit Social DNA"`);
  await pressAt(at.x, at.y);
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)));
  const went = await evaluate(() => ({
    settings: document.body.getAttribute('data-settings'),
    view: document.body.getAttribute('data-view'),
  }));
  if (went.settings !== 'vocabulary')
    problems.push(`the space settings were opened at ${went.settings ?? 'nothing'}, not vocabulary`);
  if (went.view) problems.push(`the plus also opened the ${went.view} view`);
  // The harness has no settings surface to open, so the picture states where the press went.
  await evaluate((w) => {
    const note = document.createElement('div');
    note.style.cssText =
      'position:fixed;left:8px;bottom:8px;right:8px;padding:8px;background:#fff;color:#000;font:12px sans-serif;border:1px solid #000';
    note.textContent = w.settings
      ? `Pressed +: space settings opened at "${w.settings}"`
      : w.view
        ? `Pressed +: opened the "${w.view}" view`
        : 'Pressed +: nothing opened';
    note.id = 'dna-plus-note';
    document.body.append(note);
  }, went);
  await screenshot?.('dna-plus-target');
  // The page is shared by the cases after this one: the note must not cover their controls.
  await evaluate(() => document.getElementById('dna-plus-note')?.remove());
  return problems;
}
