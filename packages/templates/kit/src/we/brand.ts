/**
 * The name of the app in use, as an expression: the app's own where it brings a brand, the host's
 * otherwise (`appearance.brand`).
 *
 * For a sentence that names the app — "Not a WE space", "Browse … for your Coasys spaces" — so the
 * name is never written as a literal a white-labelled deployment would have to find and change.
 * Interpolate it: `` `Not a ${BRAND_NAME} space` `` built with `expr`, or `{ $: BRAND_NAME }` alone.
 */
export const BRAND_NAME = 'appearance.brand.name';
