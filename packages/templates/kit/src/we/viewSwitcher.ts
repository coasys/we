/**
 * viewSwitcher — the way a reader switches one view slot to another view, or makes a new one.
 *
 * A view slot (`$viewSlot`) is a place a space template draws one view, and which other views can
 * take (see `viewSlots.ts` in the schema system). This is its switcher: a menu of the views that fit
 * the slot — the space's default first — with the one showing marked, and at its foot a way to make a
 * new view for it. Choosing a view writes the reader's choice into the address (`view-<slot>`), so a
 * link opens the same view and nobody else's default changes; choosing the default takes the choice
 * out again. Making a view the default for everyone is in the space's settings, under Views.
 *
 * A new view is named in the host's dialog, then made drawing what the slot hands over, shown in the
 * slot and edited there (`shell.startView`, where the host provides the shell contract).
 *
 * Put it beside the slot, not in it: a view the slot shows instead of the template's would take its
 * switcher with it.
 */
import type { SchemaNode } from '@we/schema-shared';

/** The slot, as `spaceSettings.viewSlots` lists it. */
const SLOT = (slot: string) => `find(spaceSettings.viewSlots, { id: '${slot}' })`;

/** What the reader has chosen for the slot, or '' for whatever the space shows. */
const CHOSEN = (slot: string) => `navigation.params['view-${slot}'] ?? ''`;

/** The entries that are not views — the default and a new view — by ids no view can have. */
const DEFAULT = '$default';
const NEW_VIEW = '$new';

/**
 * `label` names the menu on its trigger, for a bar where it stands in a control's place: the Flows
 * page, whose own Steps and Graph toggle leaves its bar no Page or Canvas switch. Without it the
 * trigger is a glyph among the bar's other glyphs.
 */
export function viewSwitcher(slot: string, label?: string): SchemaNode {
  const options = `${SLOT(slot)}.options`;
  // What shows when the reader has chosen nothing: the community's choice, else the template's.
  const showing = `(${CHOSEN(slot)}) != '' ? (${CHOSEN(slot)}) : (${SLOT(slot)}.chosen ?? '')`;
  return {
    type: '$if',
    props: {
      condition: { $: SLOT(slot) },
      then: {
        type: 'DropdownMenu',
        props: {
          triggerIcon: 'squares-four',
          triggerVariant: label ? 'soft' : 'ghost',
          ...(label ? { triggerLabel: label } : {}),
          triggerTitle: { $: `'Show ' + ${SLOT(slot)}.label + ' as…'` },
          size: 'sm',
          itemSize: 'sm',
          placement: 'bottom-end',
          // Choosing a view is one act among several that ends the menu, so they are actions marked
          // `selected`, not toggles. Making one is offered only where the host has an editor to make it in.
          items: {
            $: `concat([{ id: '${DEFAULT}', label: 'The space’s default', selected: (${showing}) == '' }], ${options}.map(o, { id: o.id, label: o.name, icon: o.icon, selected: o.id == (${showing}) }), shell ? [{ type: 'divider' }, { id: '${NEW_VIEW}', label: 'New view for ' + ${SLOT(slot)}.label + '…', icon: 'plus' }] : [])`,
          },
          onSelect: {
            $if: {
              condition: { $: `arg.id == '${NEW_VIEW}'` },
              then: { $invoke: 'shell.startView', args: [{ $: SLOT(slot) }] },
              else: {
                $invoke: 'navigation.setParam',
                args: [`view-${slot}`, { $: `arg.id == '${DEFAULT}' ? null : arg.id` }],
              },
            },
          },
        },
      },
    },
  };
}
