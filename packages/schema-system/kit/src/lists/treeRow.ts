import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { iconDisc } from '../layout/iconDisc.ts';
import type { Content } from '../types.ts';
import { defaultMark, type RowAction, rowActions } from './pickerRow.ts';

export interface TreeRowOptions {
  /** What the row stands for, as the tree reports it when chosen. */
  value: SchemaProp;
  label: Content;
  /** A Phosphor glyph before the label. Ignored when `avatar` is given. */
  icon?: SchemaProp;
  /** The glyph's colour, a colour token: a kind's colour on a row that stands for a record. Faint by default. */
  iconColor?: SchemaProp;
  /**
   * The glyph on a tinted tile, as its ground — a kind's tint (`kindDisc`), where a row stands for a
   * record and the tree lists several kinds. The glyph then takes `iconColor` at full strength.
   */
  iconDisc?: SchemaProp;
  /** A face before the label instead of a glyph — a person, a space. `hash` seeds its colour. */
  avatar?: { src: SchemaProp; name: SchemaProp; hash: SchemaProp };
  /** Something small after the label: a count, a "Live" tag. */
  badge?: SchemaNode;
  /**
   * A heading over the rows that follow rather than a row: quiet text, no hover, no pointer, less
   * height, never chosen or focused (`we-tree-item`'s `heading`). Give it no caret, actions or badge.
   */
  heading?: boolean;
  /**
   * Rows under this one, drawn while it is open. Each is a `treeRow` with `nested`, or an `$each` or
   * `$if` producing them. Present means the row has a caret.
   */
  children?: SchemaNode[];
  /**
   * A row that points at another row rather than being it: its glyph and label are drawn faint. Give
   * it no children, so it has no caret.
   */
  dim?: boolean;
  /** What a pointer resting on the row says, as the browser's own tip. */
  hint?: SchemaProp;
  /** This row sits under another — it goes in its parent's `children` slot. */
  nested?: boolean;
  /** Whether the rows under it are showing. Held by the caller; see `onOpenChange`. */
  open?: SchemaProp;
  /** Asked when somebody opens or closes it: `event.detail.open` is what they asked for. */
  onOpenChange?: SchemaProp;
  /** A caret before any rows under it have loaded — for rows whose children are read on opening. */
  expandable?: SchemaProp;
  /**
   * The row is a switch: whether it is on. Drawn as the selected row is, and announced as checked, apart
   * from the tree's one selected row — so several rows can be on at once (`we-tree-item`'s `pressed`).
   */
  pressed?: SchemaProp;
  /** Truthy when this is the space's default — the star a picker's row shows. */
  isDefault?: SchemaProp;
  /** Things to do to what the row stands for, after its label — as a picker's row offers them. */
  actions?: RowAction[];
  /**
   * The row is an item of a `we-sortable`: its glyph and label are the grab area (`data-we-handle`), so
   * a press there drags it and the row's own keys (Enter, Space) stay the tree's, never a pickup. The
   * caller wraps the row in the sortable's item box.
   */
  grab?: boolean;
}

/**
 * One row of a `we-tree`: its glyph or face, its label and a badge, and the rows under it.
 *
 * The primitive owns the behaviour — the keyboard, the caret, focus and the ARIA tree — and this owns
 * the arrangement inside a row, which every tree draws the same way. Rows under it go in the item's
 * `children` slot, which each says for itself with `nested` — a slot is an attribute of the element,
 * so a row an `$each` draws has to carry it. A caller reading them lazily puts its query inside an
 * `$if` on the same `open`, so nothing is read for a row nobody has opened.
 */
/**
 * How wide the lead `treeRow` draws is — its 24px glyph or face. A tree of these rows passes it as
 * `we-tree`'s `lead`, so with the caret at the end its levels indent by it and its guides fall at its
 * centre.
 */
export const TREE_LEAD = '24px';

/** The room between the things a row holds, which a theme sets for every tree as `components.tree-item.gap`. */
const ROW_CONTENT_GAP = 'var(--we-theme-tree-item-gap, var(--we-space-200))';

export function treeRow(opts: TreeRowOptions): SchemaNode {
  const lead: SchemaNode[] = opts.avatar
    ? [
        {
          type: 'we-avatar',
          props: { size: 'xs', image: opts.avatar.src, initials: opts.avatar.name, hash: opts.avatar.hash },
        },
      ]
    : opts.icon && opts.iconDisc !== undefined
      ? [
          iconDisc({
            icon: opts.icon,
            bg: opts.iconDisc,
            color: opts.iconColor ?? 'text-muted',
            size: TREE_LEAD,
            r: '30%',
            iconSize: 'xs',
          }),
        ]
      : opts.icon
        ? [
            // Sized and coloured by the tree (its theme's iconSize, icon and selected.icon), unless the caller colours it.
            {
              type: 'we-icon',
              props: { name: opts.icon, color: opts.iconColor ?? 'var(--we-tree-icon, var(--we-role-text-faint))' },
            },
          ]
        : [];
  const nested = opts.children ?? [];
  // A native box, since `we-sortable` reads the attribute from the DOM and a component's props are properties.
  const grabbed = (content: SchemaNode[]): SchemaNode[] =>
    opts.grab
      ? [
          {
            type: 'div',
            props: {
              'data-we-handle': '',
              style: { display: 'flex', alignItems: 'center', gap: ROW_CONTENT_GAP, flex: '1', minWidth: '0' },
            },
            children: content,
          },
        ]
      : content;
  return {
    type: 'we-tree-item',
    ...(opts.nested ? { slot: 'children' } : {}),
    props: {
      value: opts.value,
      ...(opts.heading ? { heading: true } : {}),
      ...(opts.hint !== undefined ? { title: opts.hint } : {}),
      // What the row is called in words, for type-to-find and a page dragged out of it: a label that is
      // text or an expression, never a node.
      ...(typeof opts.label === 'string' || (opts.label && typeof opts.label === 'object' && '$' in opts.label)
        ? { label: opts.label }
        : {}),
      ...(opts.pressed !== undefined ? { pressed: opts.pressed } : {}),
      ...(opts.open !== undefined ? { open: opts.open } : {}),
      ...(opts.onOpenChange ? { onOpenChange: opts.onOpenChange } : {}),
      ...(opts.expandable !== undefined ? { expandable: opts.expandable } : nested.length ? { expandable: true } : {}),
    },
    children: [
      {
        type: 'Row',
        // Between the glyph, the label and the badge: the theme's for a tree's rows
        // (`components.tree-item.gap`), else the 8px step.
        props: { gap: ROW_CONTENT_GAP, ay: 'center', minWidth: '0', width: '100%' },
        children: [
          ...grabbed([
            ...lead,
            {
              type: 'we-text',
              props: {
                truncate: true,
                flex: '1',
                minWidth: '0',
                ...(opts.heading ? { variant: 'footnote', color: 'text-muted', fontWeight: 'medium' } : {}),
                ...(opts.dim ? { color: 'text-faint' } : {}),
              },
              children: [opts.label],
            },
          ]),
          ...(opts.badge ? [opts.badge] : []),
          ...(opts.isDefault === undefined ? [] : [defaultMark(opts.isDefault)]),
          ...rowActions(opts.actions ?? []),
        ],
      },
      ...nested,
    ],
  };
}
