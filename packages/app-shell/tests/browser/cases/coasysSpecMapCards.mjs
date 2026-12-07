/**
 * The Coasys spec map draws the structure proposed: the neutral specs, each project's extensions of
 * them, and the contracts other code implements, but never one implementation of many, which is named
 * in its spec's panel instead.
 *
 * A WE card of the proposal says, in its panel, what carries it out with each backend: without it,
 * Space policy and AD4M's Governance read as rivals.
 */
export const name = 'the spec map draws the proposed structure, and says what carries out a WE card';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

const labels = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__card-label')) out.push(el.textContent.trim());
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out;
};

const centreOf = (title) => {
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__card-label') && el.textContent.trim() === title) {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }
      const inner = el.shadowRoot && walk(el.shadowRoot);
      if (inner) return inner;
    }
    return null;
  };
  return walk(document);
};

/** Every piece of text on the page, shadow roots included. */
const allText = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      for (const node of el.childNodes) if (node.nodeType === 3) out.push(node.textContent);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out.join(' ');
};

export async function check({ evaluate, pressAt, screenshot }) {
  const wait = (ms) => evaluate((t) => new Promise((resolve) => setTimeout(resolve, t)), ms);
  await wait(1500);
  const problems = [];
  await screenshot?.('coasys-spec-map-proposed');
  const proposed = await evaluate(labels);
  if (await evaluate(() => document.querySelector('we-tabs') !== null)) problems.push('the map still has view tabs');
  for (const want of [
    'Records',
    'Verifiable authorship',
    'Backend contract',
    'Language interface',
    '7. Subject Classes',
    'Bundles',
    'Module contract',
    'Themes',
    'Social DNA',
    'Model query',
  ])
    if (!proposed.includes(want)) problems.push(`the map lacks ${want}: ${proposed.join(', ')}`);
  // One implementation of many is named in a panel, never drawn.
  for (const instance of ['Ad4mModel', 'Renderers', 'Backend adapters'])
    if (proposed.includes(instance)) problems.push(`the map draws ${instance}, an implementation`);

  const policy = await evaluate(centreOf, 'Space policy');
  if (!policy) return [...problems, 'the map lacks Space policy'];
  await pressAt(policy.x, policy.y);
  await wait(600);
  const text = await evaluate(allText);
  if (!text.includes('With each backend')) problems.push("Space policy's panel does not say what carries it out");
  if (!text.includes('carried out by Governance'))
    problems.push("Space policy's panel does not name Governance as what carries it out with AD4M");
  return problems;
}
