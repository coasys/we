/**
 * Hosting wizard, account step: opening "Read beta terms" while the terms are still in flight
 * must not move the page or open the box scrolled — the tester saw the box appear mid-document.
 */
export const name = 'hosting terms box opens at the top without moving the page';
export const scenario = 'hosting:terms-scroll';
export const widths = [390];

const boxState = `(() => {
  const sa = document.querySelector('we-scroll-area');
  const base = sa?.shadowRoot?.querySelector("[part='base']");
  let scroller = sa?.parentElement;
  while (scroller && scroller !== document.body) {
    const s = getComputedStyle(scroller);
    if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && scroller.scrollHeight > scroller.clientHeight + 4) break;
    scroller = scroller.parentElement;
  }
  const r = sa?.getBoundingClientRect();
  return {
    pageScrollTop: scroller?.scrollTop,
    pageScrollHeight: scroller?.scrollHeight,
    boxTop: r?.top,
    innerTop: base?.scrollTop,
    boxHeight: r?.height,
  };
})()`;

export async function check({ evaluate, setViewport }) {
  const problems = [];
  await setViewport(390, 500);
  // Open the disclosure while terms are in flight (the box is still empty).
  await evaluate(() => {
    const btn = [...document.querySelectorAll('we-button')].find((b) =>
      b.textContent.trim().startsWith('Read beta terms'),
    );
    (btn.shadowRoot?.querySelector('button') ?? btn).click();
  });
  // Scroll so content BELOW the box sits at the viewport top — the position where a
  // late-arriving box used to shove the page.
  await evaluate(() => {
    const filler = [...document.querySelectorAll('we-text')].find((t) => t.textContent.includes('Filler row 10'));
    let el = filler;
    const isScroller = (e) => {
      const s = getComputedStyle(e);
      return (s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 4;
    };
    while (el && el !== document.getElementById('mount') && !isScroller(el)) el = el.parentElement;
    if (el && el !== document.getElementById('mount')) {
      const r = filler.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      el.scrollTop = Math.min(
        el.scrollTop + r.top - er.top - 10,
        // Stay off the bottom boundary: removing the terms-loading hint legitimately reduces
        // scrollHeight and clamps a bottom-pinned scroller, which is not a layout jump.
        Math.max(0, el.scrollHeight - el.clientHeight - 100),
      );
    }
  });
  const before = await evaluate(boxState);
  await evaluate(() => new Promise((r) => setTimeout(r, 800)));
  const after = await evaluate(boxState);
  // The box is a fixed height from the moment it opens, so the landing terms cannot grow it:
  // the page's scroll range may only shrink by the "terms could not be loaded" line.
  const growth = (after.pageScrollHeight ?? 0) - (before.pageScrollHeight ?? 0);
  if (growth > 40) problems.push(`page grew ${growth}px when terms landed: ${JSON.stringify({ before, after })}`);
  if (before.pageScrollTop === undefined || after.pageScrollTop === undefined)
    problems.push('Settings scrolling surface not found');
  else if (Math.abs(after.pageScrollTop - before.pageScrollTop) > 2)
    problems.push(`Settings scroll moved: ${JSON.stringify({ before, after })}`);
  if (Math.abs((after.boxTop ?? 0) - (before.boxTop ?? 0)) > 2)
    problems.push(`terms box moved: ${JSON.stringify({ before, after })}`);
  if (after.innerTop !== 0) problems.push(`terms box opened scrolled to ${after.innerTop}`);
  if (Math.abs((after.boxHeight ?? 0) - 240) > 2)
    problems.push(`terms box height ${after.boxHeight}, want a fixed 240`);
  return problems;
}
