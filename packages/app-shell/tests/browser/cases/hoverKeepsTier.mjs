/**
 * Hovering a layout element keeps the values its width tier gave it.
 *
 * A state rule outranks a tier rule, so when it re-read a prop it fell back to the base value: the
 * Library's Mine / Marketplace / Examples buttons narrowed under the pointer, their padding dropping
 * from the wider tier's to the base's. Tiers now set a resting value that state rules read through.
 */
export const name = 'hovering keeps the tier values';
export const scenario = 'hover:keeps-tier';
export const widths = [900];

export async function check({ evaluate, hover }) {
  const problems = [];
  const box = () =>
    evaluate(() => {
      const el = document.querySelector('[data-probe="segment"]');
      const cs = getComputedStyle(el);
      return { width: el.getBoundingClientRect().width, left: cs.paddingLeft, color: cs.color };
    });

  const resting = await box();
  if (resting.left !== '16px') problems.push(`the wider tier's padding is not applied at rest: ${resting.left}`);
  await hover('[data-probe="segment"]');
  const lit = await box();
  if (lit.left !== resting.left) problems.push(`hovering changed the padding from ${resting.left} to ${lit.left}`);
  if (lit.width !== resting.width) problems.push(`hovering changed the width from ${resting.width} to ${lit.width}`);
  if (lit.color === resting.color) problems.push(`hovering did not recolour the text: ${lit.color}`);
  return problems;
}
