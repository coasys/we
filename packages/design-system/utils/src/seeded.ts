/**
 * Pictures and colours from an id: the same, everywhere, for ever. The hue a space's tile, a
 * person's avatar and a space's generated cover share, and the cover itself.
 *
 * Here rather than in the primitives because a template draws the cover too (`seededCover()` in an
 * expression), and the renderer cannot reach the primitives. One definition, so a tile and its cover
 * can never disagree about a space's hue.
 */
import { type ChromaticFamily, COLOR_FAMILIES } from '@we/tokens';

import { parseColor, rgbToOklch } from './color';

/**
 * How many hues a generated colour may take, evenly spaced around the wheel.
 *
 * A *palette* rather than the whole circle, and that is the load-bearing decision. Hashing straight
 * to 0–359 reads as more choice and gives less: twelve random uuids put their closest pair **three
 * degrees** apart — measured — which at these chromas is one colour, and two things looking almost
 * the same reads as a rendering fault rather than as a coincidence. Quantising trades uniqueness for
 * separation. Twelve because 30° is comfortably apart at the low chroma these fills carry, and the
 * letters or the name are the identifier anyway.
 */
const HUE_STEPS = 12;

/** FNV-1a over the seed, with a salt for a second independent number from the same id. */
function hash(seed: string, salt = 0): number {
  let h = 0x811c9dc5 ^ salt;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return Math.abs(h);
}

/**
 * A hue, from whatever identifies this thing. FNV-1a, because the requirements are "same input, same
 * colour, everywhere, for ever" and "spread evenly across the buckets", not cryptographic strength.
 */
export function seededHue(seed: string): number {
  return (hash(seed) % HUE_STEPS) * (360 / HUE_STEPS);
}

/**
 * A cover from an id, for a space that has not chosen one: two soft glows over a deep wash, in the
 * space's own hue (the one its tile wears) and the hue a quarter-turn on. Where the glows sit comes
 * from the id too, so two spaces of one hue still differ.
 *
 * A fill, like the tile: it keeps its lightness in light and dark themes, and its chroma follows the
 * theme's saturation, so a muted theme mutes its covers. A CSS background, for `bgImage`.
 *
 * `hue` is a hue the thing chose for itself (a space's `hue`), drawn instead of the one its id gives;
 * the glows still sit where the id puts them. Anything but a finite number is no choice.
 */
export function seededCover(seed: string, hue?: number): string {
  return coverIn(seed, chosenHue(hue) ?? seededHue(seed));
}

/** A chosen hue, turned onto the wheel, or undefined for anything that is not one. */
export function chosenHue(hue: unknown): number | undefined {
  return typeof hue === 'number' && Number.isFinite(hue) ? ((hue % 360) + 360) % 360 : undefined;
}

function coverIn(seed: string, hue: number): string {
  const turn = (by: number) => (hue + by) % 360;
  // Chroma as the mockup drew it at saturation 75, scaled by the theme's own.
  const c = (at75: number) => `calc(var(--we-color-saturation, 75) / 75 * ${at75})`;
  const low = { x: 10 + (hash(seed, 1) % 30), y: 85 + (hash(seed, 2) % 30) };
  const high = 70 + (hash(seed, 3) % 25);
  return [
    `radial-gradient(120% 140% at ${low.x}% ${low.y}%, oklch(0.72 ${c(0.14)} ${hue} / 0.9), transparent 55%)`,
    `radial-gradient(90% 120% at ${high}% -10%, oklch(0.7 ${c(0.1)} ${turn(90)} / 0.8), transparent 60%)`,
    `linear-gradient(120deg, oklch(0.45 ${c(0.08)} ${turn(10)}), oklch(0.35 ${c(0.06)} ${turn(100)}))`,
  ].join(', ');
}

/**
 * Below this OKLCH chroma a colour is a grey: its hue is noise from rounding rather than anything a
 * person chose, so it has none.
 */
const ACHROMATIC_CHROMA = 0.02;

/**
 * The hue, a whole degree from 0 to 359, of a colour as a colour picker gives one: a family by name
 * (`teal`, `accent`), or a step of its scale (`teal-500`), as that family's default hue; any CSS
 * colour (hex, `rgb()`, `hsl()`, `oklch()`) as its OKLCH hue. Neutral, a grey, and anything that does
 * not read as a colour have none. A family's default rather than the theme's: a theme may move its
 * accent, and a hue chosen from it is kept where it was chosen.
 */
export function hueOfColour(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim().toLowerCase();
  const family = /^([a-z]+)(?:-\d+)?$/.exec(text)?.[1];
  if (family && Object.prototype.hasOwnProperty.call(COLOR_FAMILIES, family))
    return COLOR_FAMILIES[family as ChromaticFamily].hue;
  // Read straight off an oklch(): turned into sRGB and back, a hue outside the gamut would drift.
  const oklch = /^oklch\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([-\d.]+)(?:deg)?\b/.exec(text);
  if (oklch) {
    const chroma = oklch[2].endsWith('%') ? (parseFloat(oklch[2]) / 100) * 0.4 : parseFloat(oklch[2]);
    return chroma < ACHROMATIC_CHROMA ? undefined : wholeDegree(parseFloat(oklch[3]));
  }
  const rgba = parseColor(text);
  if (!rgba) return undefined;
  const { c, h } = rgbToOklch(rgba);
  return c < ACHROMATIC_CHROMA ? undefined : wholeDegree(h);
}

/** A hue rounded to a whole degree on the wheel: 359.6 is 0, -10 is 350. */
function wholeDegree(hue: number): number | undefined {
  return Number.isFinite(hue) ? ((Math.round(hue) % 360) + 360) % 360 : undefined;
}
