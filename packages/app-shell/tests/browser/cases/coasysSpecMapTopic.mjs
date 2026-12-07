/**
 * A topic on the Coasys spec map: its button above the map opens its document in the panel, prose as
 * markdown and code in the same viewer as a card's examples, and keeps whole the cards it is about
 * while every other card fades.
 */
export const name = 'a spec map topic opens its document and keeps its cards';
export const scenario = 'coasys:spec-map';
export const widths = [1600];

/** Every element under the page, through shadow roots. */
const all = () => {
  const out = [];
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      out.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return out;
};

const cards = () => {
  const out = {};
  const walk = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.classList?.contains('we-graph__card-label')) {
        let opacity = 1;
        for (let at = el; at && at !== document.body; at = at.parentElement ?? at.getRootNode().host)
          opacity *= Number(getComputedStyle(at).opacity);
        out[el.textContent.trim()] = opacity;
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
  const problems = [];
  const button = await evaluate(
    `(${all.toString()})().filter((el) => el.tagName === 'WE-BUTTON' && el.textContent.trim() === 'Why JSON').map((el) => { const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })[0] ?? null`,
  );
  if (!button) return ['no Why JSON button above the map'];
  await pressAt(button.x, button.y);
  await wait(800);
  await screenshot?.('coasys-spec-map-topic');

  const panel = await evaluate(
    `(() => { const els = (${all.toString()})();
      const md = els.filter((el) => el.tagName === 'WE-MARKDOWN');
      return {
        title: els.some((el) => el.tagName === 'WE-TEXT' && el.textContent.trim() === 'JSON as the neutral syntax for the core specs'),
        markdown: md.length,
        prose: md.map((el) => el.shadowRoot?.textContent ?? '').join(' '),
        headings: md.flatMap((el) => [...(el.shadowRoot?.querySelectorAll('h2') ?? [])]).length,
        // A section heading as it is drawn: how much larger than the prose, and whether a rule sits over it.
        heading: (() => {
          const h2 = md.flatMap((el) => [...(el.shadowRoot?.querySelectorAll('h2') ?? [])])[1];
          const p = md.flatMap((el) => [...(el.shadowRoot?.querySelectorAll('p') ?? [])])[0];
          if (!h2 || !p) return null;
          const h = getComputedStyle(h2);
          return { scale: parseFloat(h.fontSize) / parseFloat(getComputedStyle(p).fontSize), rule: parseFloat(h.borderTopWidth) };
        })(),
        code: els.filter((el) => el.classList?.contains('cm-content')).map((el) => el.textContent).join(' '),
        // Drawn, not only present: a viewer the scrolling panel shrank to nothing still holds its text.
        heights: els.filter((el) => el.classList?.contains('cm-editor')).map((el) => Math.round(el.getBoundingClientRect().height)),
      };
    })()`,
  );
  if (!panel.title) problems.push('the panel lacks the topic title');
  if (panel.markdown < 2) problems.push(`the panel shows ${panel.markdown} runs of prose, not the document's`);
  if (!panel.prose.includes('abstract model')) problems.push('the prose lacks the rule it sets out');
  if (panel.headings < 3) problems.push(`the prose's sections are not headings: ${panel.headings}`);
  if (!(panel.heading?.scale >= 1.3 && panel.heading?.rule >= 1))
    problems.push(`a section heading does not stand out from the prose: ${JSON.stringify(panel.heading)}`);
  if (!panel.code.includes('"@context"')) problems.push('the record type example is not in the code viewer');
  if (!panel.code.includes('sh:NodeShape')) problems.push('the SHACL reading is not in the code viewer');
  if (panel.heights.length < 2 || panel.heights.some((h) => h < 100))
    problems.push(`a code viewer is not drawn at its height: ${panel.heights.join(', ')}`);

  // And a picture of the first example, scrolled to, for a reader to judge the prose around it.
  await evaluate(
    `(${all.toString()})().find((el) => el.classList?.contains('cm-editor'))?.scrollIntoView({ block: 'center' })`,
  );
  await wait(300);
  await screenshot?.('coasys-spec-map-topic-code');

  const after = await evaluate(cards);
  for (const near of ['Records', 'Query', 'Operations', 'Policy', 'Workflows', 'Bridges', 'Verifiable authorship'])
    if (!(after[near] >= 0.99)) problems.push(`${near} faded, though the topic is about it: ${after[near]}`);
  for (const far of ['Host contracts', 'Model query', 'Query IR', '7. Subject Classes'])
    if (!(after[far] < 0.5)) problems.push(`${far} not faded, though the topic is not about it: ${after[far]}`);

  // The second topic, from its own button: the other document, and the waist with both sides' ways to it.
  const second = await evaluate(
    `(${all.toString()})().filter((el) => el.tagName === 'WE-BUTTON' && el.textContent.trim() === 'Why neutral').map((el) => { el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })[0] ?? null`,
  );
  if (!second) return [...problems, 'no Why neutral button above the map'];
  await pressAt(second.x, second.y);
  // Until its document is open. The button is scrolled into view first: scrolling the panel to an
  // example above can scroll the page with it, and the header out of reach.
  let opened = false;
  for (let tries = 0; tries < 25 && !opened; tries++) {
    await wait(200);
    opened = await evaluate(
      `(${all.toString()})().some((el) => el.tagName === 'WE-TEXT' && el.textContent.trim() === 'One connector, and the choice of AD4M\\'s layer: why WE stays backend-neutral')`,
    );
  }
  await wait(300);
  await screenshot?.('coasys-spec-map-topic-neutral');
  if (!opened) problems.push('Why neutral does not open its own document');
  const waist = await evaluate(cards);
  for (const near of [
    'Records',
    'Query',
    'Bridges',
    'Backend contract',
    'Language interface',
    'Model query',
    'Query IR',
  ])
    if (!(waist[near] >= 0.99)) problems.push(`${near} faded, though Why neutral is about it: ${waist[near]}`);
  for (const far of ['Policy', 'Templates', 'Flows'])
    if (!(waist[far] < 0.5)) problems.push(`${far} not faded, though Why neutral is not about it: ${waist[far]}`);
  return problems;
}
