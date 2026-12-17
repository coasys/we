/**
 * A rail holding more than its window has room for: its first row can be scrolled to, and its last.
 */
export const name = 'a rail taller than its window';
export const scenario = 'rail:full';
export const widths = [900];

export async function check({ evaluate }) {
  const seen = await evaluate(() => {
    const rows = [...document.querySelectorAll('#rail-host [data-we-id]')];
    let scroller = rows[0]?.parentElement;
    while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement;
    if (!scroller) return null;
    const box = scroller.getBoundingClientRect();
    scroller.scrollTop = 0;
    const first = rows[0].getBoundingClientRect().top - box.top;
    scroller.scrollTop = scroller.scrollHeight;
    const last = box.bottom - rows.at(-1).getBoundingClientRect().bottom;
    return { first, last, overflows: scroller.scrollHeight > scroller.clientHeight };
  });
  if (!seen) return ['the rail has no scrolling part'];
  const problems = [];
  if (!seen.overflows) problems.push('the rail fits, so this proves nothing');
  if (seen.first < 0) problems.push(`the first row stops ${-seen.first}px above where scrolling can reach`);
  if (seen.last < 0) problems.push(`the last row stops ${-seen.last}px below where scrolling can reach`);
  return problems;
}
