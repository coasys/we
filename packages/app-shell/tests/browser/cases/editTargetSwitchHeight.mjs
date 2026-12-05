/**
 * The editor bar's Page | App switch stands as tall as the bar's other clusters.
 *
 * Each cluster of the editing bar — undo and redo, Preview and Visual, the panels — is a pill around
 * buttons of their own size, and the switch was the one pill around small ones, so it sat lower than
 * the rest of the bar. Measured against a button as the other clusters draw theirs, since which size a
 * button paints is the primitive's and only a browser answers it.
 */
export const name = 'the editor bar’s Page | App switch is as tall as its other buttons';
export const scenario = 'security:self-firing-events';
export const widths = [320];

export async function check({ call, evaluate }) {
  const problems = [];
  await call('ownerCardProbe', 'targets');
  try {
    const heights = await evaluate(async () => {
      // A button as the bar's other clusters draw theirs: the primitive's own size, square, an icon in it.
      const reference = document.createElement('we-button');
      reference.setAttribute('variant', 'ghost');
      reference.setAttribute('square', '');
      reference.innerHTML = '<we-icon name="eye"></we-icon>';
      document.body.append(reference);
      await customElements.whenDefined('we-button');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const tall = (el) => Math.round(el.getBoundingClientRect().height);
      const switchButtons = [...document.querySelectorAll('[data-we-edit-target-switch] we-button')].map(tall);
      const expected = tall(reference);
      reference.remove();
      return { switchButtons, expected };
    });
    if (!heights.switchButtons.length) problems.push('no switch was drawn');
    for (const height of heights.switchButtons)
      if (height !== heights.expected)
        problems.push(`a switch button is ${height}px tall, the bar's other buttons ${heights.expected}px`);
  } finally {
    await call('editorProbeDispose');
  }
  return problems;
}
