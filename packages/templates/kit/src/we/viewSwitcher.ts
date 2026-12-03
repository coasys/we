/**
 * viewSwitcher — the way a reader switches one view slot to another view, for themselves.
 *
 * A view slot (`$viewSlot`) is a place a space template draws one view, and which other views can
 * take (see `viewSlots.ts` in the schema system). This is its switcher: a menu of the views that fit
 * the slot — the template's own first — with the one showing ticked. Choosing one writes the reader's
 * choice into the address (`view-<slot>`), so a link opens the same view and nobody else's default
 * changes; choosing the template's own takes the choice out again. Making a view the default for
 * everyone is in the space's settings, under Views.
 *
 * Drawn only while the slot has a view to switch to, so a space with none installed shows nothing
 * new. Put it beside the slot, not in it: a view the slot shows instead of the template's would take
 * its switcher with it.
 */
import type { SchemaNode } from '@we/schema-shared';

/** The slot, as `spaceStore.viewSlots` lists it. */
const SLOT = (slot: string) => `find(spaceStore.viewSlots, { id: '${slot}' })`;

/** What the reader has chosen for the slot, or '' for whatever the space shows. */
const CHOSEN = (slot: string) => `navigation.params['view-${slot}'] ?? ''`;

export function viewSwitcher(slot: string): SchemaNode {
  const options = `${SLOT(slot)}.options`;
  // What shows when the reader has chosen nothing: the community's choice, else the template's.
  const showing = `(${CHOSEN(slot)}) != '' ? (${CHOSEN(slot)}) : (${SLOT(slot)}.chosen ?? '')`;
  return {
    type: '$if',
    props: {
      condition: { $: `count(${options}) > 0` },
      then: {
        type: 'DropdownMenu',
        props: {
          triggerIcon: 'squares-four',
          triggerVariant: 'ghost',
          triggerTitle: { $: `'Show ' + ${SLOT(slot)}.label + ' as…'` },
          size: 'sm',
          itemSize: 'sm',
          placement: 'bottom-end',
          items: {
            $: `concat([{ type: 'toggle', id: '', label: 'The space’s default', checked: (${showing}) == '' }], ${options}.map(o, { type: 'toggle', id: o.id, label: o.name, icon: o.icon, checked: o.id == (${showing}) }))`,
          },
          onSelect: { $invoke: 'navigation.setParam', args: [`view-${slot}`, { $: 'arg.id ? arg.id : null' }] },
        },
      },
    },
  };
}
