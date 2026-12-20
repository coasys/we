import type { SchemaNode } from '@we/schema-shared';
import { sectionLabel } from '@we/template-kit';

import { onSpace } from './onSpace.ts';

/**
 * Which sections a space has, and which of them this agent bothers to see.
 *
 * Deliberately shaped like the Modules card beside it, down to the two switches per row and the
 * "For me" / "For everyone" captions — because it is the same question one tier up, and a page that
 * asked it twice in two different shapes would make the reader learn both. What differs is what
 * the answers mean: a module the community turns off is a capability nobody here runs, a section it
 * turns off is a page nobody here can navigate to.
 *
 * ## Why both answers on one row
 *
 * "The community removed this section" and "you hid it for yourself" are different situations with
 * different remedies, and one switch cannot tell them apart — it would sit in the "off" position for
 * two reasons and offer the same, wrong, fix for both. Side by side, the row says which.
 *
 * ## Why reordering lives here rather than in the nav
 *
 * Drag-to-reorder in the nav strip itself would be more direct, and wrong: the nav is what every
 * member sees, so a drag there is a community-wide change made by a gesture that reads as a personal
 * one. Here it sits under the heading that says who it affects, next to the switch that says the
 * same.
 */

/**
 * Why a section is not showing, when a switch alone would not say.
 *
 * One case only, and it is the one the layout cannot state for itself: a section the space *has*
 * that this agent has hidden. Its row sits above the divider with every other section the space has,
 * so without a word it reads as a section that should be in the nav and is not.
 *
 * The other case needs nothing — a section the space does not have is under a heading that says so.
 */
const viewStatus: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'view.enabled && !view.visible' },
    then: {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: ['In this space, but hidden for you.'],
    },
  },
};

const viewRow: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', ax: 'between', gap: 'peers', py: 'item' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center' },
      children: [
        {
          type: '$if',
          props: {
            // Only meaningful where a drag would change something everyone sees.
            condition: { $: 'space.canAdminister' },
            then: {
              /*
                A native carrier for `data-we-handle`, with a focusable control inside.

                Two reasons it is not just an icon. `we-sortable` reads the attribute from the DOM,
                and a web component's props are assigned as properties — so the attribute on a
                `we-icon` would silently never exist. And without any handle at all the whole row is
                the grab area, which is wrong here: the row ends in two switches, so a press meant
                for one of them would start a drag, and a Space keypress would pick the row up
                rather than toggle.

                The button is what keeps the keyboard path open — Space on a focused handle picks
                the row up, exactly as it does on a plain item.
              */
              type: 'div',
              props: { 'data-we-handle': '', style: { display: 'flex', cursor: 'grab' } },
              children: [
                {
                  type: 'we-tooltip',
                  props: { content: 'Reorder' },
                  children: [
                    {
                      type: 'we-button',
                      props: {
                        label: 'Reorder',
                        variant: 'bare',
                        /*
                      Stated on the button, not only on the carrier around it.

                      `we-button` carries `cursor: 'pointer'` in its default props, and the pointer
                      is over the button — so the carrier's `grab` was being answered by the hand
                      the button asks for. An explicit prop beats a default.

                      `:active` is exactly the span of a grab: held down is held on to. This is the
                      same grab → grabbing pair `we-move-handle` gives the panels, said in DS props
                      because this grip is a button rather than that primitive — `we-move-handle`
                      reports pointer movement of its own, which is a second claim on a press that
                      `we-sortable` is already handling.
                    */
                        cursor: 'grab',
                        activeProps: { cursor: 'grabbing' },
                      },
                      children: [{ type: 'we-icon', props: { name: 'dots-six-vertical', color: 'text-faint' } }],
                    },
                  ],
                },
              ],
            },
          },
        },
        { type: 'we-icon', props: { name: { $: 'view.icon' }, size: '500' } },
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'view.name' }] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [{ $: 'view.description' }],
            },
            viewStatus,
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: 'group', ay: 'center' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight', ax: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: ['For me'] },
            {
              type: 'we-switch',
              props: {
                size: 'sm',
                checked: { $: 'view.visible' },
                // Nothing to show yourself while the space does not have the section, so the control
                // cannot do what it appears to.
                disabled: { $: '!view.enabled' },
                // Bare `$event.detail`: an operator object around it resolves at render time, before
                // the event exists. Same trap as the module switches.
                onChange: {
                  $invoke: 'spaceSettings.setViewVisible',
                  args: [{ $: 'view.id' }, { $: 'event.detail' }, { $: 'space.id' }],
                },
              },
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: 'tight', ax: 'center' },
          children: [
            { type: 'we-text', props: { variant: 'footnote', color: 'text-faint' }, children: ['For everyone'] },
            {
              type: 'we-switch',
              props: {
                size: 'sm',
                checked: { $: 'view.enabled' },
                disabled: { $: '!space.canAdminister' },
                onChange: onSpace('setViewEnabled', 'view: view.id, on: event.detail'),
              },
            },
          ],
        },
      ],
    },
  ],
};

/**
 * The draggable carrier.
 *
 * A native `div` rather than a component, because `we-sortable` reads a DOM *attribute* and the
 * renderer assigns a web component's props as properties — so `data-we-id` on anything else would
 * silently never exist. The explicit width matters too: this div is the box the drag geometry
 * measures.
 */
