/** What `we-input` says of a key pressed in it, in its event's `detail`. */
interface KeyDetail {
  key?: string;
  shiftKey?: boolean;
  isComposing?: boolean;
}

/**
 * The key an overlay is being told about, wherever in it the press was.
 *
 * `we-input` stops the browser's `keydown` and sends one of its own, which carries the key in its
 * `detail`. Read off `event.key` alone, a press made in a field had no key: a dialog with the cursor
 * in it did not answer Escape, and Tab walked out of it.
 *
 * No key while an input method is composing, when Escape and Tab are the method's own.
 */
export function pressedKey(event: Event): { key: string; shiftKey: boolean } {
  const native = event as Partial<KeyboardEvent>;
  const detail = ((event as Partial<CustomEvent<unknown>>).detail || {}) as KeyDetail;
  const from: KeyDetail = native.key === undefined ? detail : native;
  return from.isComposing ? { key: '', shiftKey: false } : { key: from.key ?? '', shiftKey: from.shiftKey === true };
}
