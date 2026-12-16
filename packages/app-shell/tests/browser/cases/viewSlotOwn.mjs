/**
 * A view slot draws the view chosen for it, in order: the reader's choice in the address, then the
 * community's, then the template's own — and a choice of a view that does not fit is passed over.
 * Rendered rather than only expanded, because what can go wrong is the renderer's: the `$each` that
 * binds `subject` drawing nothing, or the `$if` chain picking the wrong branch. See `viewSlotScenario`.
 */
export const name = 'with nothing chosen, a view slot draws the template’s own view';
export const scenario = 'viewSlot:own';
export const widths = [480];

export async function check({ evaluate }) {
  const problems = [];
  const drawn = await evaluate(() =>
    [...document.querySelectorAll('[data-testid]')].map((el) => [
      el.getAttribute('data-testid'),
      el.textContent?.trim(),
    ]),
  );
  if (drawn.length !== 1) problems.push(`${drawn.length} views drawn, wanted one`);
  const [id, words] = drawn[0] ?? [];
  if (id !== 'own') problems.push(`drew ${id ?? 'nothing'}, wanted own`);
  else if (words !== 'The template’s own flow page')
    problems.push(`said "${words}", wanted "The template’s own flow page"`);
  return problems;
}
