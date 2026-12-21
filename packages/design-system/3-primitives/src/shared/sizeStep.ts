import { isSizeStep } from '@we/tokens';

/**
 * The length an icon's or avatar's `size` sets inline, or null where its stylesheet decides.
 *
 * A name (`sm`) has a rule of its own in each element's sheet, and none (`''`) is the size its
 * container publishes, so both are null. A numeric step (`450`) reads the shared size scale, which a
 * theme restates (`scales.size`). `text` is the size of the words around it: 1.2em, or the theme's `iconTextScale`. Anything else is a
 * CSS length, as written.
 */
export function sizeLength(size: string | undefined, names: Readonly<Record<string, unknown>>): string | null {
  if (!size || size in names) return null;
  if (isSizeStep(size)) return `var(--we-size-${size})`;
  if (size === 'text') return 'calc(1em * var(--we-theme-icon-text-scale, 1.2))';
  return size;
}

/** Set `property` inline from `size` — see sizeLength — or take it away. */
export function applySizeLength(
  el: HTMLElement,
  property: string,
  size: string | undefined,
  names: Readonly<Record<string, unknown>>,
): void {
  const length = sizeLength(size, names);
  if (length) el.style.setProperty(property, length);
  else el.style.removeProperty(property);
}
