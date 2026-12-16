/**
 * The call page's transcript drawer: a header with the export in it, an edge that resizes it, and a
 * Feed that scrolls inside it.
 *
 * It was a fixed 400px column with no header, the export out in the call bar and nothing to say what
 * the column was. Measured here because each is geometry a browser does: the width a drag or an arrow
 * key leaves, that it stops at its limits, that the long transcript scrolls inside the drawer instead
 * of growing the page, and that it opens at the newest line.
 */
export const name = "the call page's transcript drawer";
export const scenario = 'coasys:call-drawer';
export const widths = [1280];

const HANDLE = 'we-resize-handle';

export async function check({ evaluate, dragBy, key, screenshot, scrollers }) {
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);
  await wait(400);
  await screenshot('call-drawer');

  const state = () =>
    evaluate((sel) => {
      const handle = document.querySelector(sel);
      if (!handle) return null;
      // The drawer is the last thing in the row, against the page's right edge, and the handle sits at
      // its left edge, so the drawer is as wide as what is right of the handle.
      const edge = handle.getBoundingClientRect();
      const right = document.getElementById('mount').getBoundingClientRect().right;
      return {
        valuenow: handle.getAttribute('aria-valuenow'),
        valuemin: handle.getAttribute('aria-valuemin'),
        valuemax: handle.getAttribute('aria-valuemax'),
        label: handle.getAttribute('aria-label'),
        edgeLeft: edge.left,
        column: { w: right - edge.left },
      };
    }, HANDLE);

  let now = await state();
  if (!now) return ['no resize handle in the drawer'];
  if (Math.round(now.column.w) !== 400) problems.push(`the drawer opens ${now.column.w}px wide, not 400`);
  if (now.valuenow !== '400') problems.push(`aria-valuenow is ${now.valuenow}, not 400`);
  if (now.valuemin !== '320' || now.valuemax !== '800') {
    problems.push(`aria-valuemin/max are ${now.valuemin}/${now.valuemax}, not 320/800`);
  }
  if (!/Resize the transcript/.test(now.label ?? '')) problems.push(`the handle is labelled "${now.label}"`);

  // The header: the title, and the Export beside it, in the drawer rather than out in the bar.
  const header = await evaluate(() => {
    const exportButtons = [...document.querySelectorAll('we-button')].filter(
      (b) => b.getAttribute('label') === 'Export the transcript' || b.label === 'Export the transcript',
    );
    const title = [...document.querySelectorAll('*')].find(
      (el) => el.children.length === 0 && (el.textContent ?? '').trim() === 'Transcript',
    );
    const handle = document.querySelector('we-resize-handle').getBoundingClientRect();
    const rect = (el) => {
      const r = el?.getBoundingClientRect();
      return r ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    };
    return { exports: exportButtons.length, button: rect(exportButtons[0]), title: rect(title), handleX: handle.x };
  });
  if (header.exports !== 1) problems.push(`${header.exports} Export buttons, not one`);
  if (!header.title) problems.push('no "Transcript" title in the drawer');
  if (header.button && header.button.x < header.handleX) problems.push('the Export button is not inside the drawer');
  if (header.button && header.title && Math.abs(header.button.y - header.title.y) > 24) {
    problems.push(`the Export button (${header.button.y}) is not on the title's row (${header.title.y})`);
  }

  // Dragging the edge left widens it; the handle reports how far it moved.
  await dragBy(HANDLE, -100, 0);
  now = await state();
  if (Math.abs(now.column.w - 500) > 2)
    problems.push(`after a 100px drag left the drawer is ${now.column.w}px, not 500`);
  if (now.valuenow !== '500') problems.push(`aria-valuenow is ${now.valuenow} after the drag, not 500`);

  // And stops at its widest and narrowest.
  await dragBy(HANDLE, -900, 0);
  now = await state();
  if (Math.round(now.column.w) !== 800) problems.push(`dragged far left the drawer is ${now.column.w}px, not 800`);
  await dragBy(HANDLE, 900, 0);
  now = await state();
  if (Math.round(now.column.w) !== 320) problems.push(`dragged far right the drawer is ${now.column.w}px, not 320`);

  // The arrow keys, a step of 16 each.
  await evaluate((sel) => document.querySelector(sel).focus(), HANDLE);
  await key('ArrowLeft');
  now = await state();
  if (Math.round(now.column.w) !== 336) problems.push(`one ArrowLeft left the drawer ${now.column.w}px, not 336`);
  await key('ArrowRight');
  await key('ArrowRight');
  now = await state();
  if (Math.round(now.column.w) !== 320) problems.push(`the drawer went to ${now.column.w}px, past its narrowest`);

  // Its width is kept for the person: written under the key the template names.
  await dragBy(HANDLE, -60, 0);
  const kept = await evaluate(() => localStorage.getItem('we-local:did:me:coasys.call.drawer') ?? 'nothing kept');
  if (kept !== '380') problems.push(`the kept width is ${kept}, not 380`);
  await screenshot('call-drawer-resized');

  // A long transcript scrolls in the drawer, which is no taller than the page, and sits at the newest.
  const scroll = await evaluate(() => {
    const doc = document.getElementById('mount').getBoundingClientRect();
    const handle = document.querySelector('we-resize-handle').getBoundingClientRect();
    const scrollers = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        const part = el.shadowRoot?.querySelector("[part='base']");
        const target = part ?? el;
        const r = target.getBoundingClientRect();
        if (el.localName === 'we-scroll-area' && r.x >= handle.x - 1 && target.scrollHeight > target.clientHeight + 1) {
          scrollers.push({ h: r.height, scrollH: target.scrollHeight, top: target.scrollTop });
        }
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return { page: doc.height, handleH: handle.height, scrollers };
  });
  if (scroll.scrollers.length === 0) problems.push('nothing in the drawer scrolls although the transcript is long');
  else if (scroll.scrollers.some((s) => s.h > scroll.handleH + 1)) {
    problems.push(
      `the transcript's scroller (${scroll.scrollers[0].h}px) is taller than the drawer (${scroll.handleH}px)`,
    );
  }
  void scrollers;

  // It opens on the newest line, which is in view at the foot of the Feed.
  const newest = await evaluate(() => {
    const handle = document.querySelector('we-resize-handle').getBoundingClientRect();
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.children.length === 0 && (el.textContent ?? '').trim().startsWith('Line 40:')) {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, x: r.x };
        }
        if (el.shadowRoot) {
          const found = walk(el.shadowRoot);
          if (found) return found;
        }
      }
      return null;
    };
    return { line: walk(document), bottom: handle.bottom };
  });
  if (!newest.line) problems.push('the newest line is not drawn');
  else if (newest.line.bottom > newest.bottom + 1 || newest.line.top < 0) {
    problems.push('the newest line is out of view when the drawer opens');
  }
  return problems;
}
