/**
 * The space gate, as WE draws it at a space's address while the space cannot be drawn, for a space
 * not joined: its join part — the prompt in the middle of the template's area and a button that joins
 * the space at the address with no question first, since the button is WE's own.
 */
export const name = 'the space gate, joining';
export const scenario = 'spaceGate:join';
export const widths = [1200, 390];

export const read = () => {
  const deep = (root, sel) => {
    const found = [...root.querySelectorAll(sel)];
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) found.push(...deep(el.shadowRoot, sel));
    return found;
  };
  const text = (el) => (el.textContent ?? '').trim();
  const title = deep(document, 'we-text').find((t) => /Join this Space|Set Up This Space/.test(text(t)));
  const box = title?.getBoundingClientRect();
  return {
    title: title ? text(title) : '',
    centre: box ? Math.round(box.x + box.width / 2) : null,
    overflow: document.documentElement.scrollWidth > innerWidth,
    buttons: deep(document, 'we-button').map((b) => b.text || text(b)),
    inputs: deep(document, 'we-input').map((i) => i.value),
  };
};

export async function placed(seen, title, width) {
  const problems = [];
  if (seen.title !== title) problems.push(`the gate says "${seen.title}", not "${title}"`);
  if (seen.centre === null || Math.abs(seen.centre - width / 2) > 4)
    problems.push(`its title is not in the middle of the area: ${seen.centre} of ${width}`);
  if (seen.overflow) problems.push('the page scrolls sideways');
  return problems;
}

export async function check({ evaluate, screenshot }, width) {
  const seen = await evaluate(read);
  const problems = await placed(seen, 'Join this Space', width);
  if (!seen.buttons.includes('Join Space')) problems.push(`no Join Space button — ${seen.buttons.join(', ')}`);
  const joined = await evaluate(async () => {
    const button = [...document.querySelectorAll('we-button')].find((b) => b.text === 'Join Space');
    if (!button) return 'no button';
    button.click();
    await new Promise((r) => setTimeout(r, 50));
    return globalThis.__joined ?? 'not called';
  });
  if (joined !== 'QmFriends') problems.push(`the press joined ${JSON.stringify(joined)}, not the space at the address`);
  await screenshot(`space-gate-join-${width}`);
  return problems;
}
