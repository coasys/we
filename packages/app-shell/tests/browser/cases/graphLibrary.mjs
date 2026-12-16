/**
 * The graph library draws: every part lays its nodes out and draws its lines, under the light and the
 * dark theme, and hovering a node lights its neighbourhood. `WE_BROWSER_SHOTS=<dir>` photographs each
 * card — and, under the light theme, each again with one node hovered — for the side-by-side against
 * its hand-built target.
 */
export const name = 'Graph library: parts drawn in light and dark, with a neighbourhood lit on hover';
export const scenario = 'graph:library';
export const widths = [1400];
export const scales = [0, 1];

/** The node each part's hover shot rests on, as its target does. */
const HOVER = {
  knowledgeMap: 'p-plant',
  conversationTree: 'a1',
  peopleNetwork: 'maya',
  mindMap: 'water',
  rolesChart: 'facil',
  taskDependencies: 'rota',
  timeBands: 'rotadraft',
  topicMap: 'grant',
  crossSpace: 'r-cafe',
};

export async function check({ evaluate, screenshot, pointTo }, _width, scale) {
  await evaluate(() => new Promise((r) => setTimeout(r, 1200)));
  const ids = await evaluate(() => [...document.querySelectorAll('[id^="graph-"]')].map((el) => el.id));
  for (const id of ids) await screenshot(`${id}-${scale === 1 ? 'dark' : 'light'}`, `#${id}`);
  const counts = await evaluate(() =>
    [...document.querySelectorAll('[id^="graph-"]')].map((el) => ({
      id: el.id,
      nodes: el.querySelectorAll('.we-graph__node').length,
      edges: el.querySelectorAll('.we-graph__edges path').length,
    })),
  );
  const problems = [];
  if (counts.length !== 9) problems.push(`expected 9 parts, found ${counts.length}`);
  for (const c of counts) if (!c.nodes || !c.edges) problems.push(`${c.id} drew ${c.nodes} nodes and ${c.edges} lines`);
  if (scale === 0) {
    for (const id of ids) {
      const node = HOVER[id.slice('graph-'.length)];
      if (!node) continue;
      // A node is a zero-size anchor; what it draws is the chip or dot inside it.
      // Scrolled into view first and measured after: a graph that comes on screen can fit itself
      // again, and a point measured before that is where the node used to be.
      await evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), `#${id}`);
      await evaluate(() => new Promise((r) => setTimeout(r, 400)));
      const at = await evaluate((sel) => {
        const drawn = document.querySelector(sel)?.querySelector('.we-graph__chip, .we-graph__dot');
        const box = drawn?.getBoundingClientRect();
        return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
      }, `#${id} .we-graph__node[data-id="${node}"]`);
      if (!at) {
        problems.push(`${id}: no node ${node} to hover`);
        continue;
      }
      await pointTo(at.x, at.y);
      await evaluate(() => new Promise((r) => setTimeout(r, 250)));
      const lit = await evaluate((sel) => document.querySelectorAll(`${sel} .we-graph__node--near`).length, `#${id}`);
      if (!lit) problems.push(`${id}: hovering ${node} lit no neighbours`);
      await screenshot(`${id}-hover-light`, `#${id}`);
    }
  }
  return problems;
}
