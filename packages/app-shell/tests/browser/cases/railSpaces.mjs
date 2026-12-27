/**
 * WE's shut rail picks out the space on screen by the pip at its edge and by the others stepping
 * back: no ring round the current tile, the rest dimmed and drained of some colour, up to full under
 * the pointer or the keyboard, with the space's settings as a badge on the hovered tile's corner.
 * The tools rest faint and come up under the pointer.
 *
 * `scale` picks the theme (see `rail:spaces`); `WE_BROWSER_SHOTS` photographs rest, a hovered space
 * and a hovered tool.
 */
export const name = 'the shut rail dims the spaces not on screen and lifts the one under the pointer';
export const scenario = 'rail:spaces';
export const widths = [1280];
export const scales = [0, 1, 2];

const SPACES = ['Larch House', 'Garden Club', 'Harlow Street', 'Book Swap'];

const THEMES = ['slate-dark', 'slate-light', 'garden'];

export async function check({ evaluate, pointTo, screenshot, key }, _width, scale = 0) {
  const theme = THEMES[scale];
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  /** Each space tile's avatar button: its opacity, filter, ring, and its row's settings badge. */
  const read = () =>
    evaluate((names) => {
      const deep = (root, sel, out = []) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.matches(sel)) out.push(el);
          if (el.shadowRoot) deep(el.shadowRoot, sel, out);
        }
        return out;
      };
      const label = (b) => b.label || b.getAttribute('aria-label');
      return deep(document, 'we-button')
        .filter((b) => names.includes(label(b)) && b.getBoundingClientRect().width > 0)
        .map((b) => {
          // The DS draws a button's look on its base part.
          const cs = getComputedStyle(b.shadowRoot?.querySelector('[part~=base]') ?? b);
          // The tile's row: the nearest ancestor that also holds a settings badge.
          let row = b.parentElement;
          const settings = (r) => [...r.querySelectorAll('we-button')].find((x) => x.label === 'Space settings');
          while (row && !settings(row)) row = row.parentElement;
          const badge = row && settings(row);
          let vis = 'none';
          if (badge) {
            const r = badge.getBoundingClientRect();
            const s = getComputedStyle(badge);
            let o = 1;
            for (let el = badge; el && el !== row; el = el.parentElement) o *= Number(getComputedStyle(el).opacity);
            vis = s.visibility === 'visible' && o > 0.5 && r.width > 0 ? 'visible' : 'hidden';
          }
          const box = b.getBoundingClientRect();
          return {
            name: label(b),
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            opacity: Number(cs.opacity),
            filter: cs.filter,
            shadow: cs.boxShadow,
            badge: vis,
          };
        });
    }, SPACES);

  await pointTo(900, 700);
  await wait(400);
  const rest = await read();
  if (rest.length !== 4) return [`found ${rest.length} space tiles, not 4: ${JSON.stringify(rest)}`];
  for (const t of rest) {
    const current = t.name === 'Garden Club';
    if (current && t.opacity !== 1) problems.push(`the space on screen is dimmed (${t.opacity})`);
    if (!current && !(t.opacity < 0.8)) problems.push(`${t.name} is not dimmed at rest (${t.opacity})`);
    if (current && t.shadow && t.shadow !== 'none') problems.push(`the space on screen still has a ring: ${t.shadow}`);
    if (t.badge === 'visible') problems.push(`${t.name}: its settings badge shows at rest`);
  }
  await screenshot(`rail-rest-${theme}`);

  const at = (n) => rest.find((t) => t.name === n);
  await pointTo(at('Harlow Street').x, at('Harlow Street').y);
  await wait(450);
  const hovered = (await read()).find((t) => t.name === 'Harlow Street');
  if (hovered?.opacity !== 1) problems.push(`a hovered space stays dimmed (${hovered?.opacity})`);
  if (hovered?.badge !== 'visible') problems.push(`a hovered space shows no settings badge (${hovered?.badge})`);
  await screenshot(`rail-hover-space-${theme}`);

  const assistant = await evaluate(() => {
    const deep = (root, out = []) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.tagName === 'WE-BUTTON' && el.label === 'Assistant' && el.getBoundingClientRect().width > 0)
          out.push(el);
        if (el.shadowRoot) deep(el.shadowRoot, out);
      }
      return out;
    };
    const r = deep(document)[0]?.getBoundingClientRect();
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (assistant) await pointTo(assistant.x, assistant.y);
  else problems.push('no Assistant tile');
  await wait(450);
  await screenshot(`rail-hover-tool-${theme}`);

  // The keyboard lifts a tile as the pointer does.
  await pointTo(900, 700);
  await evaluate(() => document.activeElement?.blur());
  let focused = null;
  for (let i = 0; i < 30 && focused !== 'Book Swap'; i++) {
    await key('Tab');
    focused = await evaluate(() => {
      let el = document.activeElement;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
      const host = el?.closest?.('we-button') ?? el?.getRootNode?.()?.host;
      return host?.label ?? null;
    });
  }
  if (focused === 'Book Swap') {
    await wait(450);
    const t = (await read()).find((x) => x.name === 'Book Swap');
    if (t?.opacity !== 1) problems.push(`a focused space stays dimmed (${t?.opacity})`);
  } else problems.push(`could not tab to a space tile (last focus ${focused})`);
  return problems;
}
