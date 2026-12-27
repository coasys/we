/**
 * Ctrl/⌘+Shift+\ presses the app rail's own open-and-shut control, wherever focus is.
 *
 * The control is the one way the rail is opened, so the key presses it rather than opening the rail
 * itself: the rail's open state is the rail's own (`local.expanded`), and the control is what keeps
 * it and the device's remembered choice (`layoutStore.railOpen`) together. An app whose rail has no
 * such control (`data-we-rail-toggle`) has nothing for the key to press, and it does nothing.
 *
 * Ctrl/⌘+\ alone is the layout store's: every panel away (`docks.ts`). The Shift is matched by the
 * key's place (`Backslash`), since with Shift held most layouts type a different character there.
 */
export function isRailToggleKey(event: KeyboardEvent): boolean {
  return (
    event.code === 'Backslash' &&
    event.shiftKey &&
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

/** Listen on the window for the key, pressing the drawn toggle in `root`. Returns the way to stop. */
export function listenForRailToggleKey(target: Window = window, root: ParentNode = document): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (!isRailToggleKey(event)) return;
    const toggles = [...root.querySelectorAll('[data-we-rail-toggle] we-button')] as HTMLElement[];
    const shown = toggles.find((el) => el.getBoundingClientRect().width > 0);
    if (!shown) return;
    event.preventDefault();
    shown.click();
  };
  target.addEventListener('keydown', onKeyDown);
  return () => target.removeEventListener('keydown', onKeyDown);
}
