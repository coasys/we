/**
 * A library part is drawn cut to what it draws, says when it draws nothing, and only answers the
 * pointer when pressing it could do nothing.
 *
 * Laid out at a page's width, a narrow part left most of its card blank; one that reads a space's
 * records drew an empty box; and a live one that writes would have written to the space on screen.
 */
export const name = 'a part in the library is cut to what it draws, and is pressed only if it only draws';
export const scenario = 'library:part-previews';
export const widths = [700];

export async function check({ evaluate }) {
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const seen = await evaluate(() =>
    Object.fromEntries(
      ['narrow', 'wide', 'bare', 'looks', 'acts'].map((id) => {
        const card = document.querySelector(`#part-${id}`);
        const frame = card.getBoundingClientRect();
        const drawn = card.querySelector('.drawn')?.getBoundingClientRect();
        const inner = card.querySelector('[data-testid="template-preview"] > div');
        return [
          id,
          {
            left: drawn && Math.round(drawn.left - frame.left),
            right: drawn && Math.round(frame.right - drawn.right),
            inert: inner?.inert,
            says: card.textContent.includes('Nothing of its own'),
            hidden: inner && getComputedStyle(inner).visibility === 'hidden',
          },
        ];
      }),
    ),
  );
  const problems = [];
  const { narrow, wide, bare, looks, acts } = seen;
  if (narrow.left !== 50 || narrow.right !== 50)
    problems.push(`a 200px part is not in the middle of its 300px card: ${narrow.left}px and ${narrow.right}px`);
  if (Math.abs(wide.left) > 1 || Math.abs(wide.right) > 1)
    problems.push(`a part wider than the page is cut off: ${wide.left}px and ${wide.right}px`);
  if (!bare.says) problems.push('a part that draws only an empty box does not say so');
  if (!bare.hidden) problems.push('the empty box is drawn over the words that stand in for it');
  if (narrow.says) problems.push('a part that draws something says it draws nothing');
  if (looks.inert) problems.push('a part that only draws cannot be hovered');
  if (!acts.inert) problems.push('a part that does something can be pressed in the library');
  return problems;
}
