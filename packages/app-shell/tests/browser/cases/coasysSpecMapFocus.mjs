/**
 * Pressing a card on the Coasys spec map brings forward that card and the cards its lines reach, and
 * fades every other card, so the selection reads as one small graph over the rest.
 *
 * Measured as the opacity a card is drawn at: every opacity from the card up to the map multiplied, so
 * a fade set on any wrapper counts. A line is measured by its element's opacity, which is what fades its
 * arrowhead too: a stroke's own opacity left every faded line's arrowhead whole.
 */
export const name = 'a pressed spec card keeps its neighbours and fades the rest';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

const cards = () => {
  const out = {};
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__card-label')) {
        let opacity = 1;
        for (let at = el; at && at !== document.body; at = at.parentElement ?? at.getRootNode().host)
          opacity *= Number(getComputedStyle(at).opacity);
        const r = el.getBoundingClientRect();
        out[el.textContent.trim()] = { opacity, x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out;
};

export async function check({ evaluate, pressAt, screenshot }) {
  const wait = (ms) => evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);
  await wait(1500);
  const before = await evaluate(cards);
  const problems = [];
  const faded = Object.entries(before).filter(([, c]) => c.opacity < 0.99);
  if (faded.length) problems.push(`faded with nothing pressed: ${faded.map(([t]) => t).join(', ')}`);

  await pressAt(before.Query.x, before.Query.y);
  await wait(600);
  await screenshot?.('coasys-spec-map-focus');
  const after = await evaluate(cards);
  // Query builds on Records; Workflows and Bridges build on it; Query IR and Model query
  // implement it. The Agent Graph Store reaches it only through Model query.
  for (const near of ['Query', 'Records', 'Workflows', 'Bridges', 'Query IR', 'Model query'])
    // Negated, so a card that is not drawn at all fails too: `undefined < 0.99` is false.
    if (!(after[near]?.opacity >= 0.99))
      problems.push(`${near} faded or missing, though Query's line reaches it: ${after[near]?.opacity}`);
  for (const far of ['Policy', 'Host contracts', '7. Subject Classes', '6. Agent Graph Store'])
    if (!(after[far]?.opacity < 0.5))
      problems.push(`${far} not faded, though no line of Query's reaches it: ${after[far]?.opacity}`);
  const lines = await evaluate(() => {
    const out = [];
    const walk = (root) => {
      for (const el of root.querySelectorAll('path[marker-end]')) out.push(Number(getComputedStyle(el).opacity));
      for (const el of root.querySelectorAll('*')) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return out;
  });
  // Query's five: to Records, and from Workflows, Bridges, Query IR and Model query.
  const whole = lines.filter((o) => o > 0.99).length;
  if (whole !== 5) problems.push(`${whole} lines drawn whole, not Query's 5`);
  const between = lines.filter((o) => o > 0.06 && o <= 0.99);
  if (between.length) problems.push(`${between.length} lines neither whole nor faded: ${between.join(', ')}`);
  return problems;
}
