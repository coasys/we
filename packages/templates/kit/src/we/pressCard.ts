import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * A card the reader presses to choose it. Selected, as everywhere: the accent ring and the theme's
 * glow. Its corner comes from the theme's surface family.
 *
 * `selected` is an expression; pass `'false'` for a card that only acts and is never held chosen.
 */
export const pressCard = (
  selected: string,
  onClick: SchemaProp,
  children: SchemaNode[],
  props: Record<string, SchemaProp> = {},
): SchemaNode => ({
  type: 'Column',
  props: {
    role: 'button',
    tabindex: 0,
    'aria-pressed': { $: `(${selected}) ? 'true' : 'false'` },
    cursor: 'pointer',
    minWidth: '0',
    r: 'surface',
    bg: 'surface',
    border: { $: `(${selected}) ? '1px solid accent' : '1px solid border'` },
    shadow: { $: `(${selected}) ? 'glow' : 'none'` },
    hoverProps: { borderColor: { $: `(${selected}) ? 'accent' : 'border-hover'` } },
    transition: 'border-color 150, box-shadow 150',
    onClick,
    ...props,
  },
  children,
});
