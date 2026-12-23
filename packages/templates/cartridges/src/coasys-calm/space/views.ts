import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { chosenViewName, slotIcon, SPACE_SUBJECT, viewSlot } from '../../coasys/space/paths.ts';
import { PLACED_VIEWS, viewPair } from '../../coasys/space/tree.ts';
import { col, icon, muted, row, text } from '../parts.ts';

/**
 * The views the space mounts to the app bar.
 *
 * The list is `Space.placedViews`, as the shipping Coasys keeps it in its Space list: ordered, per
 * space, the same for every member, written by `core.placeView` and `core.removePlacedView`. The bar
 * draws one button for each, after DNA (`barViews`, placed by `app.ts`). A button opens its view over
 * the canvas (`mountedView`, placed in the space template):
 *
 * - **As a panel** at the left, beside the canvas (`left=view` in the address, with `mount=<slot>|<view>`).
 * - **As a page** that covers the canvas under the bar. One control in the view's header switches, and the
 *   choice is kept for each view on this device (`viewPages`, persisted), as the call page keeps its panes.
 *
 * The view is drawn by one view slot, whose box changes with the mode, so the view stays mounted and
 * keeps its state when it moves between a panel and a page. The box is a size container, so a view that
 * wants to can lay itself out by the room it has.
 */

/** A view is open over the canvas. */
export const MOUNT_OPEN = "navigation.params.left == 'view'";

/** The row of the open view, `<slot id>|<view id>`. */
const MOUNT = "(navigation.params.mount ?? '')";

/** The slots a mounted view can be drawn by. Plan views (a bundle's boards and lists) draw the space in `plan`. */
export const MOUNT_SLOT = 'plan';

/** Where the choice of page or panel is kept on this device: the rows that open as a page, comma-separated. */
export const VIEW_PAGES_KEY = 'coasys.calm.viewPages';

const IS_PAGE = `${MOUNT} in split(local.viewPages, ',')`;

/** The mode, for a prop: `page` when the view opens as a page. */
const byMode = (page: string, panel: string): SchemaProp => ({ $: `${IS_PAGE} ? ${page} : ${panel}` });

const CAN_ARRANGE = 'spaceSettings.canAdministerCurrentSpace';

/** A row's pair, for the `{ slot, option }` entry named `as`. */
const pairOf = (as: string) => viewPair(as);

/*
  One `$if` with an `else`, not two `$if`s on `open` and `!open`: handlers in a list run one after the other and
  each reads the state as the one before left it, so closing a view made the second condition true and opened it again.
*/
const toggleOpen = (as: string): SchemaProp[] => {
  const open = `${MOUNT_OPEN} && ${MOUNT} == ${pairOf(as)}`;
  return [
    {
      $if: {
        condition: { $: open },
        then: { $invoke: 'navigation.setParam', args: ['left', null] },
        else: [
          { $invoke: 'navigation.setParam', args: [{ $: `'view-' + ${as}.slot.id` }, { $: `${as}.option.id` }] },
          { $invoke: 'navigation.setParam', args: ['mount', { $: pairOf(as) }] },
          { $invoke: 'navigation.setParam', args: ['left', 'view'] },
        ],
      },
    },
  ];
};

/** Where the entry stands in the space's list, from 0. */
const POSITION = (as: string) => `indexOf(spaceSettings.currentSpace.placedViews ?? [], ${pairOf(as)})`;

const place = (as: string, index: string): SchemaProp => ({
  $invoke: 'ops.core.placeView',
  args: [{ $: `{ space: spaceSettings.currentSpace.id, view: ${pairOf(as)}, index: ${index} }` }],
});

const remove = (as: string): SchemaProp => ({
  $invoke: 'ops.core.removePlacedView',
  args: [{ $: `{ space: spaceSettings.currentSpace.id, view: ${pairOf(as)} }` }],
});

/** The menu on a mounted view: where it stands on the bar, and taking it off. */
const arrangeMenu = (as: string, placement: string): SchemaNode => ({
  type: 'DropdownMenu',
  props: {
    placement,
    triggerIcon: 'caret-down',
    triggerVariant: 'ghost',
    triggerTitle: 'Arrange this view on the bar',
    size: 'xs',
    items: {
      $: `[{ id: 'left', label: 'Move left', icon: 'arrow-left', disabled: ${POSITION(as)} < 1 }, { id: 'right', label: 'Move right', icon: 'arrow-right', disabled: ${POSITION(as)} >= count(spaceSettings.currentSpace.placedViews ?? []) - 1 }, { id: 'remove', label: 'Remove from the bar', icon: 'push-pin-slash', tone: 'danger' }]`,
    },
    onSelect: [
      { $if: { condition: { $: "arg.id == 'left'" }, then: place(as, `${POSITION(as)} - 1`) } },
      { $if: { condition: { $: "arg.id == 'right'" }, then: place(as, `${POSITION(as)} + 1`) } },
      {
        $if: {
          condition: { $: "arg.id == 'remove'" },
          then: [
            // A view taken off the bar while it is open goes with it.
            {
              $if: {
                condition: { $: `${MOUNT_OPEN} && ${MOUNT} == ${pairOf(as)}` },
                then: { $invoke: 'navigation.setParam', args: ['left', null] },
              },
            },
            remove(as),
          ],
        },
      },
    ],
  },
});

