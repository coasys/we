/**
 * A derived list whose rows keep their object identity while their content is unchanged.
 *
 * The renderer keys `$each` rows by reference where they carry no id of their own, and a store
 * that rebuilds its list as fresh objects on every recompute hands it a new row for every entry, every
 * time — each row remounted, a hovered button losing its hover, a sortable losing its bookkeeping. And
 * a reader that follows the whole list (a watch per name, a definition compiled from the rules) is
 * woken by a list that reads exactly as it did. The cure was written several times over: remember
 * what was handed out last, and hand back the old row wherever the new one is the same.
 *
 * Here it is once. Each row is matched to the last list's row with the same `key`, and the old row is
 * handed back when `same` says the two are the same; when every row is the old one, in the same order,
 * the old list itself is handed back. `same` is `Object.is` unless the store knows better — a list of
 * names needs nothing more.
 */
import type { Accessor, ReactivityPort } from '@we/reactivity';

export function stableList<T>(
  reactivity: Pick<ReactivityPort, 'memo'>,
  items: () => readonly T[],
  key: (item: T) => string,
  same: (a: T, b: T) => boolean = Object.is,
): Accessor<T[]> {
  let held: T[] = [];
  let byKey = new Map<string, T>();
  return reactivity.memo(() => {
    const nextByKey = new Map<string, T>();
    const next = items().map((item) => {
      const id = key(item);
      const previous = byKey.get(id);
      const row = previous !== undefined && same(previous, item) ? previous : item;
      nextByKey.set(id, row);
      return row;
    });
    byKey = nextByKey;
    if (next.length !== held.length || next.some((row, i) => row !== held[i])) held = next;
    return held;
  });
}
