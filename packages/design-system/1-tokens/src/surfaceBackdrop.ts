/**
 * The backdrop behind a translucent surface: the theme's surface blur, or no filter at all.
 *
 * `backdrop-filter: blur(0px)` is not nothing. It still makes the element a compositing layer, and
 * text on that layer loses sub-pixel antialiasing, so every card and panel drew its words in
 * greyscale under a theme with no blur. A theme writes `--we-theme-surface-blur` only when the blur
 * is above zero, so the filter is built from it with no fallback: where the theme writes none, the
 * declaration is invalid at computed-value time, the variable is unset, and `SURFACE_BACKDROP` reads
 * its `none`. Custom properties inherit their computed value, so the declaration sits on each host
 * (or element) under the theme's scope, and a node's own theme is honoured.
 */

/** The declaration an element (or host) carries so `SURFACE_BACKDROP` can read it. */
export const SURFACE_BACKDROP_VAR = '--we-surface-backdrop';
export const SURFACE_BACKDROP_VALUE = 'blur(var(--we-theme-surface-blur))';
export const SURFACE_BACKDROP_DECLARATION = `${SURFACE_BACKDROP_VAR}: ${SURFACE_BACKDROP_VALUE};`;

/** A `backdrop-filter` value: the theme's surface blur, else `none`. */
export const SURFACE_BACKDROP = `var(${SURFACE_BACKDROP_VAR}, none)`;
