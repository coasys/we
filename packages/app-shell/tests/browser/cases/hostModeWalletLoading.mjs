/**
 * The host's wallet before the node's ledger answered, as right after a start: the dashboard and the
 * Wallet page say the balance is loading, or could not be read yet, with a spinner that has a size.
 * "No balance yet" is an answer, and none has come.
 */
export const name = 'host mode: a wallet not read yet is loading, never "No balance yet"';
export const scenario = 'host-mode-app:wallet-loading';
export const widths = [390, 1280];

const LOADING = 'Loading balance…';
const FAILED = 'Could not read the balance yet. Trying again…';

// Page, the lines it holds, how many spinners stand beside them, and what must not be there.
const PAGES = [
  ['dashboard-wallet-loading', [LOADING], 2, [FAILED]],
  ['wallet-loading', [LOADING, 'Loading history…'], 3, [FAILED]],
  ['wallet-failed', [FAILED, 'Could not read the wallet history yet. Trying again…'], 3, [LOADING]],
];

export async function check({ call, evaluate, screenshot }, width) {
  const problems = [];
  for (const [page, expected, spinners, absent] of PAGES) {
    await call('mount', `host-mode-app:${page}`, width, width);
    await evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 60))));
    const state = await evaluate(() => {
      const frame = document.getElementById('host-frame');
      return {
        text: frame.textContent,
        overflow: frame.scrollWidth > frame.clientWidth + 1,
        spinners: [...frame.querySelectorAll('we-animated-icon[name="spinner"]')].map((el) => {
          const own = el.getBoundingClientRect();
          // The renderer may wrap each child, so the line is found from the row that holds both.
          let row = el.parentElement;
          while (!row.querySelector('we-text')) row = row.parentElement;
          const line = row.querySelector('we-text').getBoundingClientRect();
          return { size: own.width, beside: own.right <= line.left && own.bottom > line.top && own.top < line.bottom };
        }),
      };
    });
    for (const want of expected) if (!state.text.includes(want)) problems.push(`${page}: "${want}" missing`);
    for (const not of [...absent, 'No balance yet', 'no balance yet', '0.00 HF', 'No transactions'])
      if (state.text.includes(not)) problems.push(`${page}: "${not}" shown before the node answered`);
    if (state.spinners.length !== spinners)
      problems.push(`${page}: ${state.spinners.length} spinners, expected ${spinners}`);
    if (state.spinners.some((s) => s.size < 8 || !s.beside))
      problems.push(`${page}: a spinner has no size or is not beside its line: ${JSON.stringify(state.spinners)}`);
    if (state.overflow) problems.push(`${page}: the host page overflows its frame`);
    await screenshot(`host-mode-${page}`);
  }
  return problems;
}
