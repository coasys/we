/**
 * The Look section's theme swatch shows whole in its picture in every theme: the card inside it
 * neither runs past the picture's foot nor out at its sides, whatever the theme's corners, padding
 * and type, at the narrowest and widest a card's picture gets.
 */
export const name = 'a theme swatch shows its whole window in every theme';
export const scenario = 'look:theme-swatches';
export const widths = [1200];

export async function check({ evaluate, screenshot }) {
  await screenshot?.('swatches');
  return evaluate(() => {
    const problems = [];
    for (const cell of document.querySelectorAll('[data-probe^="swatch:"]')) {
      const card = cell.querySelector('[data-swatch="card"]');
      // The picture: the box the swatch is clipped to, the nearest one 70px tall around the card.
      let picture = card.parentElement;
      while (picture && picture !== cell && Math.round(picture.getBoundingClientRect().height) !== 70)
        picture = picture.parentElement;
      if (picture === cell) picture = null;
      if (!card || !picture) {
        problems.push(`${cell.dataset.probe}: no swatch drawn`);
        continue;
      }
      const c = card.getBoundingClientRect();
      const p = picture.getBoundingClientRect();
      if (c.bottom > p.bottom - 2 || c.right > p.right - 2 || c.top < p.top || c.height < 20)
        problems.push(
          `${cell.dataset.probe}: the card (${Math.round(c.top - p.top)}–${Math.round(c.bottom - p.top)}px, ` +
            `${Math.round(c.width)} wide) does not sit inside the ${Math.round(p.height)}px picture`,
        );
    }
    return problems;
  });
}
