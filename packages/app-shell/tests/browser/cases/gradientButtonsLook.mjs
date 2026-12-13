/**
 * A gradient button draws its label over the gradient, and keeps the gradient when hovered.
 *
 * The gradient is a layer over the button's fill. It was lifted under the label by raising the
 * button's own children, and a label is slotted, so nothing was raised: an icon or a word passed in
 * drew under the gradient, invisible, and appeared only on hover, when the gradient faded out and left
 * the flat accent fill. jsdom paints nothing, so only a browser can say which layer is on top; a
 * picture of both states goes to WE_BROWSER_SHOTS for looking at.
 */
export const name = 'a gradient button draws its label over the gradient, and keeps it on hover';
export const scenario = 'ds:gradient-buttons';
export const widths = [600];

const layer = (evaluate, id) =>
  evaluate((id) => {
    const base = document.getElementById(id).shadowRoot.querySelector("[part='base']");
    const before = getComputedStyle(base, '::before');
    return {
      isolation: getComputedStyle(base).isolation,
      z: before.zIndex,
      opacity: before.opacity,
      content: before.content,
    };
  }, id);

export async function check({ evaluate, hover, screenshot }) {
  const problems = [];
  await screenshot('gradient-rest');
  for (const id of ['mic', 'labelled']) {
    const rest = await layer(evaluate, id);
    if (rest.content === 'none') problems.push(`${id}: no gradient layer drawn`);
    if (rest.isolation !== 'isolate' || rest.z !== '-1') {
      problems.push(`${id}: the gradient is not beneath the label (isolation ${rest.isolation}, z-index ${rest.z})`);
    }
    await hover(`#${id}`);
    await evaluate(() => new Promise((r) => setTimeout(r, 300)));
    const hovered = await layer(evaluate, id);
    if (Number(hovered.opacity) < 0.99)
      problems.push(`${id}: hover fades the gradient out (opacity ${hovered.opacity})`);
  }
  await screenshot('gradient-hover');
  // An ordinary button draws no gradient layer at all.
  const plain = await layer(evaluate, 'plain');
  if (plain.content !== 'none') problems.push('a button without a gradient drew a gradient layer');
  return problems;
}
