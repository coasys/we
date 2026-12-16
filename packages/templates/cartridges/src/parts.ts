import type { LocalStateField, SchemaNode } from '@we/schema-shared';

/** The local naming the kind a section's form is making, empty while it is closed. */
const ADDING = 'adding';

/** Declare on a section that places {@link addButton} and {@link addForm}, so the two share it. */
export const ADD_LOCALS: Record<string, LocalStateField> = { [ADDING]: { type: 'string', initial: '' } };

/**
 * Making one, from the section that lists them: the button opens {@link addForm} on its kind.
 * `label` and `entity` are written out, or an expression where the kind is the page's own focus.
 */
export const addButton = (label: string | { $: string }, entity: string | { $: string }, icon: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'solid',
    size: 'sm',
    flexShrink: '0',
    onClick: { $setLocal: ADDING, value: entity },
  },
  children: [
    { type: 'we-icon', props: { name: icon } },
    { type: 'we-text', children: [label] },
  ],
});

/**
 * The form an {@link addButton} opens: a `RecordForm` drawn from the shape, so a sighting's place is
 * pinned on a map and its photo cropped in place with nothing written here. Each section carries
 * one, since a section is all a space may have.
 */
export const addForm: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `local.${ADDING}` },
    then: {
      type: 'RecordForm',
      props: {
        entity: { $: `local.${ADDING}` },
        modal: true,
        onSaved: { $setLocal: ADDING, value: '' },
        onCancel: { $setLocal: ADDING, value: '' },
      },
    },
  },
};
