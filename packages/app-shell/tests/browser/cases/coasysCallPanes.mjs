/**
 * The call page of a live call nobody here is in: no media, so its canvas fills the main view, with the
 * Transcript on its left and the Interpretation on its right, each a switch in the bar (pressed while on),
 * and the fresh finds drawn on the canvas rather than in a tray.
 *
 * Measured here because each is geometry or state a browser decides: the order the columns sit in, that
 * there is no switch between media and canvas (there is no media), that a switch flips its pane and nothing
 * else, that both side panes can be put away and the canvas stays, that a side pane's edge resizes it within
 * its limits, that the stacked layout of a narrow screen keeps the same order top to bottom, and that the
 * cards nobody has placed sit below the placed ones, inside the canvas, with no "Not placed yet" box.
 */
export const name = "the call page's panes: switches, order, resizing, and finds on the canvas";
export const scenario = 'coasys:call-panes-all';
export const widths = [1280, 420];

const SWITCHES = ['Transcript', 'Interpretation'];

export async function check({ evaluate, dragBy, screenshot }) {
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);
  // The page reads the width of the surface it sits in, which here is the mount.
  const narrow = await evaluate(() => document.getElementById('mount').clientWidth < 600);
  await wait(600);
  await screenshot(narrow ? 'call-panes-all-narrow' : 'call-panes-all');

  /** The three switches, by name, with whether each is pressed. */
  const switches = () =>
    evaluate(() =>
      [...document.querySelectorAll('we-button')]
        .map((b) => ({
          name: b.getAttribute('label') || b.label || '',
          pressed: b.pressed,
          aria: b.shadowRoot?.querySelector('button')?.getAttribute('aria-pressed') ?? null,
          x: b.getBoundingClientRect().left,
        }))
        .filter((b) => b.pressed !== undefined)
        .sort((a, b) => a.x - b.x),
    );
  const press = (label) =>
    evaluate(async (l) => {
      const b = [...document.querySelectorAll('we-button')].find(
        (x) => (x.getAttribute('label') || x.label || '').startsWith(l) && x.pressed !== undefined,
      );
      b?.click();
      await new Promise((r) => setTimeout(r, 200));
    }, label);

  let now = await switches();
  if (now.map((s) => s.name.split(',')[0]).join('|') !== SWITCHES.join('|'))
    problems.push(`the bar's switches are ${JSON.stringify(now.map((s) => s.name))}, not ${SWITCHES.join(', ')}`);
  if (!now.every((s) => s.pressed === true && s.aria === 'true'))
    problems.push(`not all the switches are pressed: ${JSON.stringify(now)}`);
  // A call nobody here is in has no media, so nothing to switch to.
  const labels = await evaluate(() => [...document.querySelectorAll('we-button')].map((b) => b.label ?? ''));
  if (labels.some((l) => /^Show (canvas|call)$/.test(l))) problems.push('a switch between media and canvas is offered');
  if (await evaluate(() => /The stage/.test(document.body.innerText))) problems.push('the stage is drawn');

  /** Where each pane is drawn: the transcript's heading, the canvas's cards and the interpretation's panel. */
  const where = () =>
    evaluate(() => {
      const find = (text) => {
        const walk = (root) => {
          for (const el of root.querySelectorAll('*')) {
            if (el.children.length === 0 && (el.textContent ?? '').trim().startsWith(text)) {
              const r = el.getBoundingClientRect();
              if (r.width > 0) return { x: r.left, y: r.top };
            }
            if (el.shadowRoot) {
              const found = walk(el.shadowRoot);
              if (found) return found;
            }
          }
          return null;
        };
        return walk(document);
      };
      return {
        transcript: find('Line '),
        canvas: find('Ship the beta'),
        interpretation: find('Interpretation (stand-in)'),
      };
    });
  let at = await where();
  const axis = narrow ? 'y' : 'x';
  if (!at.transcript || !at.canvas || !at.interpretation) {
    problems.push(`a pane is not drawn: ${JSON.stringify(at)}`);
  } else if (!(at.transcript[axis] < at.canvas[axis] && at.canvas[axis] < at.interpretation[axis])) {
    problems.push(`the columns are not transcript, canvas, interpretation along ${axis}: ${JSON.stringify(at)}`);
  }

  // Finds are drawn on the canvas: the two cards nobody has placed sit below the placed ones, in the canvas.
  const cards = await evaluate(() => {
    const out = {};
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.classList?.contains('we-graph__node--card')) {
          const r = el.getBoundingClientRect();
          const text = (el.textContent ?? '').trim();
          for (const t of ['Ship the beta', 'Write the guide', 'Test with a friend', 'Who owns the budget?']) {
            if (text.includes(t)) out[t] = { x: r.left, y: r.top, w: r.width, h: r.height };
          }
        }
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(document);
    return out;
  });
  const placed = cards['Ship the beta'];
  for (const t of ['Test with a friend', 'Who owns the budget?']) {
    if (!cards[t]) problems.push(`the find "${t}" is not drawn on the canvas`);
    else if (placed && cards[t].y < placed.y + placed.h - 1)
      problems.push(`the find "${t}" is not below the placed cards`);
  }
  if (cards['Test with a friend'] && cards['Who owns the budget?']) {
    const [a, b] = [cards['Test with a friend'], cards['Who owns the budget?']];
    if (Math.abs(a.x - b.x) < a.w && Math.abs(a.y - b.y) < a.h) problems.push('two finds are drawn over each other');
  }
  const text = await evaluate(() => document.body.innerText);
  if (/Not placed yet/i.test(text)) problems.push('the finds are in a "Not placed yet" tray');

  // A switch flips its pane and nothing else.
  await press('Transcript');
  now = await switches();
  const transcriptSwitch = now.find((s) => s.name === 'Transcript');
  if (transcriptSwitch?.pressed !== false || transcriptSwitch?.aria !== 'false')
    problems.push('Transcript stays pressed after a press');
  at = await where();
  if (at.transcript) problems.push('the transcript is still drawn after its switch was turned off');
  if (!at.canvas || !at.interpretation) problems.push('turning the transcript off took another column with it');
  await screenshot(narrow ? 'call-panes-no-transcript-narrow' : 'call-panes-no-transcript');
  await press('Transcript');
  at = await where();
  if (!at.transcript) problems.push('the transcript does not come back');

  // Both side panes can go: the main view is not a pane, and stays.
  await press('Transcript');
  await press('Interpretation');
  now = await switches();
  if (now.some((s) => s.pressed)) problems.push(`a side pane is left on: ${JSON.stringify(now)}`);
  at = await where();
  if (!at.canvas) problems.push('the canvas went with the side panes');
  if (at.transcript || at.interpretation) problems.push('a side pane is drawn after its switch was turned off');
  await screenshot(narrow ? 'call-panes-canvas-alone-narrow' : 'call-panes-canvas-alone');
  await press('Transcript');
  await press('Interpretation');
  now = await switches();
  if (now.filter((s) => s.pressed).length !== 2) problems.push('the side panes do not come back on');

  // A side pane's edge resizes it within its limits (the stacked layout has none).
  const handles = await evaluate(() => document.querySelectorAll('we-resize-handle').length);
  if (narrow) {
    if (handles !== 0) problems.push(`${handles} resize handles in the stacked layout`);
    return problems;
  }
  if (handles !== 2) return [...problems, `${handles} resize handles, not two`];
  const HANDLE = 'we-resize-handle[aria-label="Resize the interpretation"]';
  const width = () => evaluate((sel) => document.querySelector(sel).getAttribute('aria-valuenow'), HANDLE);
  if ((await width()) !== '360') problems.push(`a side pane opens ${await width()}px wide, not 360`);
  await dragBy(HANDLE, -100, 0);
  if ((await width()) !== '460') problems.push(`after a 100px drag left it is ${await width()}, not 460`);
  await dragBy(HANDLE, -900, 0);
  const widest = Number(await width());
  if (widest > 720 || widest < 460) problems.push(`dragged far left it is ${widest}px, past its widest`);
  await dragBy(HANDLE, 900, 0);
  if ((await width()) !== '280') problems.push(`dragged far right it is ${await width()}, not its narrowest 280`);
  const kept = await evaluate(() => localStorage.getItem('we-local:did:me:coasys.call.paneWidth') ?? 'nothing kept');
  if (kept !== '280') problems.push(`the kept width is ${kept}, not 280`);
  await screenshot('call-panes-resized');
  return problems;
}
