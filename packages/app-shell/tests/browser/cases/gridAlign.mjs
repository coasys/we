/**
 * A grid's `ay` aligns its cells down their row, and `ax` across.
 *
 * Grid mapped its axes as a column does, so `ay: 'start'` became `justify-content` — which in a grid
 * slides the tracks sideways — and a short cell still stretched to the tallest one in its row. The
 * composition page's stage grew to the height of the column beside it.
 */
export const name = "a grid's ay keeps a short cell short";
export const scenario = 'grid:align';
export const widths = [700];

export async function check({ evaluate }) {
  const [short, tall] = await evaluate(() =>
    ['short', 'tall'].map((probe) => document.querySelector(`[data-probe="${probe}"]`).getBoundingClientRect().height),
  );
  if (tall !== 240) return [`the tall cell is ${tall}px, not 240px`];
  return short >= tall ? [`ay: 'start' did not keep the short cell short: ${short}px beside ${tall}px`] : [];
}
