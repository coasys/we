/**
 * The call page of a call this agent is in: one main view, the media (the stage) or the canvas, with the
 * Transcript on its left and the Interpretation on its right. Never the media and the canvas side by side.
 *
 * Measured at 930px (what the product's page is at a 1280px window, beside its sidebar), at 1400px and at
 * 700px: the main view fills the page between the side panes with at least 340px, a side pane gets at least
 * 280px, the headings stay on one line, and the page stacks (the main view first, the side panes under it)
 * only where the three do not fit in a row. A row of slivers, with "CANVAS" one letter per line, is the
 * failure. The bar's switch swaps the main view, in place; with the canvas up the page places no stage
 * (the call's floating stage, with its own mute and leave, is up in its corner instead) and the bar has no mute
 * or leave of its own.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes a picture.
 */
export const name =
  'the call page in a call: the main view is the media or the canvas, filling the page beside the side panes';
export const scenario = 'coasys:call-panes-stage';
export const widths = [930, 1400, 700];

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((resolve) => setTimeout(resolve, 700)));
  const width = await evaluate(() => document.getElementById('mount').clientWidth);

  /** The boxes of the columns, by the leaf text each holds, and the headings' wrap. */
  const measure = () =>
    evaluate(() => {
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
      const leaves = {
        stage: leaf('The stage'),
        transcript: leaf('Line '),
        canvas: leaf('Ship the beta'),
        interpretation: leaf('Interpretation (stand-in)'),
      };
      const out = {};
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

  /** Checks one main view's layout: `main` is the leaf key of the view that shows, `other` the one that must not. */
  const layout = (found, main, other, label) => {
    for (const key of [main, 'transcript', 'interpretation']) {
      if (!found[key]) problems.push(`${label}: the ${key} is not drawn (${width}px)`);
    }
    if (found[other]) problems.push(`${label}: the ${other} is drawn beside the ${main} (${width}px)`);
    if (!found[main] || !found.transcript || !found.interpretation) return;
    const row = found[main].y === found.transcript.y && found[main].y === found.interpretation.y;
    if (row) {
      if (found[main].w < 340)
        problems.push(`${label}: ${width}px: the ${main} is ${Math.round(found[main].w)}px wide, under 340`);
      for (const side of ['transcript', 'interpretation']) {
        if (found[side].w < 280)
          problems.push(`${label}: ${width}px: the ${side} is ${Math.round(found[side].w)}px wide, under 280`);
      }
      // The main view is between the panes, and fills what they leave: no gap of unused page.
      if (!(found.transcript.x < found[main].x && found[main].x < found.interpretation.x))
        problems.push(`${label}: ${width}px: the columns are not transcript, ${main}, interpretation`);
      const gap = found.interpretation.x - (found[main].x + found[main].w);
      if (Math.abs(gap) > 2)
        problems.push(`${label}: ${width}px: ${Math.round(gap)}px between the ${main} and the interpretation`);
    } else {
      // Stacked: the main view first, then the side panes, each as wide as the page.
      const order = [main, 'transcript', 'interpretation'];
      for (let i = 1; i < order.length; i++) {
        if (!(found[order[i - 1]].y < found[order[i]].y))
          problems.push(`${label}: ${width}px: the ${order[i]} is not under the ${order[i - 1]} in the stack`);
      }
      for (const key of order) {
        if (found[key].w < width - 40)
          problems.push(`${label}: ${width}px: the stacked ${key} is ${Math.round(found[key].w)}px wide`);
      }
    }
    // The shape follows the width: 340 + 280 + 280 is 900.
    if (width >= 930 && !row)
      problems.push(`${label}: ${width}px: the three columns fit at their floors, so the page is a row`);
    if (width < 900 && row)
      problems.push(`${label}: ${width}px: the three columns do not fit at their floors, so the page stacks`);
    for (const [text, h] of Object.entries(found.headings)) {
      if (h.h > h.line * 1.6)
        problems.push(`${label}: ${width}px: the "${text}" heading wraps (${Math.round(h.h)}px high)`);
    }
  };

  // In the call the media shows first, never the canvas with it.
  await screenshot(`call-panes-stage-media-${width}`);
  layout(await measure(), 'stage', 'canvas', 'media');

  // One press of the bar's switch, and the canvas is the main view in the media's place.
  const pressed = await evaluate(async () => {
    const button = [...document.querySelectorAll('we-button')].find(
      (b) => (b.getAttribute('label') || b.label) === 'Show canvas',
    );
    if (!button) return false;
    button.click();
    await new Promise((r) => setTimeout(r, 700));
    return true;
  });
  if (!pressed) return [...problems, `no "Show canvas" switch in the bar (${width}px)`];
  await screenshot(`call-panes-stage-canvas-${width}`);
  layout(await measure(), 'canvas', 'stage', 'canvas');

  // With the canvas up the switch says how to go back, and the bar has no mute or leave: the floating stage has them.
  const labels = await evaluate(() =>
    [...document.querySelectorAll('we-button')].map((b) => b.getAttribute('label') || b.label || ''),
  );
  if (!labels.includes('Show call')) problems.push(`canvas: no "Show call" in the bar (${JSON.stringify(labels)})`);
  for (const l of labels) {
    if (/^(Mute|Unmute|Leave)/.test(l)) problems.push(`canvas: the bar carries "${l}", which the floating stage has`);
  }
  return problems;
}
