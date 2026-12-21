/**
 * Adding to a space from the library, from inside its panel: one picker, opened from How it works and
 * from Views & modules.
 *
 * What it lists is what this space can be set up for here (`weApp.bundles.socialDnaHere`): the
 * designs and kits this deployment offers, each with what it would add ("3 task states · 1 reaction
 * · 2 record types"), marked where the space has it already and with an Add for the rest. The same
 * write the tabbed panel's list makes (`addHere`). Empty where the space's rules do not let this
 * person set it up, and then the button that opens it is not offered.
 *
 * The whole library — the examples, the marketplace, what you made — is one press further, on its
 * own page, filtered to the shelf the picker was opened for.
 */
import type { SchemaNode } from '@we/schema-shared';

/** What this space can be set up for here: empty where its rules do not let this person do it. */
export const ADDABLE = 'weApp.bundles.socialDnaHere';

/** One entry: what it is, what it would add, and Add or Added. */
const entryRow: SchemaNode = {
  type: 'Row',
  props: {
    gap: 'peers',
    ay: 'center',
    /* pinned: no family: taller than a list row */ py: '300',
    borderBottom: '1px solid border',
    minWidth: '0',
  },
  children: [
    {
      type: 'Column',
      props: {
        width: '36px',
        height: '36px',
        r: '300',
        ax: 'center',
        ay: 'center',
        flexShrink: '0',
        bg: 'accent-soft',
      },
      children: [{ type: 'we-icon', props: { name: { $: 'dna.icon' }, color: 'accent-text' } }],
    },
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1', minWidth: '0' },
      children: [
        { type: 'we-text', props: { fontWeight: 'medium' }, children: [{ $: 'dna.name' }] },
        {
          type: '$if',
          props: {
            condition: { $: 'dna.description' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted', lines: 2 },
              children: [{ $: 'dna.description' }],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'dna.includes' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [{ $: "'Adds ' + dna.includes" }],
            },
          },
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'dna.installed' },
        then: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center', color: 'text-muted' },
          children: [
            { type: 'we-icon', props: { name: 'check', size: 'sm' } },
            { type: 'we-text', props: { variant: 'footnote' }, children: ['In this space'] },
          ],
        },
        else: {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            disabled: { $: 'weApp.bundles.busy' },
            label: { $: "'Add ' + dna.name + ' to this space'" },
            onClick: { $invoke: 'weApp.bundles.addHere', args: [{ $: 'dna.id' }] },
          },
          children: [
            { type: 'we-icon', props: { name: 'plus' } },
            { type: 'we-text', children: ['Add'] },
          ],
        },
      },
    },
  ],
};

/**
 * The button that opens the picker and the picker itself, for an area. `shelf` is the key of the
 * library page's shelf "the whole library" opens on (`marketplace/shelves.ts`), and `title` what the
 * area adds.
 */
export function libraryPicker(options: { shelf: string; title: string; hint: string }): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${ADDABLE}) > 0` },
      then: {
        type: 'Column',
        props: { gap: '0' },
        $localState: { pickerOpen: { type: 'boolean', initial: false } },
        children: [
          {
            type: 'Row',
            props: { gap: 'peers', ay: 'center', p: '300', r: '300', border: '1px dashed border' },
            children: [
              { type: 'we-icon', props: { name: 'books', color: 'text-muted' } },
              {
                type: 'we-text',
                props: { variant: 'footnote', color: 'text-muted', flex: '1' },
                children: [options.hint],
              },
              {
                type: 'we-button',
                props: { variant: 'soft', size: 'sm', onClick: { $setLocal: 'pickerOpen', value: true } },
                children: [
                  { type: 'we-icon', props: { name: 'plus' } },
                  { type: 'we-text', children: ['Add from the library'] },
                ],
              },
            ],
          },
          libraryPickerModal({ ...options, openLocal: 'pickerOpen' }),
        ],
      },
    },
  };
}

/**
 * The picker alone, open while `local.<openLocal>` is: for an area that draws its own button to open
 * it. **An ancestor must declare `openLocal`.** `shelf` and `title` are {@link libraryPicker}'s.
 */
export function libraryPickerModal(options: { shelf: string; title: string; openLocal: string }): SchemaNode {
  const open = options.openLocal;
  return {
    type: '$if',
    props: {
      condition: { $: `local.${open}` },
      then: {
        type: 'we-modal',
        props: { size: 'md', close: { $setLocal: open, value: false } },
        children: [
          { type: 'we-text', props: { variant: 'heading-sm' }, children: [options.title] },
          {
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-muted' },
            children: ['Each says what it would add. Adding one changes nothing already here.'],
          },
          {
            type: 'Column',
            props: { gap: '0', maxHeight: '60vh', overflowY: 'auto' },
            children: [{ type: '$each', props: { items: { $: ADDABLE }, as: 'dna' }, children: [entryRow] }],
          },
          {
            type: 'Row',
            props: {
              ax: 'between',
              ay: 'center',
              gap: 'peers',
              /* pinned: no family: space above footer actions */ pt: '300',
            },
            children: [
              {
                type: 'we-button',
                props: {
                  variant: 'ghost',
                  size: 'sm',
                  onClick: [
                    { $setLocal: open, value: false },
                    { $invoke: 'shell.closeSpaceSettings' },
                    {
                      $invoke: 'navigation.navigate',
                      args: ['~/examples', { query: { show: options.shelf } }],
                    },
                  ],
                },
                children: [
                  { type: 'we-text', children: ['Browse the whole library'] },
                  { type: 'we-icon', props: { name: 'arrow-right' } },
                ],
              },
              {
                type: 'we-button',
                props: { variant: 'solid', size: 'sm', onClick: { $setLocal: open, value: false } },
                children: ['Done'],
              },
            ],
          },
        ],
      },
    },
  };
}
