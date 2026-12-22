/** Movement on the landing page, through the Web Animations API (the site's policy allows no inline style). A person who asked for less motion sees each end state at once. */
const less = matchMedia('(prefers-reduced-motion: reduce)');

export const lessMotion = (): boolean => less.matches;

export const EASE = 'cubic-bezier(.22,.8,.24,1)';
export const FALL = 'cubic-bezier(.5,0,.9,.55)';
/** Goes a little too far and comes back. */
export const SPRING = 'cubic-bezier(.3,1.7,.5,1)';

export const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, less.matches ? 0 : ms));

/** Plays and stays at the end. */
export function play(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<unknown> {
  const now = less.matches ? { duration: 0, delay: 0 } : {};
  return element.animate(frames, { easing: EASE, fill: 'both', ...options, ...now }).finished.catch(() => undefined);
}

/** Plays once over what is there, and leaves nothing behind. */
export function nudge(element: Element, frames: Keyframe[], options: KeyframeAnimationOptions): void {
  if (!less.matches) element.animate(frames, { easing: 'ease-out', ...options });
}

export function middle(element: Element): [number, number] {
  const box = element.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

export function onScreen(element: Element): boolean {
  const box = element.getBoundingClientRect();
  return box.bottom > 0 && box.top < innerHeight && box.width > 0;
}

/** Something that lies over the page while it moves from one part to another. */
export function fly(thing: Element, frames: Keyframe[], options: KeyframeAnimationOptions): void {
  if (less.matches) return;
  document.body.append(thing);
  void play(thing, frames, options).then(() => thing.remove());
}

/** Calls `change` whenever `element` comes into view or leaves it. */
export function watch(
  element: Element,
  threshold: number,
  change: (inView: boolean) => void,
  rootMargin = '0px',
): void {
  new IntersectionObserver((entries) => change(entries.at(-1)!.isIntersecting), { threshold, rootMargin }).observe(
    element,
  );
}
