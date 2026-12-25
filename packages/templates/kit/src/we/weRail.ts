/**
 * WE's sidebar, drawn one way: every entry a tile, and opening the sidebar only puts each tile's name
 * beside it.
 *
 * The kit's rail parts (`railItem`, `railGroup`) are drawn for a rail that opens into a different
 * thing: labelled rows under group headings that fold. WE's sidebar is the shut rail with names, so
 * an entry that used those parts brought whatever it had not opted out of with it as the sidebar
 * opened — a "Spaces" heading with its caret appeared above the spaces and pushed them down. These
 * parts have no second design to opt out of:
 *
 * - {@link weRailItem}: a tile, its name beside it while the sidebar is open.
 * - {@link weRailGroup}: a plain list of them, with an optional rule above it. No heading, no fold.
 * - {@link weRailAddSpace}: the dashed tiles that create and join a space, under the spaces.
 * - {@link weRailAccount}: the person, a menu behind their own face.
 *
 * The one place an entry is drawn as a labelled row is a phone's open menu, which covers the window
 * and has no tiles to put names beside: there each is the kit's row, as the phone has always drawn it.
 *
 * Valid only inside a `railShell` that is WE's sidebar: they read the rail's `expanded` and `railInset`
 * and the layout's `narrowWindow`.
 */
import { railDivider, railGap, railItem, type RailItemOptions, railTile } from '@we/schema-kit';
import { expr, type SchemaNode, type SchemaProp } from '@we/schema-shared';

import {
  accountFace,
  accountMenu,
  chosen,
  guestLogoutQuestion,
  type RailAccountOptions,
  type RailRowOptions,
} from './accountRail.ts';

/** The open sidebar on a phone: a menu over the window, drawn as labelled rows. */
const PHONE_MENU = 'local.expanded && weApp.layout.narrowWindow';

/**
 * The shut rail's column, a row's inset either side of a face (`railInset` is the rail's, the face 2rem):
 * a tile stands centred in this whether or not the sidebar is open, so it does not move as it opens.
 */
const TILE_COLUMN = { $: "'calc(2 * (' + local.railInset + ') + 2rem)'" };

/**
 * The column a face stands in beside its name, the face centred in it. Shut, the rail's column. Open,
 * the face is a list's 32px and the column narrows round it, so the name follows a row's gap after
 * the face rather than a whole inset further on.
 */
const FACE_COLUMN = {
  width: {
    $: "local.expanded ? 'calc(' + local.railInset + ' + 2rem)' : 'calc(2 * (' + local.railInset + ') + 2rem)'",
  },
  ax: 'center',
};

/** Whether a label can also be a tooltip's words: a string, or an expression that reads one. */
const isName = (label: RailItemOptions['label']): label is string | { $: string } =>
  typeof label === 'string' || (typeof label === 'object' && label !== null && '$' in label && !('type' in label));

/** What the name beside a tile needs: the words, the tile's own press, and the row's own control. */
interface Named {
  label: RailItemOptions['label'];
  active?: SchemaProp;
  onClick?: SchemaProp;
  disabled?: SchemaProp;
  action?: RailItemOptions['action'];
  /**
   * Whether the open sidebar fills the row under the pointer. Off for the dashed ways to a new space,
   * whose faint outline and glyph would be lost on the fill; their tiles answer the pointer themselves.
   */
  fill?: boolean;
}

/**
 * The row's own control at its end while the sidebar is open (a space's settings): a faint square,
 * there while the pointer or the keyboard is on the row. Shut, the tile carries it as a corner badge.
 * It takes no room until then, so a long name runs to the row's end at rest and gives way to the
 * cog only on the row under the pointer. The keyboard on the row's name lights the group as the
 * pointer does, so the cog is there to tab to next.
 */
function endAction(action: NonNullable<RailItemOptions['action']>): SchemaNode {
  // Open only, as the name beside it is; inside, the part the row's hover shows.
  return {
    type: 'Row',
    props: { display: { $: "local.expanded ? 'flex' : 'none'" }, flexShrink: '0' },
    children: [
      {
        type: 'Row',
        props: { display: 'none', pr: '150', groupHoverProps: { display: 'flex' } },
        children: [
          {
            type: 'we-tooltip',
            props: { content: action.label, placement: 'right' },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: 'bare',
                  size: 'sm',
                  square: true,
                  r: 'item',
                  ax: 'center',
                  ay: 'center',
                  bg: 'surface',
                  color: 'text-muted',
                  border: '1px solid border',
                  hoverProps: { color: 'text', borderColor: 'border-strong' },
                  label: action.label,
                  onClick: action.onClick,
                },
                children: [{ type: 'we-icon', props: { name: action.icon, size: '300' } }],
              },
            ],
          },
        ],
      },
    ],
  };
}

