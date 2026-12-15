/**
 * A card's box from what it holds — the canvas's "size by contents" reading.
 *
 * The canvas seed stamps what this file computes, so that two consumers never have to share the
 * arithmetic: a layout reads the allotted box off `sizeWidth`/`sizeHeight` (`widthField`/`heightField`),
 * and a style rule draws it, with `contentScale` growing the text by the same step the box grew — a
 * 2x card reads as a 2x card rather than as a big box with small text.
 *
 * ## The curve
 *
 * Growth is logarithmic and snapped, not linear and continuous. Linear says the hundred-and-first
 * child is worth as much card as the second, which buys acres of uniformity at the end that matters
 * least; stepped says the difference between a leaf and a summary is always *visible*, because a card
 * only ever draws at one of four sizes. `1 + log2(1 + n) / 4` is the curve the steps sit on — 1, 3
 * and 15 children are where it crosses them — so a card grows quickly at first and then only when
 * its contents genuinely double and double again.
 *
 * A card holding nothing draws as a dot. The dot is not a "zero" step of the same scale — a 24px
 * card is a card you cannot read that still takes a card's room — it is a different mark for a
 * different claim: "this is a leaf". Its label stays available on hover or selection, so the reading
 * loses the content and keeps the name.
 *
 * Pure, like the rest of this package's arithmetic: what holds state lives in the seed or the
 * interface, and this is the part both must agree on.
 */
import type { GraphValue } from '@we/graph-protocol';

/** The base card a step multiplies — the same box `CARD_SIZES.md` gives a tree card. */
export const WEIGHT_BASE = { width: 180, height: 135 } as const;

/** The steps a card snaps to, as multiples of {@link WEIGHT_BASE}. */
export const WEIGHT_STEPS = [1, 1.25, 1.5, 2] as const;

/** The diameter of a leaf's mark, in world units. */
export const WEIGHT_DOT = 24;

/** Which of the steps a count lands on: `n` children below the curve's next crossing. */
export function weightStep(children: number): number {
  const count = Math.max(0, children);
  const continuous = 1 + Math.log2(1 + count) / 4;
  let step: number = WEIGHT_STEPS[0];
  for (const candidate of WEIGHT_STEPS) if (candidate <= continuous) step = candidate;
  return step;
}

/**
 * What a card is and how big, from how much it holds. `form` is the drawing instruction — a style
 * rule branches on it, since a dot is a different mark rather than a smaller card.
 */
export function weightBox(children: number): { form: 'card' | 'dot'; width: number; height: number; scale: number } {
  if (!Number.isFinite(children) || children <= 0) {
    return { form: 'dot', width: WEIGHT_DOT, height: WEIGHT_DOT, scale: 1 };
  }
  const scale = weightStep(children);
  return {
    form: 'card',
    width: Math.round(WEIGHT_BASE.width * scale),
    height: Math.round(WEIGHT_BASE.height * scale),
    scale,
  };
}

/**
 * The box as a node's data carries it — the fields a style rule and a layout both read.
 *
 * A dot's `sizeWidth` is its diameter rather than a box to fill, so the same two fields serve both
 * the layout's allotment and the rule that draws it; the shape decides which reading applies. A
 * count of zero is stamped too, so "holds nothing" is a state a rule can match rather than the
 * field's absence — which would be indistinguishable from a canvas not read for size at all.
 */
export function weightFields(children: number): Record<string, GraphValue> {
  const box = weightBox(children);
  return { sizeForm: box.form, sizeWidth: box.width, sizeHeight: box.height, sizeScale: box.scale };
}
