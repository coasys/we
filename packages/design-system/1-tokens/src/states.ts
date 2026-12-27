/**
 * How every component draws focus and a disabled state — one spelling each, read from the theme.
 *
 * ## Focus
 *
 * A ring of `--we-focus-ring-width` in `--we-ring-color`, which a theme sets with `focusRingWidth`
 * and the `focus` role. Three shapes of the one ring, by what the focusable thing already has:
 *
 * - `FOCUS_RING`: around a box with no border of its own — a filled button.
 * - `FOCUS_RING_WITHIN_BORDER`: on a box whose border is recoloured to the ring — a field, an
 *   outline button — so border and ring together are one perimeter of the ring's width, not a
 *   border plus a ring. The rest of the width is drawn inward, inside the border, so nothing of it
 *   lies outside the box: a field flush against a scroller's or a sheet's edge kept its ring cut off
 *   on that side, and a field whose border its caller set showed only that outer pixel, clipped.
 * - `FOCUS_RING_INSET`: inside a row that fills a scrolling list edge to edge — a menu item, a
 *   listbox option — where an outer ring would be clipped by the list.
 *
 * `FOCUS_OUTLINE` is the same ring as an outline, for an element that already draws a shadow the
 * ring must not replace, or whose focus belongs on a sibling (a switch's track, a checkbox's box).
 *
 * ## Disabled
 *
 * `--we-theme-disabled-opacity`, which a theme sets with `disabledOpacity`, on the element's host —
 * so a component never states its own number, and nothing compounds two of them.
 */
/*
  `--we-focus-ring-offset` (a theme's `focusRingOffset`, 0 unless set) moves the ring off the thing
  by a gap painted in the `focusGap` role, the way shadcn's `ring-offset` does. A shadow ring paints
  its gap rather than leaving it see-through, so the gap is the first shadow and the ring sits beyond
  it; at no offset the gap is a shadow of no size, which draws nothing.
*/
const GAP = 'var(--we-focus-ring-offset)';
const GAP_SHADOW = `0 0 0 ${GAP} var(--we-role-focus-gap)`;

export const FOCUS_RING = `${GAP_SHADOW}, 0 0 0 calc(${GAP} + var(--we-focus-ring-width)) var(--we-ring-color)`;
export const FOCUS_RING_INSET = `inset ${GAP_SHADOW}, inset 0 0 0 calc(${GAP} + var(--we-focus-ring-width)) var(--we-ring-color)`;
// Inward, so it cannot be clipped. A theme's offset still paints its gap outside the box.
export const FOCUS_RING_WITHIN_BORDER = `${GAP_SHADOW}, inset 0 0 0 max(0px, calc(var(--we-focus-ring-width) - var(--we-border-width, 1px))) var(--we-ring-color)`;
export const FOCUS_OUTLINE_WIDTH = 'var(--we-focus-ring-width)';
/** An outline's gap is see-through, so it needs no colour: 2px beyond the thing, plus the theme's offset. */
export const FOCUS_OUTLINE_OFFSET = `calc(2px + ${GAP})`;
export const FOCUS_OUTLINE = `outline: ${FOCUS_OUTLINE_WIDTH} solid var(--we-ring-color); outline-offset: ${FOCUS_OUTLINE_OFFSET};`;
export const DISABLED_OPACITY = 'var(--we-theme-disabled-opacity, 0.5)';

/**
 * Reduced motion: the marker on the document root, and the one question everything asks of it.
 *
 * Two things can ask for less movement — the operating system, and the person's own Motion setting
 * — and they used to reach different places. The system's preference had a stylesheet rule stopping
 * every transition and animation, and the timers that hold an exiting node read it; the person's
 * setting only zeroed the theme's transition tokens, so a fade, a reveal, a pulse or anything with a
 * duration of its own carried on. Now applying a theme to the document marks it whenever motion
 * resolves to reduced, from either source, and the rules and the timers ask about the marker too.
 */
export const MOTION_ATTRIBUTE = 'data-we-motion';
/** A selector for a reduced document, to sit beside `@media (prefers-reduced-motion: reduce)`. */
export const REDUCED_MOTION_ROOT = `:root[${MOTION_ATTRIBUTE}='reduced']`;

/** Whether movement should stop: the person said so, or their system did. False off a browser. */
export function motionIsReduced(): boolean {
  if (typeof document !== 'undefined' && document.documentElement?.getAttribute(MOTION_ATTRIBUTE) === 'reduced') {
    return true;
  }
  const query = globalThis.matchMedia;
  return typeof query === 'function' && query('(prefers-reduced-motion: reduce)').matches;
}
