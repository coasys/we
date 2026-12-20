/**
 * Rules between the children of a box: `dividers` on a Row, a Column or a Card.
 *
 * A list drawn with a line between its rows was a `we-divider` between every pair of children, or a
 * `borderBottom` on every child but the last, which a `$each` cannot say. `dividers: true` draws the
 * line on the side of each child after the first that faces the one before it (its top in a column,
 * its left in a row, the other side when the box is reversed), so a rule sits between every two
 * children and none at either end.
 *
 * The line is the theme's divider: `components.divider.border` (the `divider` role unless set),
 * `borderWidth` (1px) and `borderStyle` (solid), the keys a `we-divider` reads. A style word in place
 * of `true` (`'dashed'`, `'dotted'`, `'double'`) draws it that way; a double rule is 3px unless the
 * theme's `components.divider.variants.double.borderWidth` says otherwise. The rule takes the place
 * of the child's own border on that side.
 */
import { componentChain, componentThemeVar } from '@we/tokens';

/** What `dividers` may be: on, or the style of the line. */
export type Dividers = boolean | DividerStyle;

/** The styles a divider is drawn in. */
export const DIVIDER_STYLES = ['solid', 'dashed', 'dotted', 'double'] as const;
export type DividerStyle = (typeof DIVIDER_STYLES)[number];

/** The attribute a box with dividers carries: the side of each later child the rule is on, then its style. */
export const DIVIDERS_ATTR = 'data-we-dividers';

const SIDES = ['top', 'right', 'bottom', 'left'] as const;

/**
 * The attribute's value for a box: `'top'`, `'left dashed'`. Undefined where there are no dividers.
 * A column rules each later child's top, a row its left; reversed, the bottom and the right.
 */
export function dividersValue(
  dividers: Dividers | undefined,
  direction: 'row' | 'column',
  reverse?: boolean,
): string | undefined {
  if (!dividers) return undefined;
  const side = direction === 'row' ? (reverse ? 'right' : 'left') : reverse ? 'bottom' : 'top';
  return typeof dividers === 'string' && (DIVIDER_STYLES as readonly string[]).includes(dividers)
    ? `${side} ${dividers}`
    : side;
}

/** A wrapper that draws no box: the template renderer puts one around each node it draws. */
const CONTENTS = `[style*='display: contents']`;

/**
 * Every child of `box` that draws a box and is not its first, looking through up to two levels of
 * box-less wrappers.
 *
 * `> * + *` alone found the wrappers, not the children: a rendered template puts each node in a
 * `display: contents` element (and a `$each` puts its items in one more), so the border landed on an
 * element with no box and painted nothing. A child is later than the first when it, or a wrapper it
 * sits in under the box, has an element before it.
 */
function laterChildren(box: string): string {
  const item = `*:not(${CONTENTS})`;
  const later = ':not(:first-child)';
  return [
    `${box} > ${item}${later}`,
    `${box} > ${CONTENTS} > ${item}${later}`,
    `${box} > ${CONTENTS}${later} > ${item}`,
    `${box} > ${CONTENTS} > ${CONTENTS} > ${item}${later}`,
    `${box} > ${CONTENTS} > ${CONTENTS}${later} > ${item}`,
    `${box} > ${CONTENTS}${later} > ${CONTENTS} > ${item}`,
  ].join(', ');
}

/**
 * The stylesheet that draws them, once per document. The line's look is read on the box, from the
 * theme's divider keys, so a theme scoped to a subtree restyles the rules inside it.
 */
export function dividersSheet(): string {
  const box = `[${DIVIDERS_ATTR}]`;
  const look = [
    `--we-dividers-width: ${componentChain('divider', 'borderWidth', null, '1px')};`,
    `--we-dividers-style: ${componentChain('divider', 'borderStyle', null, 'solid')};`,
    `--we-dividers-color: ${componentChain('divider', 'border', null, 'var(--we-role-divider)')};`,
  ].join(' ');
  const styles = DIVIDER_STYLES.filter((style) => style !== 'solid').map((style) => {
    const width =
      style === 'double'
        ? ` --we-dividers-width: var(${componentThemeVar('divider', 'borderWidth', 'double')}, 3px);`
        : '';
    return `[${DIVIDERS_ATTR}~='${style}'] { --we-dividers-style: ${style};${width} }`;
  });
  const sides = SIDES.map(
    (side) =>
      `${laterChildren(`[${DIVIDERS_ATTR}~='${side}']`)} { border-${side}: var(--we-dividers-width) var(--we-dividers-style) var(--we-dividers-color) !important; }`,
  );
  return [`${box} { ${look} }`, ...styles, ...sides].join('\n');
}

let installed = false;

/** Put the sheet in the document the first time a box with dividers is drawn. */
export function ensureDividersSheet(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  const sheet = document.createElement('style');
  sheet.dataset.weDividers = '';
  sheet.textContent = dividersSheet();
  document.head.append(sheet);
}
