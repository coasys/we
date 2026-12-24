/**
 * People I know, under Coasys Glow: empty, a list with the context of each meeting, and the result of
 * a check (valid, no longer valid). `WE_BROWSER_SHOTS` photographs each state.
 */
export const name = 'People I know: empty, a list, and a check result';
export const scenario = 'social:people';
export const widths = [1280];

const STATES = [
  ['empty', ['People I know', 'Add a person']],
  ['list', ['Ana Test', 'Friend', 'Met 2 April 2026', 'Ben Test', 'Neighbour']],
  ['checked', ['This credential checks out.', 'It no longer counts.']],
];

export const text = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) walk(el.shadowRoot);
    }
    out.push(root.textContent ?? '');
  };
  walk(document.body);
  return out.join(' ');
};

export async function check({ evaluate, screenshot }, width) {
  const problems = [];
  for (const [state, expected] of STATES) {
    await evaluate((s) => window.__social(s), state);
    await evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const seen = await evaluate(text);
    for (const words of expected) if (!seen.includes(words)) problems.push(`${state}: missing "${words}"`);
    if (await evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${state}: overflows`);
    await screenshot(`02-people-${state}`);
  }
  return problems;
}
