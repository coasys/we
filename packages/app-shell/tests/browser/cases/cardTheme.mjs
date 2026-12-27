/**
 * A Card reads its theme's `components.card` as a primitive reads its own entry: a border with its
 * width, style and sides, its words, and a state's fill and border. A lit card does not light the
 * card inside it, and a card no theme styles draws no border at all.
 */
export const name = 'a card takes its theme’s border, words and hover';
export const scenario = 'card:theme';
export const widths = [480];

/** A colour as 0–255 channels, from `rgb(…)` or the `color(srgb …)` a surface's opacity mix gives. */
const channels = (colour) => {
  const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(colour);
  if (srgb)
    return srgb
      .slice(1, 4)
      .map((c) => Math.round(Number(c) * 255))
      .join(',');
  return (/^rgba?\((\d+), (\d+), (\d+)/.exec(colour) ?? []).slice(1, 4).join(',');
};

export async function check({ evaluate, hover, pointTo }) {
  const problems = [];
  const read = (probe) =>
    evaluate((probe) => {
      const cs = getComputedStyle(document.querySelector(`[data-probe="${probe}"]`));
      return {
        top: cs.borderTopWidth,
        bottom: `${cs.borderBottomWidth} ${cs.borderBottomStyle}`,
        fontSize: cs.fontSize,
        transform: cs.textTransform,
        fill: cs.backgroundColor,
      };
    }, probe);

  const plain = await read('plain');
  if (plain.top !== '0px' || !plain.bottom.startsWith('0px'))
    problems.push(`an unthemed card draws a border: ${JSON.stringify(plain)}`);

  const outer = await read('outer');
  if (outer.bottom !== '3px dashed' || outer.top !== '0px')
    problems.push(`the theme's bottom border is drawn as ${JSON.stringify(outer)}`);
  if (outer.fontSize !== '13px' || outer.transform !== 'uppercase')
    problems.push(`the theme's words are drawn as ${outer.fontSize} ${outer.transform}`);

  const innerBefore = await read('inner');
  await hover('[data-probe="inner"]');
  const innerLit = await read('inner');
  if (channels(innerLit.fill) !== '16,32,48')
    problems.push(`a hovered card is filled ${innerLit.fill}, not the theme's hover fill`);
  // The pointer over the inner card is over the outer one too; move it to the outer card's own edge.
  const corner = await evaluate(() => {
    const box = document.querySelector('[data-probe="outer"]').getBoundingClientRect();
    return [box.left + 3, box.top + 3];
  });
  await pointTo(corner[0], corner[1]);
  const innerUnderLitOuter = await read('inner');
  if (innerUnderLitOuter.fill !== innerBefore.fill)
    problems.push(`a lit card lit the card inside it: ${innerUnderLitOuter.fill}, at rest ${innerBefore.fill}`);
  return problems;
}
