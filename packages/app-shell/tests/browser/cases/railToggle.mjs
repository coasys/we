/**
 * The button above Settings opens WE's sidebar on a wide window and shuts it again, saying which in
 * its tooltip, and tells the layout so the choice is remembered on the device.
 *
 * Open, the sidebar is a list of names: every tile is a list's 32px face, all on one left edge, in
 * the order they stood shut; shut again, each is back where it was. Nothing is added above the
 * spaces — no heading, no fold. A "Spaces" heading once appeared as it opened and pushed the spaces
 * down.
 *
 * `scale` picks the theme (see `rail:spaces`); `WE_BROWSER_SHOTS` photographs the rail open.
 */
export const name = 'the sidebar toggle above Settings opens the rail and shuts it again';
export const scenario = 'rail:spaces';
export const widths = [1280];
export const scales = [0, 1, 2];

const THEMES = ['slate-dark', 'slate-light', 'garden'];

export async function check({ evaluate, pressAt, pointTo, screenshot }, _width, scale = 0) {
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  const toggle = () =>
    evaluate(() => {
      const button = [...document.querySelectorAll('[data-we-rail-toggle] we-button')].find(
        (b) => b.getBoundingClientRect().width > 0,
      );
      const r = button?.getBoundingClientRect();
      return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
  const railWidth = () =>
    evaluate(() => {
      // The rail: the widest fixed column at the window's left edge.
      const fixed = [...document.querySelectorAll('*')].filter((el) => {
        const s = getComputedStyle(el);
        return s.position === 'fixed' && el.getBoundingClientRect().left === 0;
      });
      return Math.max(0, ...fixed.map((el) => Math.round(el.getBoundingClientRect().width)));
    });

  /** Every drawn tile-sized button in the rail, by its name: where it stands. */
  const tiles = () =>
    evaluate(() => {
      const deep = (root, out = []) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.tagName === 'WE-BUTTON') out.push(el);
          if (el.shadowRoot) deep(el.shadowRoot, out);
        }
        return out;
      };
      const rail = document.getElementById('we-sidebar');
      const out = {};
      for (const b of deep(rail)) {
        const r = b.getBoundingClientRect();
        const name = b.label || b.getAttribute('aria-label');
        // WE's mark at the head of the rail is a button to About, not one of its tiles.
        if (name === 'About') continue;
        if (name && r.width >= 30 && r.width <= 48 && r.height >= 30) out[name] = { x: r.x, y: r.y, w: r.width };
      }
      return out;
    });

  const shut = await railWidth();
  const shutTiles = await tiles();
  const at = await toggle();
  if (!at) return ['no sidebar toggle on a wide window'];
  await pointTo(at.x, at.y);
  await wait(500);
  // The open bubble's words: its content is drawn in its own shadow, out of the page's text.
  const tip = await evaluate(() => {
    const deep = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'WE-TOOLTIP' && el.open) out.push(el.content);
        if (el.shadowRoot) deep(el.shadowRoot, out);
      }
      return out;
    };
    return deep(document).join(' | ');
  });
  if (!tip.includes('Open sidebar · Ctrl+Shift+\\')) problems.push(`the toggle says ${JSON.stringify(tip)}`);

  await pressAt(at.x, at.y);
  await wait(450);
  const open = await railWidth();
  if (open !== 240) problems.push(`opened, the rail is ${open}px wide (shut ${shut}px), not 240px`);
  const said = await evaluate(() => document.body.getAttribute('data-rail-open'));
  if (said !== JSON.stringify([true])) problems.push(`the layout was told ${said}, not that the rail is open`);
  const labelled = await evaluate(() => document.body.innerText.includes('Harlow Street'));
  if (!labelled) problems.push('open, the rail does not name its spaces');
  const openTiles = await tiles();
  const names = Object.keys(shutTiles);
  if (names.length < 8) problems.push(`found only ${names.length} tiles shut: ${names.join(', ')}`);
  const edge = openTiles[names[0]]?.x;
  for (const n of names) {
    const b = openTiles[n];
    if (!b) problems.push(`open, the ${n} tile is gone`);
    else if (Math.abs(b.w - 32) > 1) problems.push(`open, the ${n} tile is ${b.w}px, not a list's 32px`);
    else if (Math.abs(b.x - edge) > 1) problems.push(`open, the ${n} tile stands at x ${b.x}, off the others' ${edge}`);
  }
  const byY = (set) =>
    names
      .filter((n) => set[n])
      .sort((a, b) => set[a].y - set[b].y)
      .join(', ');
  if (byY(openTiles) !== byY(shutTiles)) problems.push(`open, the tiles are in another order: ${byY(openTiles)}`);
  const heading = await evaluate(() =>
    [...document.querySelectorAll('#we-sidebar we-text')].some(
      (t) => t.getBoundingClientRect().width > 0 && ['Spaces', 'Apps'].includes(t.textContent.trim()),
    ),
  );
  if (heading) problems.push('open, the rail draws a group heading');
  await pointTo(900, 700);
  await wait(300);
  await screenshot(`rail-open-${THEMES[scale]}`);

  const again = await toggle();
  await pressAt(again.x, again.y);
  await wait(450);
  if ((await railWidth()) !== shut) problems.push('pressed again, the rail did not shut');
  const shutAgain = await tiles();
  for (const n of names) {
    const a = shutTiles[n];
    const b = shutAgain[n];
    if (!b || Math.abs(a.x - b.x) > 1 || Math.abs(a.y - b.y) > 1 || Math.abs(a.w - b.w) > 1)
      problems.push(
        `shut again, the ${n} tile is not back where it was: ${JSON.stringify(a)} then ${JSON.stringify(b)}`,
      );
  }
  if ((await evaluate(() => document.body.getAttribute('data-rail-open'))) !== JSON.stringify([false]))
    problems.push('shutting it did not tell the layout');
  return problems;
}
