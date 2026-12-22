/**
 * A live preview is drawn when it is about to be seen, not when its card mounts.
 *
 * Every card on a shelf mounted a whole template at once, on the main thread, so opening a grid of
 * them was one long task. A card far below the screen now holds a placeholder until it scrolls near.
 */
export const name = 'a live preview far below the screen is not drawn until it scrolls near';
export const scenario = 'library:previews-in-view';
export const widths = [700];

export async function check({ evaluate }) {
  await new Promise((resolve) => setTimeout(resolve, 800));
  const state = () =>
    evaluate(() =>
      [0, 13].map((i) => {
        const card = document.querySelector(`#card-${i}`);
        return { drawn: Boolean(card?.querySelector('.drawn')), waiting: Boolean(card?.querySelector('we-skeleton')) };
      }),
    );
  const problems = [];
  const [top, bottom] = await state();
  if (!top.drawn) problems.push('the first card, on screen, is not drawn');
  if (top.waiting) problems.push('the first card still shows its placeholder');
  if (bottom.drawn) problems.push('the last card, far below the screen, is drawn already');
  if (!bottom.waiting) problems.push('the last card has no placeholder in its place');
  await evaluate(() => document.querySelector('#card-13').scrollIntoView());
  await new Promise((resolve) => setTimeout(resolve, 800));
  const [, scrolled] = await state();
  if (!scrolled.drawn) problems.push('the last card is not drawn once it is scrolled to');
  if (scrolled.waiting) problems.push('the last card keeps its placeholder once drawn');
  return problems;
}
