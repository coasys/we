/**
 * A running call's bar: the Live badge beside Join, and the transcript export.
 *
 * The badge was `md`, a size bigger than the `sm` Join pill beside it, which is what the eye compares
 * it with. An md badge also had no gap, so its dot touched the word. Measured rather than asserted from
 * props, because both are arithmetic a browser does: a badge's height is its size's component height
 * plus the theme's offset.
 */
export const name = "a call's bar: Live as tall as Join, and the export";
export const scenario = 'coasys:call-bar';
export const widths = [900];

export async function check({ evaluate, partStyle, screenshot }) {
  const problems = [];
  await screenshot('coasys-call-bar');

  const boxes = await evaluate(() => {
    const box = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, h: r.height, mid: r.top + r.height / 2 };
    };
    const badge = document.querySelector('we-badge');
    const join = [...document.querySelectorAll('we-button')].find((b) => (b.textContent ?? '').trim() === 'Join');
    return { badge: box(badge), button: box(join), dot: !!badge?.querySelector('we-animated-icon') };
  });
  if (!boxes.badge) return ['no Live badge'];
  if (!boxes.button) return ['no Join button'];
  if (!boxes.dot) problems.push('the Live badge has no animated dot');
  if (Math.abs(boxes.badge.h - boxes.button.h) > 1) {
    problems.push(`the Live badge is ${boxes.badge.h}px tall beside a ${boxes.button.h}px Join pill`);
  }
  if (Math.abs(boxes.badge.mid - boxes.button.mid) > 1) {
    problems.push(`the badge's middle is ${Math.round(boxes.badge.mid - boxes.button.mid)}px off the button's`);
  }

  const gap = await partStyle('we-badge', 'column-gap');
  if (!gap || gap === '0px' || gap === 'normal') problems.push(`no gap between the dot and Live (${gap})`);

  // The export asks for this call's transcript.
  const exported = await evaluate(async () => {
    const button = [...document.querySelectorAll('we-button')].find(
      (b) => b.getAttribute('label') === 'Export the transcript' || b.label === 'Export the transcript',
    );
    if (!button) return 'no button';
    button.click();
    await new Promise((r) => setTimeout(r, 50));
    return globalThis.__exported ?? 'not called';
  });
  if (exported !== 'call-1') problems.push(`the export button gave ${exported}, not call-1`);

  // The Interpretation button opens the call page's own drawer, and shuts it on a second press.
  const drawer = await evaluate(async () => {
    const find = () =>
      [...document.querySelectorAll('we-button')].find(
        (b) => b.getAttribute('label') === 'Interpretation' || b.label === 'Interpretation',
      );
    const button = find();
    if (!button) return 'no button';
    const before = button.expanded;
    button.click();
    await new Promise((r) => setTimeout(r, 50));
    const open = find()?.expanded;
    find()?.click();
    await new Promise((r) => setTimeout(r, 50));
    return { before, open, shut: find()?.expanded };
  });
  if (drawer === 'no button') {
    problems.push('no Interpretation button');
  } else if (drawer.before !== false || drawer.open !== true || drawer.shut !== false) {
    problems.push(
      `the Interpretation drawer went ${drawer.before} → ${drawer.open} → ${drawer.shut}, not false → true → false`,
    );
  }

  return problems;
}
