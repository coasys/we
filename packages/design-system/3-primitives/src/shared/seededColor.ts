/**
 * A colour from an id — the same colour, everywhere, for ever.
 *
 * This was `avatar.ts`'s, and it moved because a second surface now draws the same person: a live
 * cursor. Normally two uses of a shape are a coincidence and the extraction waits for a third, but
 * the two here have to *agree* — the whole promise of a generated colour is that one identity reads
 * as one colour, and a second copy of the algorithm is a promise that breaks the first time either
 * side is tuned. A shared definition is the feature, not the tidiness.
 *
 * Read `seededFill` before using it: what makes it safe is that it is the theme's own ramp with the
 * hue swapped, so it follows polarity, saturation and chroma exactly as `accent-soft` does.
 */

import { chosenHue, seededHue } from '@we/design-utils';

/*
  The hue itself, and the space's generated cover, live in `@we/design-utils` (`seeded.ts`): a
  template draws the cover through the renderer, which cannot reach this package, and the tile here
  and the cover there must agree on a space's hue. Re-exported so this stays the place to read.
*/
export { seededCover, seededHue } from '@we/design-utils';

/** The hue to draw: one the thing chose for itself (a space's `hue`) where it chose one, else its id's. */
const hueOf = (seed: string, hue?: number): number => chosenHue(hue) ?? seededHue(seed);

/** One step of the theme's own ramp at an arbitrary hue — the expression `--we-color-*` is built from. */
function rampStep(lightness: string, hue: number): string {
  return (
    `oklch(var(--we-color-lightness-${lightness}) calc(var(--we-color-saturation) / 100 * 0.18 * 2 * ` +
    `max(0, min(var(--we-color-lightness-${lightness}), 1 - var(--we-color-lightness-${lightness})))) ${hue})`
  );
}

/**
 * The generated fill and its foreground, built the way the theme builds its own colours.
 *
 * This is the `--we-color-*-100` / `-700` pair with the hue swapped out, character for character —
 * same lightness step, same saturation, same chroma taper, same ceiling. So a generated colour
 * follows a theme's polarity, its saturation and its ramp exactly as `accent-soft` and `accent-text`
 * do, and the only thing that varies per identity is the angle.
 *
 * Reusing that *pair* is what makes the contrast safe without measuring anything: 100 as a fill with
 * 700 as its text is the combination the roles already ship, and it stays legible when a dark theme
 * flips the ramp, because both steps flip together. Anything that needs a strong mark rather than a
 * tinted fill should draw it in `fg` — which is the step that stays contrasting under both
 * polarities — rather than inventing a third.
 */
export function seededFill(seed: string, chosen?: number): { bg: string; fg: string } {
  const hue = hueOf(seed, chosen);
  return { bg: rampStep('100', hue), fg: rampStep('700', hue) };
}

/**
 * A strong fill from an id, for a mark meant to be seen at a glance rather than read beside text: a
 * space's tile in the rail, a space's chip before its name.
 *
 * Unlike {@link seededFill} it does not follow the ramp. A tile is a fill, and fills keep their own
 * lightness in both polarities, as the theme's families do: a space is the same orange in a light
 * theme and a dark one. The gradient runs from the hue at 0.66 down to 25 degrees warmer at 0.52, so
 * a tile reads as lit from its top corner. Its letters are white, which these lightnesses carry at
 * the bold, large sizes a tile's letters are drawn at.
 *
 * The chroma follows the theme's saturation, so a muted theme mutes its tiles too.
 *
 * `chosen`, in both, is a hue the thing chose for itself, drawn instead of the one its id gives.
 */
export function seededVivid(seed: string, chosen?: number): { bg: string; fg: string } {
  const hue = hueOf(seed, chosen);
  const chroma = 'calc(var(--we-color-saturation, 75) / 100 * 0.19)';
  return {
    bg: `linear-gradient(135deg, oklch(0.66 ${chroma} ${hue}), oklch(0.52 ${chroma} ${(hue + 335) % 360}))`,
    fg: 'oklch(0.99 0 0)',
  };
}
