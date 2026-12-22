/** How long the browser may take to give a reading before the frame counts as hidden. */
const READING_MS = 1000;

/** What `pageVisibility` reads from the window: the observer (absent in some browsers) and the timers. */
export type VisibilityWindow = Pick<Window, 'setTimeout' | 'clearTimeout'> & {
  IntersectionObserver?: typeof IntersectionObserver;
  IntersectionObserverEntry?: { prototype: object };
};

/**
 * Whether this window is fully visible to the person right now: not covered, clipped, transparent
 * or moved by the page that embeds it. It reads IntersectionObserver v2 (`trackVisibility`,
 * Chromium), which judges the frame the way the browser draws it. A browser without it gives no
 * answer: this is then `null`, the frame signs there and says on the consent screen that it could
 * not check. Nothing else can tell a cover-up from the inside, and this site tries no guess.
 *
 * Each call takes one reading and stops watching: a tracking observer left on makes Chromium drop
 * the frame's clicks.
 */
export function pageVisibility(
  doc: Document = document,
  win: VisibilityWindow = window,
): (() => Promise<boolean>) | null {
  const Observer = win.IntersectionObserver;
  if (!Observer || !('isVisible' in (win.IntersectionObserverEntry?.prototype ?? {}))) return null;
  return () =>
    new Promise<boolean>((resolve) => {
      // An empty element over this window's whole viewport (`.probe`, in `look/flow.css`). Its ratio is the
      // part of the window the person sees; a page that shrinks, clips or covers the frame lowers it.
      const probe = doc.createElement('div');
      probe.className = 'probe';
      doc.body.append(probe);
      const done = (answer: boolean) => {
        win.clearTimeout(timer);
        observer.disconnect();
        probe.remove();
        resolve(answer);
      };
      // `trackVisibility` needs a `delay` of at least 100 ms.
      const observer = new Observer(
        (entries: IntersectionObserverEntry[]) => {
          const entry = entries[entries.length - 1];
          done(
            entry.isIntersecting &&
              entry.intersectionRatio >= 0.99 &&
              (entry as { isVisible?: boolean }).isVisible === true,
          );
        },
        { threshold: [0, 0.5, 0.99, 1], trackVisibility: true, delay: 100 } as IntersectionObserverInit,
      );
      const timer = win.setTimeout(() => done(false), READING_MS);
      observer.observe(probe);
    });
}
