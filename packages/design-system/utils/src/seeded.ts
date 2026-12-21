/**
 * Pictures and colours from an id: the same, everywhere, for ever. The hue a space's tile, a
 * person's avatar and a space's generated cover share, and the cover itself.
 *
 * Here rather than in the primitives because a template draws the cover too (`seededCover()` in an
 * expression), and the renderer cannot reach the primitives. One definition, so a tile and its cover
 * can never disagree about a space's hue.
 */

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
 */
export function seededCover(seed: string): string {
  const hue = seededHue(seed);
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
