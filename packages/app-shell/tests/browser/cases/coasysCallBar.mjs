/**
 * A running call's bar: the Live badge beside Join, and a switch for each pane of the call's page.
 *
 * The badge was `md`, a size bigger than the `sm` Join pill beside it, which is what the eye compares
 * it with. An md badge also had no gap, so its dot touched the word. Measured rather than asserted from
 * props, because both are arithmetic a browser does: a badge's height is its size's component height
 * plus the theme's offset.
 */
export const name = "a call's bar: Live as tall as Join, and switches for the panes";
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

  // The bar has no export of its own: the transcript pane's header carries it.
  const exports = await evaluate(
    () =>
      [...document.querySelectorAll('we-button')].filter(
        (b) => b.getAttribute('label') === 'Export the transcript' || b.label === 'Export the transcript',
      ).length,
  );
  if (exports !== 0) problems.push(`the bar has ${exports} Export button(s), wanted none`);

  // The Interpretation switch is on while its pane is (a live call shows all three), and a press turns it off and on.
  const flipped = await evaluate(async () => {
    const find = () =>
      [...document.querySelectorAll('we-button')].find((b) =>
        (b.getAttribute('label') || b.label || '').startsWith('Interpretation'),
      );
    const button = find();
    if (!button) return 'no button';
    const read = () => [find().pressed, find().shadowRoot?.querySelector('button')?.getAttribute('aria-pressed')];
    const before = read();
    button.click();
    await new Promise((r) => setTimeout(r, 100));
    const off = read();
    find().click();
    await new Promise((r) => setTimeout(r, 100));
    return { before, off, on: read() };
  });
  if (flipped === 'no button') {
    problems.push('no Interpretation switch');
  } else if (
    JSON.stringify(flipped) !== JSON.stringify({ before: [true, 'true'], off: [false, 'false'], on: [true, 'true'] })
  ) {
    problems.push(`the Interpretation switch went ${JSON.stringify(flipped)}`);
  }

  return problems;
}
