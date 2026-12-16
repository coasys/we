/**
 * `onInView` / `onOutOfView`: a node is told when it reaches the reading line and when it leaves it.
 *
 * The reading line is a band two-fifths of the way down the viewport, where the eye rests when
 * reading down a page. A section is "in view" while some of it is on that line, so exactly one of a
 * run of stacked sections is in view at a time, which is what an index that follows the reader
 * needs: each chapter says `onInView: { $setLocal: 'chapter', value: 'networks' }`, and the index
 * lights whichever `local.chapter` names. Nothing touches the address.
 *
 * An event like any other, so its handler is any handler (`$setLocal`, `$invoke`, a list), and it
 * fires on transitions only: arriving on the line, leaving it. A node already on the line when it
 * appears is told so once; one that starts off it is not told it is not.
 *
 * Where there is no IntersectionObserver (a test DOM, an old engine) nothing fires: a page that
 * follows its reader degrades to one that does not.
 */
export const READING_LINE_EVENTS = ['onInView', 'onOutOfView'] as const;
export type ReadingLineEvent = (typeof READING_LINE_EVENTS)[number];

/** Two-fifths down, a fifth of a percent tall: a line, as far as layout is concerned. */
const READING_LINE_MARGIN = '-40% 0px -59.8% 0px';

export const watchesReadingLine = (props: Record<string, unknown> | undefined): boolean =>
  !!props && READING_LINE_EVENTS.some((name) => name in props);

/** Watch `target` cross the reading line; answers how to stop. */
export function watchReadingLine(target: Element, changed: (inView: boolean) => void): () => void {
  if (typeof IntersectionObserver !== 'function') return () => {};
  let was = false;
  const observer = new IntersectionObserver(
    (entries) => {
      const now = entries[entries.length - 1]?.isIntersecting ?? was;
      if (now === was) return;
      was = now;
      changed(now);
    },
    { rootMargin: READING_LINE_MARGIN, threshold: 0 },
  );
  observer.observe(target);
  return () => observer.disconnect();
}
