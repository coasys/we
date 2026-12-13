/**
 * A card face sized in its own width, as Arkhive's are: the DIN proportion holds, the stamp is a
 * quarter of the card and the seal an eighth, set in by a sixteenth — and a stamp's own stamp is a
 * quarter of *it*, which only holds if the card is what its container units measure. A deck shows
 * them all as a spread and one at a time as a stack.
 *
 * `WE_BROWSER_SHOTS=<dir>` photographs both, for the side-by-side against the design.
 */
export const name = 'Arkhive cards: sized in their own width, in a spread and a stack';
export const scenario = 'arkhive:cards';
export const widths = [760, 390];

const near = (a, b, tolerance = 1.5) => Math.abs(a - b) <= tolerance;

export async function check({ evaluate, screenshot }) {
  const problems = [];
  await evaluate(() => new Promise((r) => setTimeout(r, 300)));
  await screenshot('arkhive-cards');

  const m = await evaluate(() => {
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height };
    };
    const [spread, stack] = document.querySelectorAll('.we-deck');
    const cards = (root) => [...root.querySelectorAll('.we-deck__items > *')];
    // The card is the first box inside each item: the one with a fixed proportion.
    const faceOf = (item) =>
      [...item.querySelectorAll('div')].find((d) => getComputedStyle(d).containerType === 'inline-size');
    const third = cards(spread)[2];
    const face = faceOf(third);
    const shapes = face ? [...face.querySelectorAll('we-shape')] : [];
    const faces = face
      ? [...face.querySelectorAll('div')].filter((d) => getComputedStyle(d).containerType === 'inline-size')
      : [];
    return {
      spreadShown: cards(spread).filter((c) => getComputedStyle(c).display !== 'none').length,
      stackShown: cards(stack).filter((c) => getComputedStyle(c).display !== 'none').length,
      stackText: stack.textContent,
      face: face ? box(face) : null,
      nested: faces.map(box),
      seal: shapes.length
        ? box(shapes.find((s) => s.closest('div') && getComputedStyle(s.parentElement).left !== 'auto') ?? shapes[0])
        : null,
    };
  });

  if (m.spreadShown !== 6) problems.push(`spread shows ${m.spreadShown} cards, expected 6`);
  if (m.stackShown !== 1) problems.push(`stack shows ${m.stackShown} cards, expected 1`);
  if (!/1 of 6/.test(m.stackText)) problems.push('stack does not say "1 of 6"');
  if (!m.face) return [...problems, 'no card face found'];
  if (!near(m.face.h / m.face.w, 1.4142, 0.02))
    problems.push(`card is ${(m.face.h / m.face.w).toFixed(3)} tall per wide, expected 1.414`);
  // The answered card carries a stamp holding a card, holding a stamp holding a card.
  if (m.nested.length < 2) problems.push(`stamp holds ${m.nested.length} card faces, expected at least 2`);
  else {
    const [stamp, inner] = m.nested;
    // 25cqw of the card, less the frame's 0.8cqw margin on each side.
    const expected = m.face.w * (0.25 - 0.016);
    if (!near(stamp.w, expected, 2))
      problems.push(`stamp card is ${stamp.w.toFixed(1)}px wide, expected ~${expected.toFixed(1)}`);
    if (!near(stamp.y + stamp.h, m.face.y + m.face.h - m.face.w * 0.0625 - m.face.w * 0.008, 3))
      problems.push('stamp is not set in a sixteenth from the bottom');
    if (m.nested[2] && !near(m.nested[2].w, stamp.w * (0.25 - 0.016), 2))
      problems.push(
        `a stamp's stamp is ${m.nested[2].w.toFixed(1)}px, not a quarter of its stamp — container units not measured per card`,
      );
    void inner;
  }
  return problems;
}
