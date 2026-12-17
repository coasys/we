/**
 * The first run of a browser that is not linked, in Coasys's own words: it says to make the identity
 * in the Coasys app on a phone or a computer and link this browser from there; "Link this browser" is
 * the one open door; "Create new identity" and "Restore with recovery phrase" are drawn closed and
 * say where to do it.
 */
export const name = 'the first run of an unlinked browser says to link it from the Coasys app';
export const scenario = 'firstRun:coasys-browser';
// The screen is drawn over the whole window, so the window is what moves, not the mount.
export const widths = [390, 1200];

const MAKE = 'Make your identity in the Coasys app on your phone or computer, then link this browser from there.';

export async function check({ evaluate, screenshot, setViewport }, width) {
  const problems = [];
  await setViewport(width, width < 600 ? 800 : 720);
  await screenshot('coasys-browser-first-run');
  const seen = await evaluate(() => {
    const deep = (root, sel) => {
      const found = [...root.querySelectorAll(sel)];
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
      return found;
    };
    const text = (el) => (el.textContent ?? '').trim().replace(/\s+/g, ' ');
    return {
      page: text(document.body),
      rows: deep(document, 'we-list-item, we-button').map((el) => ({ text: text(el), disabled: !!el.disabled })),
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  if (!seen.page.includes(MAKE))
    problems.push(`the page does not say where to make the identity: ${seen.page.slice(0, 240)}`);
  if (!seen.page.includes('Link this browser')) problems.push('there is no "Link this browser" door');
  if (seen.page.includes('Link to another device')) problems.push('a browser still says "Link to another device"');
  if (seen.page.includes('Skip for now')) problems.push('a browser that can add hosts has no "Skip for now" row');
  if (seen.overflow > 0) problems.push(`the page scrolls sideways by ${seen.overflow}px`);
  return problems;
}
