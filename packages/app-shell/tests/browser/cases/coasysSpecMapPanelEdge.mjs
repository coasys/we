/**
 * The edge of the Coasys spec map's panel can be grabbed: an 8px target laid over the panel's own left
 * border, as the dock's edges are, rather than a 1px one that is easy to miss. It takes no room from
 * the map, so the panel's border sits where the target begins.
 */
export const name = 'the spec panel edge is an 8px target over the panel border';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

const find = () => {
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.localName === 'we-resize-handle') return el;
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
  const query = await evaluate(() => {
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (el.classList?.contains('we-graph__card-label') && el.textContent.trim() === 'Query') {
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }
        if (el.shadowRoot) {
          const inner = walk(el.shadowRoot);
          if (inner) return inner;
        }
      }
      return null;
    };
    return walk(document);
  });
  if (!query) return ['no Query card to press'];
  await pressAt(query.x, query.y);
  await wait(600);
  const edge = await evaluate((src) => {
    const handle = new Function(`return (${src})`)()();
    if (!handle) return null;
    const r = handle.getBoundingClientRect();
    // The row holding the edge and the panel: the nearest ancestor with a box (wrappers draw none).
    let row = handle.parentElement;
    while (row && row.getBoundingClientRect().width <= r.width) row = row.parentElement;
    const panel = row?.getBoundingClientRect();
    return { left: r.left, width: r.width, height: r.height, panelLeft: panel?.left, panelHeight: panel?.height };
  }, find.toString());
  if (!edge) return ['no panel edge after pressing a card'];
  const problems = [];
  if (!(Math.abs(edge.width - 8) < 0.5)) problems.push(`edge is ${edge.width}px wide, not 8px`);
  if (!(edge.panelHeight > 100 && Math.abs(edge.height - edge.panelHeight) < 1))
    problems.push(`edge is ${edge.height}px tall, not the panel's ${edge.panelHeight}px`);
  if (!(Math.abs(edge.left - edge.panelLeft) < 0.5))
    problems.push(`edge starts at ${edge.left}, not at the panel's border (${edge.panelLeft})`);
  return problems;
}
