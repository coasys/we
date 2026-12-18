/**
 * Pressing a card near the right of the Coasys spec map opens the panel beside the map, which narrows
 * it. The card stays in view: the map was told about the card while it was still wide, and a card
 * comfortably inside the old width can be under the new edge, so the graph brings it back when it
 * narrows.
 *
 * Measured as the pressed card's label against the graph's own box after the panel has opened.
 */
export const name = 'a pressed spec card near the edge stays in view when its panel opens';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

const cards = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__card-label')) {
        const r = el.getBoundingClientRect();
        out.push({ title: el.textContent.trim(), x: r.x + r.width / 2, y: r.y + r.height / 2 });
      }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out;
};

const graphBox = () => {
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.localName === 'we-graph-view' || el.classList?.contains('we-graph')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0) return { left: r.left, right: r.right };
      }
      if (el.shadowRoot) {
        const inner = walk(el.shadowRoot);
        if (inner) return inner;
      }
    }
    return null;
  };
  return walk(document);
};

export async function check({ evaluate, pressAt }) {
  const wait = (ms) => evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);
  await wait(1500);
  const before = await evaluate(cards);
  if (!before.length) return ['no cards drawn'];
  // The right-most card: the one the panel is most likely to cover.
  const card = before.reduce((a, b) => (b.x > a.x ? b : a));
  const wide = await evaluate(graphBox);
  await pressAt(card.x, card.y);
  await wait(900);
  const after = (await evaluate(cards)).find((c) => c.title === card.title);
  const graph = await evaluate(graphBox);
  if (!graph || !wide) return ['no graph box'];
  // Without this the case passes when the press opens nothing: the card is still inside a graph that
  // never narrowed.
  if (!(graph.right < wide.right - 100))
    return [`the graph did not narrow when ${card.title} was pressed (${wide.right} → ${graph.right})`];
  if (!after) return [`${card.title} is not drawn after it was pressed`];
  if (!(after.x > graph.left && after.x < graph.right))
    return [`${card.title} is at x=${Math.round(after.x)}, outside the graph (${graph.left}–${graph.right})`];
  return [];
}
