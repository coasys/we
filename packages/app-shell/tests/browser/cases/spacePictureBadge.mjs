/**
 * A space's tile says it can be changed with a camera badge on its corner: the camera sits in the
 * middle of its disc, the veil under the pointer hides the letters rather than dimming them, a tile
 * with no picture goes straight to the picker, and one with a picture opens a menu of what to do.
 */
export const name = 'a space tile changes its picture from a camera badge and a menu';
export const scenario = 'space:picture-badge';
export const widths = [1100];

export async function check({ evaluate, hover, click, count, screenshot }) {
  const problems = [];
  await screenshot('rest', '[data-probe="empty"]');

  // The glyph's own drawing, not its box, centred in the disc: within a pixel either way.
  const off = await evaluate(() => {
    const disc = document.querySelector('[data-probe="empty"] .editable-image__badge');
    const svg = disc?.querySelector('we-icon')?.shadowRoot?.querySelector('svg');
    if (!disc || !svg) return null;
    const d = disc.getBoundingClientRect();
    const g = svg.getBoundingClientRect();
    return [g.left + g.width / 2 - (d.left + d.width / 2), g.top + g.height / 2 - (d.top + d.height / 2)];
  });
  if (!off) problems.push('no camera badge on the tile');
  else if (Math.abs(off[0]) > 1 || Math.abs(off[1]) > 1)
    problems.push(`the camera sits ${off.map((n) => n.toFixed(1)).join(', ')}px off its disc's centre`);

  await hover('[data-probe="empty"] .editable-image');
  await new Promise((r) => setTimeout(r, 400));
  await screenshot('hover', '[data-probe="empty"]');
  const veil = await evaluate(() => {
    const el = document.querySelector('[data-probe="empty"] .editable-image__overlay--badge');
    const cs = el && getComputedStyle(el);
    return cs ? { opacity: cs.opacity, blur: cs.backdropFilter } : null;
  });
  if (!veil || veil.opacity !== '1' || !veil.blur.includes('blur'))
    problems.push(`the veil under the pointer does not hide the letters: ${JSON.stringify(veil)}`);

  // No picture, no menu: nothing to adjust or remove.
  if ((await count('[data-probe="empty"] we-popover')) !== 0) problems.push('an empty tile offers a menu');

  await click('[data-probe="pictured"] .editable-image');
  await new Promise((r) => setTimeout(r, 400));
  await screenshot('menu');
  const entries = await evaluate(() =>
    [...document.querySelectorAll('[data-probe="pictured"] we-menu-item')].map((el) => el.textContent.trim()),
  );
  const wanted = ['Upload a picture', 'Adjust this one', 'Remove picture'];
  if (JSON.stringify(entries) !== JSON.stringify(wanted))
    problems.push(`the menu offers ${JSON.stringify(entries)}, not ${JSON.stringify(wanted)}`);
  await cropSteps({ click, screenshot, evaluate });
  return problems;
}

/** The crop step, as "Adjust this one" opens it on the picture there: a square tile's and a cover's. */
async function cropSteps({ click, screenshot, evaluate }) {
  for (const probe of ['pictured', 'cover']) {
    // The pictured tile's menu is open already, from the check above.
    if (probe !== 'pictured') await click(`[data-probe="${probe}"] .editable-image`);
    await new Promise((r) => setTimeout(r, 300));
    await click(`[data-probe="${probe}"] we-menu-item:has-text("Adjust this one")`);
    await new Promise((r) => setTimeout(r, 900));
    await screenshot(`crop-${probe}`);
    await evaluate(() => document.querySelector('we-modal')?.close?.());
    await new Promise((r) => setTimeout(r, 300));
  }
}