/**
 * A tile in the shut rail's column, and its name beside it while the sidebar is open. The name
 * presses what the tile presses, so the whole width answers as one entry: the row is the tile's hover
 * group, so the pointer on the name brings the tile up as the pointer on the tile does, and open, the
 * row takes the hover fill.
 */
function besideName(tile: SchemaNode, named: Named): SchemaNode {
  return {
    type: 'Row',
    props: {
      width: '100%',
      ay: 'center',
      gap: 'related',
      minWidth: '0',
      // The open sidebar's rows, as the sidebar's design rounds them: rounder than a list item's.
      r: '450',
      /*
        Open, a list's row: a little taller than its 32px face, so the fill under the pointer stands
        clear of it, and pulled in a little, so the rows sit closer than the shut rail's tiles. Shut,
        the row is the tile and nothing moves.
      */
      py: { $: "local.expanded ? '150' : '0'" },
      my: { $: "local.expanded ? '-50' : '0'" },
      hoverGroup: true,
      transition: 'background-color 150',
      ...(named.fill !== false && { hoverProps: { $: "local.expanded ? { bg: 'item-hover' } : {}" } }),
    },
    children: [
      { type: 'Row', props: { ...FACE_COLUMN, flexShrink: '0' }, children: [tile] },
      {
        type: 'we-button',
        props: {
          variant: 'bare',
          // Shut, the rail is a column of tiles with no room for words.
          display: { $: "local.expanded ? 'flex' : 'none'" },
          flex: '1',
          minWidth: '0',
          alignSelf: 'stretch',
          px: '0',
          ax: 'start',
          color: expr`(${named.active ?? false}) ? 'text' : 'text-muted'`,
          hoverProps: { color: 'text' },
          ...(named.disabled !== undefined && { disabled: named.disabled }),
          ...(named.onClick !== undefined && { onClick: named.onClick }),
        },
        children: [{ type: 'we-text', props: { truncate: true, fontSize: '200' }, children: [named.label] }],
      },
      ...(named.action ? [endAction(named.action)] : []),
    ],
  };
}

/**
 * The entry as a phone's open menu draws it, and as everywhere else does. `display` rather than an
 * `$if`, so neither copy loses what it holds as the sidebar opens and shuts.
 */
function onePerLayout(phoneRow: SchemaNode, tiled: SchemaNode): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%' },
    children: [
      {
        type: 'Column',
        props: { width: '100%', display: { $: `(${PHONE_MENU}) ? 'flex' : 'none'` } },
        children: [phoneRow],
      },
      {
        type: 'Column',
        props: { width: '100%', display: { $: `(${PHONE_MENU}) ? 'none' : 'flex'` } },
        children: [tiled],
      },
    ],
  };
}

export interface WeRailItemOptions extends Omit<RailItemOptions, 'face'> {
  /**
   * A quick look at where the entry goes, opened beside it while the pointer rests on it or the
   * keyboard is on it (`we-popover`'s `hover` trigger); a press still goes there. `key` names the
   * look (`data-quick-look`). The tile then has no tooltip, since the look is headed with its name.
   */
  look?: { key: string; content: SchemaNode };
}

/**
 * One entry of WE's sidebar: a tile, named by its tooltip while the sidebar is shut and by its name
 * beside it while open. `tooltip` defaults to the label.
 */
