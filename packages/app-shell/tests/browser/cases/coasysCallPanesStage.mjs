/**
 * The call page with its stage: in the call the page holds four columns — the stage (the video tile), the
 * transcript, the canvas and the interpretation — and the page's own width, not the window's, decides
 * whether they fit in a row.
 *
 * Measured at 930px (what the product's page is at a 1280px window, beside its sidebar) and at 1400px: where
 * the row is drawn, the canvas is at least 400px and a side pane at least 320px, and the headings stay on
 * one line; where it does not fit the panes stack, one under the next. A row of slivers, with "CANVAS" one
 * letter per line, is the failure.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name = 'the call page with its stage: the row never squeezes a column, and the headings stay on one line';
export const scenario = 'coasys:call-panes-stage';
export const widths = [930, 1400];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  const width = await evaluate(() => document.getElementById('mount').clientWidth);
  await screenshot(`call-panes-stage-${width}`);

  const found = await evaluate(() => {
    // The first element, in the light tree or a shadow root, that has `text` and no element child.
    const leaf = (text) => {
      const walk = (root) => {
        for (const el of root.querySelectorAll('*')) {
          if (el.children.length === 0 && (el.textContent ?? '').trim().startsWith(text)) {
            if (el.getBoundingClientRect().width > 0) return el;
          }
          if (el.shadowRoot) {
            const hit = walk(el.shadowRoot);
            if (hit) return hit;
          }
        }
        return null;
      };
      return walk(document);
    };
    const up = (el) => el.parentElement ?? el.getRootNode()?.host ?? null;
    const inside = (outer, el) => {
      for (let n = el; n; n = up(n)) if (n === outer) return true;
      return false;
    };
    // The column of the page a leaf is in: the highest box around it that holds none of the others' leaves,
    // whether the page is a row or a stack. A `display: contents` wrapper has no box of its own: skipped.
    const column = (el, others) => {
      let found = null;
      for (let n = el; n; n = up(n)) {
        if (others.some((o) => inside(n, o))) break;
        if (getComputedStyle(n).display !== 'contents') found = n;
      }
      return found;
    };
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const out = {};
    const leaves = {
      stage: leaf('The stage'),
      transcript: leaf('Line '),
      canvas: leaf('Ship the beta'),
      interpretation: leaf('Interpretation (stand-in)'),
    };
    for (const [key, el] of Object.entries(leaves)) {
      const others = Object.entries(leaves)
        .filter(([k, o]) => k !== key && o)
        .map(([, o]) => o);
      const col = el && column(el, others);
      out[key] = col ? box(col) : null;
    }
    // A heading's own box against its line: more than about a line and a half high is a heading that wrapped.
    const headings = {};
    const allText = (root, acc) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.localName === 'we-text') acc.push(el);
        if (el.shadowRoot) allText(el.shadowRoot, acc);
      }
      return acc;
    };
    const texts = allText(document, []);
    for (const text of ['Transcript', 'Canvas']) {
      const el = texts.find((e) => (e.textContent ?? '').trim() === text && e.getBoundingClientRect().width > 0);
      if (el) {
        const r = el.getBoundingClientRect();
        headings[text] = { w: r.width, h: r.height, line: parseFloat(getComputedStyle(el).lineHeight) || 16 };
      }
    }
    return { ...out, headings };
  });

  for (const key of ['stage', 'transcript', 'canvas', 'interpretation']) {
    if (!found[key]) problems.push(`the ${key} is not drawn (${width}px)`);
  }
  if (problems.length) return problems;

  const row = found.stage.y === found.canvas.y && found.transcript.y === found.canvas.y;
  if (row) {
    if (found.canvas.w < 400)
      problems.push(`${width}px: the canvas is ${Math.round(found.canvas.w)}px wide, under 400`);
    for (const side of ['transcript', 'interpretation']) {
      if (found[side].w < 320)
        problems.push(`${width}px: the ${side} is ${Math.round(found[side].w)}px wide, under 320`);
    }
    if (found.stage.w < 300) problems.push(`${width}px: the stage is ${Math.round(found.stage.w)}px wide, under 300`);
  } else {
    // Stacked: one under the next, each as wide as the page.
    const order = ['stage', 'transcript', 'canvas', 'interpretation'];
    for (let i = 1; i < order.length; i++) {
      if (!(found[order[i - 1]].y < found[order[i]].y))
        problems.push(`${width}px: the ${order[i]} is not under the ${order[i - 1]} in the stack`);
    }
    for (const key of order) {
      if (found[key].w < width - 40)
        problems.push(`${width}px: the stacked ${key} is ${Math.round(found[key].w)}px wide`);
    }
  }
  // The shape follows the width: the product's page is too narrow for four columns at their floors.
  if (width === 930 && row)
    problems.push('930px: four columns in a row at their floors do not fit, so the page stacks');
  if (width === 1400 && !row) problems.push('1400px: four columns fit at their floors, so the page is a row');

  for (const [text, h] of Object.entries(found.headings)) {
    if (h.h > h.line * 1.6) problems.push(`${width}px: the "${text}" heading wraps (${Math.round(h.h)}px high)`);
  }
  return problems;
}
