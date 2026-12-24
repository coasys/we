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
 * theme's `components.divider.variants.double.borderWidth` says otherwise. Any other word is a divider
 * variant the theme names for itself (`components.divider.variants.strong`), drawn with that
 * variant's `border`, `borderWidth` and `borderStyle` as a `we-divider variant: 'strong'` is, and a
 * style word reads its own variant's keys the same way. The rule takes the place of the child's own
 * border on that side.
 */
import { componentChain, componentThemeVar } from '@we/tokens';

import { BOXLESS_ATTR } from './boxless';

/** What `dividers` may be: on, the style of the line, or a divider variant the theme names. */
export type Dividers = boolean | DividerStyle | (string & {});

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
  return typeof dividers === 'string' && isStyle(dividers) ? `${side} ${dividers}` : side;
}

const isStyle = (word: string): word is DividerStyle => (DIVIDER_STYLES as readonly string[]).includes(word);

/**
 * The line's look for a divider variant the theme names (`'strong'`), as variables set on the box:
 * the variant's keys, then the divider's, then solid at 1px in the divider role, as a `we-divider`
 * with that variant draws. A variant's name has no attribute a static sheet could select on, so it
 * is set on the box itself, where it wins over the sheet's look. Undefined for `true`, a style word
 * (the sheet draws those) and none.
 */
export function dividersStyle(dividers: Dividers | undefined): Record<string, string> | undefined {
  if (typeof dividers !== 'string' || dividers === '' || isStyle(dividers)) return undefined;
  return {
    '--we-dividers-width': componentChain('divider', 'borderWidth', dividers, '1px'),
    '--we-dividers-style': componentChain('divider', 'borderStyle', dividers, 'solid'),
    '--we-dividers-color': componentChain('divider', 'border', dividers, 'var(--we-role-divider)'),
  };
}

/** A wrapper that draws no box: the template renderer puts one around each node it draws. */
const CONTENTS = `[${BOXLESS_ATTR}]`;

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
  // A style word is a variant too, and reads its own keys ahead of the divider's, as `we-divider`'s
  // variant of that name does: `variants.dashed.border` colours a box's dashed rules.
  const styles = DIVIDER_STYLES.filter((style) => style !== 'solid').map((style) => {
    // The word is the style unless its variant restates it. A double's width is its variant's or 3px,
    // the least that shows two lines, not the divider's single line.
    const own = (key: string, fallback: string) => `var(${componentThemeVar('divider', key, style)}, ${fallback})`;
    const decls = [
      `--we-dividers-width: ${style === 'double' ? own('borderWidth', '3px') : componentChain('divider', 'borderWidth', style, '1px')};`,
      `--we-dividers-style: ${own('borderStyle', style)};`,
      `--we-dividers-color: ${componentChain('divider', 'border', style, 'var(--we-role-divider)')};`,
    ];
    return `[${DIVIDERS_ATTR}~='${style}'] { ${decls.join(' ')} }`;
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
