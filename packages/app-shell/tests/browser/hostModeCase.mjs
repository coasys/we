/** Shared check for the host mode cases (`cases/hostMode*.mjs`): expected text, no overflow, a screenshot. */
export async function hostModePage({ evaluate, screenshot }, { label, expected = [], absent = [] }) {
  const problems = [];
  const state = await evaluate(() => ({
    text: document.getElementById('mount').textContent,
    overflow: document.getElementById('mount').scrollWidth > document.getElementById('mount').clientWidth,
  }));
  for (const want of expected) if (!state.text.includes(want)) problems.push(`"${want}" missing`);
  for (const not of absent) if (state.text.includes(not)) problems.push(`"${not}" shown`);
  if (state.overflow) problems.push('the page overflows the surface');
  await screenshot(label);
  return problems;
}