export function weRailItem(opts: WeRailItemOptions): SchemaNode {
  const { menu, id, look, ...item } = opts;
  const tooltip = item.tooltip ?? (isName(item.label) ? item.label : undefined);
  const phoneRow = railItem({ ...item, ...(tooltip !== undefined && { tooltip }) });
  // The row round it is the hover group, and open, the row's end carries the action instead of the tile's corner.
  // Named by its tooltip only while shut: open, its name is already beside it, and a bubble would cover it.
  const tileTooltip = look || tooltip === undefined ? undefined : expr`local.expanded ? '' : ${tooltip}`;
  const tile = railTile(
    { ...item, tooltip: tileTooltip },
    { hoverGroup: false, badgeWhen: { $: '!local.expanded' }, compact: { $: 'local.expanded' } },
  );
  const named = besideName(tile, item);
  const tiled: SchemaNode = look
    ? {
        type: 'we-popover',
        props: { placement: 'right-start', trigger: 'hover', 'data-quick-look': look.key },
        children: [
          { ...named, slot: 'trigger' },
          { type: 'div', slot: 'content', children: [look.content] },
        ],
      }
    : named;
  const drawn = onePerLayout(phoneRow, tiled);
  /*
    A context menu round the entry, both copies of it: a right-click, a long press, Shift+F10 or the
    menu key, while a press still goes where the entry goes.
  */
  const menued: SchemaNode = menu
    ? {
        type: 'DropdownMenu',
        props: {
          trigger: 'context',
          placement: menu.placement ?? 'right-start',
          // The rail's own scale: a md item's 32px glyph stands larger than the tile it was opened on.
          itemSize: 'sm',
          items: menu.items,
          onSelect: menu.onSelect,
          ...(menu.heading !== undefined && { heading: menu.heading }),
        },
        children: [drawn],
      }
    : drawn;
  // The reorder id outermost, on a native div: `we-sortable` reads its items' ids there (see `railItem`).
  return id !== undefined
    ? { type: 'div', props: { 'data-we-id': id, style: { width: '100%' } }, children: [menued] }
    : menued;
}

export interface WeRailGroupOptions {
  /** Which group this is, so it keeps its place if the sidebar's groups are reordered. */
  key: string;
  /** Its entries, `weRailItem`s. Each needs an `id` when `reorderable`. */
  children: SchemaNode[];
  /** A short rule above the group, under the tiles' column, open or shut: where the group before it ends. */
  rule?: boolean;
  /** Drag-to-reorder, reported to `onReorder` as the ids in their new order (`arg.detail`). */
  reorderable?: boolean;
  onReorder?: SchemaProp;
  /** Entries after the group's own that are never part of its reorder: the ways to a new space. */
  after?: SchemaNode[];
  /** Between entries: the rail's own gap, a space step. */
  gap: string;
}

/** A list of entries in WE's sidebar. No heading and no fold: the tiles say what they are. */
export function weRailGroup(opts: WeRailGroupOptions): SchemaNode {
  // The theme's gap between a rail's tiles where it sets one (`components.rail.gap`).
  const gap = railGap(opts.gap);
  const items: SchemaNode = opts.reorderable
    ? {
        type: 'we-sortable',
        props: {
          direction: 'vertical',
          // A length: the sortable is a primitive, and takes no step.
          gap,
          width: '100%',
          ...(opts.onReorder !== undefined && { onReorder: opts.onReorder }),
        },
        children: opts.children,
      }
    : { type: 'Column', props: { width: '100%', gap }, children: opts.children };
  return {
    type: 'Column',
    key: opts.key,
    props: { width: '100%', gap },
    children: [
      ...(opts.rule
        ? [{ type: 'Row', props: { width: TILE_COLUMN, flexShrink: '0' }, children: [railDivider()] }]
        : []),
      items,
      ...(opts.after ?? []),
    ],
  };
}

/**
 * The ways to a new space, under the spaces: a dashed tile for each, so neither reads as another
 * space. Two tiles rather than one opening a menu of the two, which cost every new space a second
 * click to choose between things there was room to show. Each keyed, so a space's assistant can
 * point at it.
 */