/** One view's button on the bar: its glyph and name, pressed while it is open, and its menu for whoever runs the space. */
const barButton: SchemaNode = row(
  { gap: '0', flexShrink: 0 },
  {
    type: 'we-button',
    props: {
      variant: 'outline',
      label: { $: 'entry.option.name' },
      pressed: { $: `${MOUNT_OPEN} && ${MOUNT} == ${pairOf('entry')}` },
      onClick: toggleOpen('entry'),
    },
    children: [
      { type: 'we-icon', props: { name: { $: 'entry.option.icon' } } },
      {
        type: '$if',
        props: {
          condition: { $: '!weApp.layout.narrowWindow' },
          then: text({ $: 'entry.option.name' }),
        },
      },
    ],
  },
  { type: '$if', props: { condition: { $: CAN_ARRANGE }, then: arrangeMenu('entry', 'bottom-start') } },
);

/** The space's mounted views as buttons, in order. Placed after DNA on the bar. */
export const barViews: SchemaNode = {
  type: '$each',
  props: { items: { $: PLACED_VIEWS }, as: 'entry' },
  children: [barButton],
};

/** The open view's name and glyph, for its header: the view the slot draws. */
const OPEN_NAME = chosenViewName(MOUNT_SLOT);

const close: SchemaProp = { $invoke: 'navigation.setParam', args: ['left', null] };

/** Switches the open view between a panel and a page, and keeps it for the view on this device. */
const switchMode: SchemaProp = {
  $setLocal: 'viewPages',
  value: {
    $: `${IS_PAGE} ? join(split(local.viewPages, ',').filter(p, p != ${MOUNT}), ',') : join(concat(split(local.viewPages, ','), [${MOUNT}]), ',')`,
  },
};

const header: SchemaNode = row(
  { gap: 'related', width: '100%', px: 'gutter', py: 'item', borderBottom: '1px solid border', flexShrink: 0 },
  { type: 'we-icon', props: { name: { $: slotIcon(MOUNT_SLOT, "'square'") } } },
  text({ $: `${OPEN_NAME} ?? 'View'` }, { variant: 'heading', tag: 'h2', truncate: true, minWidth: '0' }),
  { type: 'Row', props: { flex: '1' } },
  {
    type: 'we-button',
    props: {
      variant: 'ghost',
      size: 'sm',
      label: { $: `${IS_PAGE} ? 'Back to a panel' : 'Open as page'` },
      onClick: switchMode,
    },
    children: [
      { type: 'we-icon', props: { name: { $: `${IS_PAGE} ? 'sidebar-simple' : 'arrows-out-simple'` } } },
      text({ $: `${IS_PAGE} ? 'Back to a panel' : 'Open as page'` }),
    ],
  },
  {
    type: 'we-button',
    props: { variant: 'ghost', square: true, size: 'sm', label: 'Close', onClick: close },
    children: [icon('x')],
  },
);

/** What the slot draws when no view is chosen: it is only reached when the view was taken away. */
const nothingHere: SchemaNode = col(
  { p: 'surface', gap: 'related' },
  text('This view is not available', { fontWeight: 'semibold' }),
  muted('It may have been removed from the space. Take it off the bar from the menu next to its name.'),
);

/**
 * The open view, over the canvas: a panel at the left or a page covering the canvas. One box, so the
 * view keeps its state when the mode changes. Not drawn while no view is open.
 */
export const mountedView: SchemaNode = {
  type: 'Column',
  props: { display: 'contents' },
  $localState: { viewPages: { type: 'string', initial: '', persist: VIEW_PAGES_KEY } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `${MOUNT_OPEN} && split(${MOUNT}, '|')[0] == '${MOUNT_SLOT}'` },
        then: {
          type: 'Column',
          props: {
            position: 'absolute',
            top: byMode("'0'", "'12px'"),
            bottom: byMode("'0'", "'12px'"),
            left: byMode("'0'", "'12px'"),
            right: byMode("'0'", "'auto'"),
            width: byMode("'100%'", "'min(440px, calc(100% - 24px))'"),
            zIndex: byMode('8', '6'),
            bg: byMode("'page'", "'surface'"),
            border: byMode("'none'", "'1px solid border'"),
            r: byMode("'0'", "'surface'"),
            shadow: byMode("'none'", "'lg'"),
            overflow: 'hidden',
            styles: { containerType: 'inline-size', containerName: 'mounted-view' },
          },
          children: [
            header,
            {
              type: 'Column',
              props: { flex: '1', minHeight: '0', overflowY: 'auto' },
              children: [viewSlot(MOUNT_SLOT, 'Plan', { subject: 'space' }, SPACE_SUBJECT, nothingHere)],
            },
          ],
        },
      },
    },
  ],
};

