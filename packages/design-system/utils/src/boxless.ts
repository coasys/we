/**
 * The mark of an element that draws no box of its own (`display: contents`), for a stylesheet that has
 * to look through one: what an artboard holds (`Canvas.scss`) and the rules between children
 * (`dividers.ts`).
 *
 * Not `[style*='display: contents']`, which needs no mark and is expensive. Under a selector that
 * reads the `style` attribute and ends in any element, Chrome restyles everything below an element on
 * each write to its inline style, and a canvas writes one per frame of a pan. This attribute changes
 * only when the element's display does.
 *
 * Whatever draws a box-less element sets it: the schema renderer on its wrappers, a layout component
 * whose own display is `contents`, and a component that wraps what it holds by hand.
 */
export const BOXLESS_ATTR = 'data-we-boxless';

/** The attribute's value for an element with this inline style: `''` where it draws no box. */
export function boxlessValue(style: { display?: unknown } | undefined): '' | undefined {
  return style?.display === 'contents' ? '' : undefined;
}
