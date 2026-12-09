/**
 * What can take focus inside an element — the test a covering view's focus trap and a lane taking
 * focus back both make. Plain DOM over an element somebody hands in, so the shared stores can use it.
 */

/** Whether Tab can land on this element. The same test `we-modal`'s trap uses (`overlay-element.ts`). */
function isFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  if (el.tabIndex < 0) return false;
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return el.hasAttribute('href');
  if (['button', 'input', 'select', 'textarea'].includes(tag)) return true;
  return el.hasAttribute('tabindex');
}

/** Whether an element is drawn: a folded group's rows are in the DOM and not reachable. */
export function isDrawn(el: HTMLElement): boolean {
  if (typeof el.checkVisibility === 'function') return el.checkVisibility({ visibilityProperty: true });
  return el.getClientRects().length > 0;
}

/** Everything focusable inside `root`, in document order, through slots and shadow roots. */
export function focusableWithin(root: Element): HTMLElement[] {
  const found: HTMLElement[] = [];
  const visit = (node: Node) => {
    if (node instanceof HTMLSlotElement) {
      for (const assigned of node.assignedNodes({ flatten: true })) visit(assigned);
      return;
    }
    if (node instanceof HTMLElement) {
      if (node.inert) return;
      if (isFocusable(node) && isDrawn(node)) found.push(node);
      if (node.shadowRoot) for (const child of node.shadowRoot.childNodes) visit(child);
    }
    for (const child of node.childNodes) visit(child);
  };
  for (const child of root.childNodes) visit(child);
  return found;
}