/**
 * A bundle's views, each with "Add to the bar": the list the DNA panel carries. A view already on the
 * bar says so instead. Only for whoever runs the space, since the bar is the same for every member.
 */
const EVERY_VIEW = 'flat(spaceSettings.viewSlots.map(s, s.options.map(o, { slot: s, option: o })))';

export const dnaViews: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${CAN_ARRANGE} && count(weApp.bundles.installed.filter(b, count(b.views) > 0)) > 0` },
    then: col({ gap: 'related' }, text('Views', { variant: 'overline', color: 'text-muted' }), {
      type: '$each',
      props: { items: { $: 'weApp.bundles.installed.filter(b, count(b.views) > 0)' }, as: 'bundle' },
      children: [
        col({ gap: 'tight' }, muted({ $: 'bundle.name' }, { variant: 'footnote' }), {
          type: '$each',
          props: {
            items: { $: `${EVERY_VIEW}.filter(e, e.option.id in bundle.views && e.slot.id == '${MOUNT_SLOT}')` },
            as: 'entry',
          },
          children: [
            row(
              { gap: 'related' },
              { type: 'we-icon', props: { name: { $: 'entry.option.icon' } } },
              text({ $: 'entry.option.name' }, { truncate: true, minWidth: '0' }),
              { type: 'Row', props: { flex: '1' } },
              {
                type: '$if',
                props: {
                  condition: { $: `${POSITION('entry')} >= 0` },
                  then: muted('On the bar', { variant: 'footnote' }),
                  else: {
                    type: 'we-button',
                    props: {
                      size: 'xs',
                      variant: 'soft',
                      label: { $: "'Add ' + entry.option.name + ' to the bar'" },
                      onClick: place('entry', 'count(spaceSettings.currentSpace.placedViews ?? [])'),
                    },
                    children: ['Add to the bar'],
                  },
                },
              },
            ),
          ],
        }),
      ],
    }),
  },
};

/**
 * The bar, as a section of the space's settings: the mounted views in order, each with move and
 * remove, and the views a bundle brings to add. Whoever runs the space arranges it; others read it.
 */
export const barSection: SchemaNode = col(
  { gap: 'peers' },
  muted('The bar shows these views to everyone in the space, in this order.', { variant: 'footnote' }),
  {
    type: '$if',
    props: {
      condition: { $: `count(${PLACED_VIEWS}) == 0` },
      then: muted('No views on the bar yet. Add one from the list below.'),
    },
  },
  {
    type: '$each',
    props: { items: { $: PLACED_VIEWS }, as: 'entry' },
    children: [
      row(
        { gap: 'related', p: '200', bg: 'surface', border: '1px solid border', r: 'item' },
        { type: 'we-icon', props: { name: { $: 'entry.option.icon' } } },
        text({ $: 'entry.option.name' }, { truncate: true, minWidth: '0', flex: '1' }),
        {
          type: '$if',
          props: {
            condition: { $: CAN_ARRANGE },
            then: row(
              { gap: '0' },
              {
                type: 'we-button',
                props: {
                  variant: 'ghost',
                  square: true,
                  size: 'sm',
                  label: 'Move up',
                  disabled: { $: `${POSITION('entry')} < 1` },
                  onClick: place('entry', `${POSITION('entry')} - 1`),
                },
                children: [icon('arrow-up')],
              },
              {
                type: 'we-button',
                props: {
                  variant: 'ghost',
                  square: true,
                  size: 'sm',
                  label: 'Move down',
                  disabled: { $: `${POSITION('entry')} >= count(spaceSettings.currentSpace.placedViews ?? []) - 1` },
                  onClick: place('entry', `${POSITION('entry')} + 1`),
                },
                children: [icon('arrow-down')],
              },
              {
                type: 'we-button',
                props: {
                  variant: 'ghost',
                  square: true,
                  size: 'sm',
                  label: 'Remove from the bar',
                  onClick: remove('entry'),
                },
                children: [icon('x')],
              },
            ),
          },
        },
      ),
    ],
  },
  dnaViews,
);
