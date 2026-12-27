/**
 * A space's tile says it can be changed by dimming to a camera under the pointer, with nothing on it
 * at rest. The veil hides the letters rather than dimming them, by blurring what the tile shows (a
 * blurred veil, a backdrop filter, drew as a dark square past the corners and then a hairline round
 * itself), and keeps to the tile's rounded corners. A tile with no picture goes straight to the
 * picker, and one with a picture opens a menu of what to do.
 */
export const name = 'a space tile changes its picture from a camera under the pointer and a menu';
export const scenario = 'space:picture-camera';
export const widths = [1100];

export async function check({ evaluate, hover, click, count, screenshot }) {
  const problems = [];
  await screenshot('rest', '[data-probe="empty"]');

  // Nothing at rest: the old corner disc is gone, and the veil is out of sight.
  const atRest = await evaluate(() => {
    const el = document.querySelector('[data-probe="empty"] .editable-image__overlay--camera');
    return el ? getComputedStyle(el).opacity : null;
  });
  if (atRest !== '0') problems.push(`the veil shows at rest: opacity ${atRest}`);
  if ((await count('[data-probe="empty"] .editable-image__badge')) !== 0) problems.push('a disc on the tile at rest');

  await hover('[data-probe="empty"] .editable-image');
  await new Promise((r) => setTimeout(r, 400));
  await screenshot('hover', '[data-probe="empty"]');
  const veil = await evaluate(() => {
    const el = document.querySelector('[data-probe="empty"] .editable-image__overlay--camera');
    const tile = document.querySelector('[data-probe="empty"] .editable-image');
    const shown = document.querySelector('[data-probe="empty"] .editable-image__shown');
    const cs = el && getComputedStyle(el);
    return cs && tile && shown
      ? {
          opacity: cs.opacity,
          blur: getComputedStyle(shown).filter,
          radius: cs.borderTopLeftRadius,
          tile: getComputedStyle(tile).borderTopLeftRadius,
        }
      : null;
  });
  if (!veil || veil.opacity !== '1' || !veil.blur.includes('blur'))
    problems.push(`the veil under the pointer does not hide the letters: ${JSON.stringify(veil)}`);
  else if (veil.radius !== veil.tile || veil.radius === '0px')
    problems.push(`the veil's corners (${veil.radius}) are not the tile's (${veil.tile})`);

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
