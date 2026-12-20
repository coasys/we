import type { SchemaNode } from '@we/schema-shared';
import { field, gatePrompt } from '@we/template-kit';

/**
 * WE's part for a held dataset that is not a WE space — `host.spaceGate.initialize`. Another app made
 * it (a Flux community, say), so it has none of WE's space; this offers to add WE's space features in
 * place, prefilled from that app's own data where it is recognised (`spaceStore.foreignSpacePrefill`).
 */
export const spaceGateInitialize: SchemaNode = gatePrompt({
  icon: 'rocket',
  title: 'Set Up This Space in WE',
  body: "This space was created in another app. Add WE's space features — templates, themes, signals — to enable it here.",
  // The form makes this the one prompt tall enough to overflow on a short window.
  scroll: true,
  localState: {
    name: {
      type: 'string',
      initial: { $: 'weApp.spaces.foreignSpacePrefill.name' },
      validate: [{ rule: 'required', message: 'Name is required' }],
    },
    description: { type: 'string', initial: { $: 'weApp.spaces.foreignSpacePrefill.description' } },
    avatar: { type: 'file', initial: { $: 'weApp.spaces.foreignSpacePrefill.avatar' } },
    submitting: { type: 'boolean', initial: false },
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '400px', gap: 'peers' },
      children: [
        {
          type: 'Row',
          props: { ax: 'center' },
          children: [
            {
              type: 'EditableImage',
              props: {
                src: { $: 'local.avatar' },
                alt: 'Space avatar',
                fit: 'cover',
                width: '150px',
                height: '150px',
                r: 'avatar',
                // The space's own colour round its picture: the accent, which the focus ring also is by
                // default. It was the focus colour itself, so a theme's focus colour restyled it at rest.
                ring: '0 0 0 2px var(--we-role-accent)',
                placeholderIcon: 'users-three',
                uploadLabel: 'Add image',
                editLabel: 'Change image',
                fontSize: '200',
                onImageChange: { $setLocal: 'avatar', value: { $: 'event' } },
              },
            },
          ],
        },
        // Judged on submit, not on blur — the guard below touches everything, so the error arrives
        // on the click that was refused rather than at somebody who clicked through an empty field.
        field({ name: 'name', label: 'Name', placeholder: 'Space name...', validated: true }),
        /*
        A textarea, at two rows. A description is prose and an input is one line, so anything past a
        short phrase scrolled sideways inside a field with no sign there was more of it. Two rows
        rather than the default three: enough to show that it wraps, without a box that looks like it
        is asking for a paragraph.
        */
        field({
          name: 'description',
          label: 'Description',
          placeholder: 'Description (optional)',
          control: 'textarea',
          props: { rows: 2 },
        }),
        {
          type: 'we-button',
          props: {
            text: 'Initialize as WE Space',
            variant: 'solid',
            loading: { $: 'local.submitting' },
            disabled: { $: 'local.submitting' },
            onClick: [
              { $touch: '$all' },
              { $setLocal: 'submitting', value: true },
              {
                $if: {
                  condition: { $: 'formValid()' },
                  then: {
                    $invoke: 'weApp.spaces.initializeAsWeSpace',
                    args: [{ $: 'local.name' }, { $: 'local.description' }, { $: 'local.avatar' }],
                    onFinally: [{ $setLocal: 'submitting', value: false }],
                  },
                  else: { $setLocal: 'submitting', value: false },
                },
              },
            ],
          },
        },
      ],
    },
  ],
});
