/**
 * Where, across its width, a drawing actually draws.
 *
 * A part laid out at a page's width often fills only some of it: a ring chart in a corner, a card with
 * a reading measure. Scaled down whole, the empty side takes half the picture. This finds the sides of
 * what can be seen, so a preview can be cut to it.
 *
 * Something is drawn where an element paints (a ground, a border, a picture) or where words are. A box
 * that only lays others out is looked through, and what is there only to be read aloud is passed by.
 */
export interface DrawnBox {
  left: number;
  right: number;
  /** Whether there is anything on it: words or a picture, rather than grounds and borders alone. */
  marked: boolean;
}

const PAINTS = new Set(['svg', 'canvas', 'img', 'video', 'picture', 'iframe', 'input', 'textarea', 'select', 'button']);
/** Of those, the ones that are something to look at whatever is in them. */
const MARKS = new Set(['svg', 'canvas', 'img', 'video', 'picture', 'iframe', 'input', 'textarea', 'select']);
const CLEAR = /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/;

function paints(element: Element, style: CSSStyleDeclaration): boolean {
  return (
    PAINTS.has(element.localName) ||
    !CLEAR.test(style.backgroundColor) ||
    style.backgroundImage !== 'none' ||
    (parseFloat(style.borderLeftWidth) > 0 && style.borderLeftStyle !== 'none') ||
    (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none')
  );
}

/** The sides of what `root` draws, in pixels from its own left edge before any scaling. Null when nothing is. */
export function drawnBox(root: HTMLElement): DrawnBox | null {
  const frame = root.getBoundingClientRect();
  const scale = root.offsetWidth ? frame.width / root.offsetWidth : 0;
  if (!scale) return null;
  let left = Infinity;
  let right = -Infinity;
  let marked = false;
  const take = (rect: DOMRect, mark: boolean, within: boolean) => {
    // A pixel or less is a label for a screen reader, not a drawing.
    if (rect.width / scale <= 1.5 || rect.height / scale <= 1.5) return;
    marked ||= mark;
    // Inside something painted, only whether there is a mark is still in question.
    if (within) return;
    left = Math.min(left, rect.left);
    right = Math.max(right, rect.right);
  };
  const walk = (parent: ParentNode, within: boolean) => {
    if (within && marked) return;
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!child.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) take(rect, true, within);
      } else if (child instanceof Element) {
        const style = getComputedStyle(child);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
        const rect = child.getBoundingClientRect();
        const clipped = style.overflow !== 'visible' && (rect.width / scale <= 1.5 || rect.height / scale <= 1.5);
        if (clipped) continue;
        const painted = paints(child, style);
        const mark = MARKS.has(child.localName) || style.backgroundImage !== 'none';
        if (painted) take(rect, mark, within);
        if (mark) continue;
        if (child.shadowRoot) walk(child.shadowRoot, within || painted);
        walk(child, within || painted);
      }
    }
  };
  walk(root, false);
  if (right < left) return null;
  // What hangs off the left is cut there, as a page cuts it; what is wider than the page is kept whole.
  return {
    left: Math.max(0, (left - frame.left) / scale),
    right: (right - frame.left) / scale,
    marked,
  };
}
