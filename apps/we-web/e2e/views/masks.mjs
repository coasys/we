/**
 * The masks a state may name (`masks: ['avatars', 'relative-times']`): each is a function of the page that
 * returns the locators to paint over in the picture. A mask hides what a run cannot make the same twice —
 * a picture drawn from a DID the executor makes at random, a time written when the run happened — and
 * nothing else: a layout that changed under a mask still shows, around it.
 *
 * Painted into the baseline and the new shot alike (`page.screenshot({ mask })`), so a mask never makes
 * a difference of its own.
 */

/** Selectors, each the real element the app draws (found in `we-web`'s built page, not guessed from names). */
export const MASK_SELECTORS = {
  /** Every avatar: a picture made from a person's DID. The signed-in person's DID is random per run. */
  avatars: ['we-avatar'],
  /** Times written when the run happened, and times drawn relative to it (`we-timestamp` is the design system's). */
  'relative-times': ['we-timestamp', 'we-relative-time', 'time'],
  /** The address of the executor the run started: its port is free each run, so the digits differ. */
  'host-address': ['text=/127\\.0\\.0\\.1:\\d+/'],
  /** The executor version and the build, where a view shows them. */
  versions: ['[data-we-version]'],
};

/** The locators of the masks `names` on `page`. Throws for a name the registry does not have. */
export function maskLocators(page, names = []) {
  return names.flatMap((name) => {
    const selectors = MASK_SELECTORS[name];
    if (!selectors) throw new Error(`no mask "${name}"; the masks are ${Object.keys(MASK_SELECTORS).join(', ')}`);
    return selectors.map((selector) => page.locator(selector));
  });
}

/**
 * Applied to every picture: a time is written in digits of different widths, so a mask over it still lets
 * its width move the words beside it. A fixed width for it keeps them where they are.
 */
export const SHOT_STYLE = 'we-timestamp { display: inline-block; min-width: 10ch; }';