export function weRailAddSpace(opts: RailRowOptions = {}): SchemaNode[] {
  const way = (key: string, icon: string, label: string, action: SchemaProp): SchemaNode => {
    const onClick = chosen(opts.onChoose, action);
    const tile: SchemaNode = {
      type: 'we-tooltip',
      // Named by its tooltip only while shut: open, the name is beside it.
      props: { content: expr`local.expanded ? '' : ${label}`, placement: 'right' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            label,
            // A tile's side and corner, as every other tile in the rail: a list's 32px while open.
            width: { $: "local.expanded ? '2rem' : '2.625rem'" },
            height: { $: "local.expanded ? '2rem' : '2.625rem'" },
            p: '0',
            r: 'tile',
            ax: 'center',
            ay: 'center',
            border: '1px dashed border',
            color: 'text-faint',
            hoverProps: { color: 'text', border: '1px dashed border-strong' },
            onClick,
          },
          children: [{ type: 'we-icon', props: { name: icon, size: '450' } }],
        },
      ],
    };
    return {
      ...onePerLayout(railItem({ icon, label, onClick }), besideName(tile, { label, onClick, fill: false })),
      key,
    };
  };
  return [
    way('create-space', 'plus', 'Create a space', { $invoke: 'shell.openCreateSpace' }),
    way('join-space', 'link', 'Join a space', { $invoke: 'shell.openJoinSpace' }),
  ];
}

/**
 * The person at the foot of WE's sidebar: their face, round where the places above are square, their
 * name beside it while open, and the menu behind it (`accountMenu`), with the question a guest is
 * asked before logging out.
 *
 * One button, face and name together, rather than a tile and a name each pressing the same thing as
 * every other entry is: a menu's trigger has to be one control, or the menu wraps it in a button of
 * its own and the face's button ends up inside another. A menu round each copy, for the same reason.
 */
export function weRailAccount(opts: RailAccountOptions = {}): SchemaNode[] {
  const name = { $: 'identity.ownProfile.name' };
  const active = { $: "shell.activeView == 'profile'" };
  const person = accountFace(opts.present);
  // No tooltip on the phone's row: a phone has no hover, and one would make the trigger more than a button.
  const phoneRow = railItem({ avatar: person, label: name, active });
  const face: SchemaNode = {
    type: 'Column',
    props: { position: 'relative', flex: '0 0 auto' },
    children: [
      {
        type: 'we-avatar',
        /*
          38px: a circle lines up with the 42px rounded squares above it, having no corners to fill.
          Open, a list's 32px, as the faces above it are.
        */
        props: {
          image: person.src,
          initials: person.name,
          hash: person.hash,
          size: { $: "local.expanded ? '800' : '950'" },
          shape: 'circle',
        },
      },
      ...(opts.present !== undefined
        ? [
            {
              type: '$if',
              props: {
                condition: opts.present,
                // Their availability: a green dot on the face's corner, ringed in the rail's colour.
                then: {
                  type: 'Column',
                  props: {
                    position: 'absolute',
                    right: '-1px',
                    bottom: '-1px',
                    width: '11px',
                    height: '11px',
                    r: 'pill',
                    bg: 'success',
                    ring: '0 0 0 2px var(--we-role-chrome)',
                    pointerEvents: 'none',
                  },
                },
              },
            },
          ]
        : []),
    ],
  };
  const button: SchemaNode = {
    type: 'we-button',
    props: {
      variant: 'bare',
      label: name,
      width: '100%',
      p: '0',
      // Open, a row as the entries above it are: the same height round its face, and the same fill.
      py: { $: "local.expanded ? '150' : '0'" },
      my: { $: "local.expanded ? '-50' : '0'" },
      r: '450',
      ax: 'start',
      color: expr`(${active}) ? 'text' : 'text-muted'`,
      hoverProps: { $: "local.expanded ? { color: 'text', bg: 'item-hover' } : { color: 'text' }" },
    },
    // Laid out as every other entry is (`besideName`), so the name starts where theirs do.
    children: [
      {
        type: 'Row',
        props: { width: '100%', ay: 'center', gap: 'related', minWidth: '0' },
        children: [
          { type: 'Row', props: { ...FACE_COLUMN, flexShrink: '0' }, children: [face] },
          {
            type: 'we-text',
            props: { display: { $: "local.expanded ? 'block' : 'none'" }, truncate: true, fontSize: '200' },
            children: [name],
          },
        ],
      },
    ],
  };
  // The tooltip round the menu rather than in it, where it would make the trigger more than a button.
  const tiled: SchemaNode = {
    type: 'we-tooltip',
    // Named by its tooltip only while shut: open, the name is beside it.
    props: { content: expr`local.expanded ? '' : ${name}`, placement: 'right' },
    children: [accountMenu(opts, button)],
  };
  return [onePerLayout(accountMenu(opts, phoneRow), tiled), guestLogoutQuestion];
}