const draggableRow: SchemaNode = {
  type: 'div',
  props: { 'data-we-id': { $: 'view.id' }, style: { width: '100%' } },
  children: [viewRow],
};

/**
 * What to say when the space's interface has no sections at all.
 *
 * A shell with a route table of its own — any of the showcase templates — is a legitimate design,
 * not an omission: a Discord-shaped space has channels, not sections. Saying so beats showing
 * switches that write a setting nothing reads, which would teach the reader something false about
 * the space.
 */
const noViewsNotice: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    { type: 'we-text', props: { variant: 'label' }, children: ['Views'] },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-faint' },
      children: [
        'The template this space uses arranges its own pages rather than drawing from a list of views, so there is nothing to configure here.',
      ],
    },
  ],
};

const viewsCard: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Views'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-faint' },
          children: [
            {
              $: "space.canAdminister ? 'The pages this space has, in the order they appear. Drag to reorder. Only the right-hand switch affects other members.' : 'The pages this space has. You can hide any of them for yourself; changing what everyone sees needs someone who administers the space.'",
            },
          ],
        },
      ],
    },
    {
      /*
        Only the sections the space *has* go in the drag zone.

        A section it does not have has no position, so there is nothing for a drag to mean. Leaving
        them in was not merely untidy: the zone reports every id it holds, so one drag handed the
        disabled ones back as though they were part of the order — and writing that turned every one
        of them on.
      */
      type: 'we-sortable',
      props: {
        // Locked for a member who may not administer the space: the rows stay readable and their
        // "For me" switch still works, but the order is not theirs to change.
        locked: { $: '!space.canAdminister' },
        // `$arg.detail` is where we-sortable puts the reordered ids. The event is `reorder`, which
        // Solid reaches from `onReorder` by lowercasing.
        onReorder: onSpace('reorderViews', 'order: arg.detail'),
      },
      children: [
        {
          type: '$each',
          props: { items: { $: 'filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: true })' }, as: 'view' },
          children: [draggableRow],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: false }))' },
        then: {
          type: 'Column',
          props: {
            gap: 'related',
            /* pinned: no family: space under a divider */ pt: '300',
            mt: '200',
            borderTop: '1px solid border',
          },
          children: [
            sectionLabel({ label: 'Not in this space' }),
            {
              type: '$each',
              props: {
                items: { $: 'filter(weApp.spaces.spaceFeatures[space.id].views, { enabled: false })' },
                as: 'view',
              },
              children: [viewRow],
            },
          ],
        },
      },
    },
  ],
};

/** The slots with a view to choose from, `s` each, for the space on screen. */
export const CHOOSABLE_SLOTS = 'spaceSettings.viewSlots.filter(s, count(s.options) > 0)';

/** Which view the slot `slot` shows here, for everyone. The panel's fold draws it too. */
export const slotSelect: SchemaNode = {
  type: 'we-select',
  props: {
    size: 'sm',
    disabled: { $: '!space.canAdminister' },
    value: { $: 'slot.chosen' },
    options: {
      $: "concat([{ label: 'The template’s own', value: '' }], slot.options.map(o, { label: o.name, value: o.id }))",
    },
    onChange: onSpace('setSlotView', 'slot: slot.id, view: event.detail'),
  },
};

const slotRow: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', ax: 'between', gap: 'peers', py: 'item' },
  children: [{ type: 'we-text', children: [{ $: 'slot.label' }] }, slotSelect],
};

/**
 * Which view each of the space template's view slots shows here, for everyone.
 *
 * A slot is a place the space template draws one view — the page for a flow, a person, the canvas —
 * and other views can take it (see `viewSlots.ts` in the schema system). The template has its own
 * default; a community can choose another. A reader can also choose one for themselves from the
 * slot's switcher, which changes nothing for anybody else, so this list says it is for everyone.
 *
 * Listed only for the space on screen: the slots are its template's, and another space may be drawn
 * by another. Only slots with a view to choose from are listed.
 */
const slotsCard: SchemaNode = {
  type: '$if',
  props: {
    condition: {
      $: `space.id == weApp.spaces.currentDataset.id && count(${CHOOSABLE_SLOTS})`,
    },
    then: {
      type: 'Column',
      props: { gap: 'related', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            { type: 'we-text', props: { variant: 'label' }, children: ['Default views'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                {
                  $: "space.canAdminister ? 'What each part of this space shows for everyone. Anyone can still switch a part to another view for themselves.' : 'What each part of this space shows for everyone. Changing it needs someone who administers the space.'",
                },
              ],
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: CHOOSABLE_SLOTS }, as: 'slot' },
          children: [slotRow],
        },
      ],
    },
  },
};

export const spaceViewsSection: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.spaces.spaceFeatures[space.id].usesViews' },
        then: viewsCard,
        // A template with slots and no list of views has something to configure — the card below.
        else: {
          type: '$if',
          props: { condition: { $: '!count(spaceSettings.viewSlots)' }, then: noViewsNotice },
        },
      },
    },
    slotsCard,
  ],
};
