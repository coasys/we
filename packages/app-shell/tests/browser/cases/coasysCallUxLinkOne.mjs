/**
 * A card selected on a call's canvas offers "Link to space canvas". Pressing it hands the store that one
 * record (never the call, the canvas or the other cards), and the toast says so.
 *
 * The store member that links is a stand-in in this tier (see `linkOne` in scenarios.ts): the write is the
 * unit tests' (tests/recordCanvas.test.ts) and the end-to-end suite's.
 *
 * `WE_BROWSER_SHOTS=<dir>` also writes pictures.
 */
export const name = 'a selected card on a call canvas can be linked to the space canvas';
export const scenario = 'coasys:call-ux-link-one';
export const widths = [1280];

const ACTION = '[title="Link to space canvas"], [aria-label="Link to space canvas"]';

/** Where the card with this title is drawn, found through shadow roots too. */
const centreOf = (title) => {
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__node--card') && (el.textContent ?? '').includes(title)) {
        const box = el.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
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

export async function check({ evaluate, pressAt, count, click, screenshot }) {
  const problems = [];
  const wait = (ms) => evaluate((t) => new Promise((r) => setTimeout(r, t)), ms);
  await wait(800);
  await screenshot('call-ux-link-one-before-select');
  if (await count(ACTION)) problems.push('Link to space canvas is offered with no card selected');

  const point = await evaluate(`(${centreOf})('Write the guide')`);
  if (!point) return [...problems, 'the card "Write the guide" is not drawn'];
  await pressAt(point.x, point.y);
  await wait(500);
  await screenshot('call-ux-link-one-selected');
  const offered = await count(ACTION);
  if (offered !== 1) problems.push(`Link to space canvas is offered ${offered} times on a selected card`);

  await click(ACTION);
  await wait(500);
  await screenshot('call-ux-link-one');
  const pressed = await evaluate(() => globalThis.__linked ?? null);
  const ids = (pressed ?? []).map((r) => `${r.id}:${r.entity}`).join(',');
  if (ids !== 'goal-docs:GoalBlock') problems.push(`the action sent ${JSON.stringify(pressed)}`);
  const text = await evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  if (!text.includes('Linked 1 card to the space canvas')) problems.push(`no toast: "${text}"`);
  return problems;
}
