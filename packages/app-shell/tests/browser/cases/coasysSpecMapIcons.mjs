/**
 * A spec card on the Coasys spec map has its icon beside its title, and the icon's middle level with the
 * middle of the title's capitals: an icon set by the middle of the line box, which carries room for
 * descenders, sits high beside the words.
 *
 * Measured from ink, not boxes: the glyph's own drawn bounds, and the capitals from the font's cap height
 * above the baseline. Within half a pixel, at the zoom the map opens at.
 */
export const name = 'a spec card centres its icon on its title';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

export async function check({ evaluate, screenshot }) {
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 1500)));
  await screenshot?.('coasys-spec-map');
  const cards = await evaluate(() => {
    const all = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        out.push(el);
        if (el.shadowRoot) all(el.shadowRoot, out);
      }
      return out;
    };
    const labels = all(document).filter((el) => el.classList?.contains('we-graph__card-label'));
    const ctx = document.createElement('canvas').getContext('2d');
    return labels
      .filter((label) => label.previousElementSibling?.classList.contains('we-graph__card-icon'))
      .slice(0, 6)
      .map((label) => {
        const icon = label.previousElementSibling;
        const path = icon?.shadowRoot?.querySelector('svg');
        const ink = path ? [...path.querySelectorAll('path,circle,rect,line,polyline,polygon')] : [];
        const boxes = ink.map((p) => p.getBoundingClientRect());
        const top = Math.min(...boxes.map((b) => b.top));
        const bottom = Math.max(...boxes.map((b) => b.bottom));
        const style = getComputedStyle(label);
        ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const m = ctx.measureText('H');
        const range = document.createRange();
        range.selectNodeContents(label);
        const rect = range.getClientRects()[0];
        // The map is zoomed, so the font's metrics, which are unscaled, are scaled by how tall the text
        // drew against how tall the font says it is.
        const scale = rect.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent);
        const baseline = rect.top + m.fontBoundingBoxAscent * scale;
        const caps = baseline - (m.actualBoundingBoxAscent * scale) / 2;
        const svgBox = path.getBoundingClientRect();
        const iconBox = icon.getBoundingClientRect();
        const labelBox = label.getBoundingClientRect();
        return {
          text: label.textContent,
          icon: true,
          inkMiddle: (top + bottom) / 2,
          capsMiddle: caps,
          svg: [svgBox.top, svgBox.height],
          host: [iconBox.top, iconBox.height],
          label: [labelBox.top, labelBox.height],
        };
      });
  });
  if (process.env.WE_BROWSER_DUMP) console.log(JSON.stringify(cards, null, 1));
  const problems = [];
  if (!cards.length) problems.push('no spec card label found');
  for (const card of cards) {
    // An icon with no ink measures `NaN`, and `NaN > 0.5` is false: refuse it rather than pass it.
    if (!Number.isFinite(card.inkMiddle) || !Number.isFinite(card.capsMiddle))
      problems.push(`"${card.text}": no ink to measure (icon ${card.inkMiddle}, capitals ${card.capsMiddle})`);
    else if (Math.abs(card.inkMiddle - card.capsMiddle) > 0.5)
      problems.push(
        `"${card.text}": icon middle ${card.inkMiddle.toFixed(1)}, capitals' middle ${card.capsMiddle.toFixed(1)}`,
      );
  }
  return problems;
}
