import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { gatePrompt } from '@we/template-kit';

import { tileIcon } from '../spaces/panelParts';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/*
  A sample of what the Commons holds, faded: a card's shape with a few bars for its picture, so the
  page says what would be here without pretending any of it is. Not a link, and hidden from readers.
*/
function sampleCard(name: string, icon: string, tone: string, lift = false): SchemaNode {
  const bar = (width: string) => ({ type: 'Column', props: { height: '0.5rem', width, r: 'full', bg: 'border' } });
  return {
    type: 'Column',
    props: {
      bg: 'surface',
      border: '1px solid border',
      r: '700',
      overflow: 'hidden',
      minWidth: '0',
      flex: '1',
      ...(lift && { y: 18 }),
    },
    children: [
      {
        type: 'Column',
        props: { height: '110px', gap: 'related', p: '400', bg: 'chrome', borderBottom: '1px solid border' },
        children: [bar('60%'), bar('85%'), bar('40%'), bar('70%')],
      },
      {
        type: 'Column',
        props: { gap: 'related', p: '400' },
        children: [
          {
            type: 'Row',
            props: { gap: 'peers', ay: 'center' },
            children: [tileIcon(icon, tone, 'sm'), text([name], { weight: 'medium', truncate: true })],
          },
          text(['Shared by another community.'], { variant: 'footnote', color: 'text-muted' }),
        ],
      },
    ],
  };
}

/*
  Not set up: no Commons is linked to this app. Said as an invitation to what the Commons is, with the
  setup step a quiet line at the foot, because the reader is rarely the person who can take it: the
  seed file belongs to whoever runs the app.
*/
const notConfiguredPrompt: SchemaNode = {
  type: 'Row',
  $localState: { why: { type: 'boolean', initial: false } },
  props: {
    m: '700',
    p: '700',
    mdUpProps: { p: '900' },
    gap: '900',
    ay: 'center',
    bg: 'surface',
    border: '1px solid border',
    r: '900',
    overflow: 'hidden',
  },
  children: [
    {
      type: 'Column',
      props: { gap: 'control', maxWidth: '380px', flex: 'none', width: '100%', mdUpProps: { width: '380px' } },
      children: [
        { type: 'Row', children: [tileIcon('globe-hemisphere-west', 'teal', 'lg')] },
        text(['The Commons'], { variant: 'heading-md', mt: '300' }),
        text(
          [
            'Templates, looks and record types other communities share. Borrow what works for them, and share back what works for you.',
          ],
          { color: 'text-muted' },
        ),
        {
          type: 'Row',
          props: { gap: 'peers', mt: '500', wrap: true },
          children: [
            {
              type: 'we-button',
              props: { variant: 'solid', onClick: { $invoke: 'navigation.navigate', args: ['~/examples'] } },
              children: [{ type: 'we-icon', props: { name: 'sparkle', slot: 'start' } }, 'Browse Built in'],
            },
            {
              type: 'we-button',
              props: { variant: 'ghost', onClick: { $setLocal: 'why', value: { $: '!local.why' } } },
              children: ['What gets shared?'],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.why' },
            then: text(
              [
                'A design, never its records: a template’s layout, a look, a record type’s fields, a flow or a set of rules. A space that borrows one gets its own copy to change, and nothing anyone posted travels with it.',
              ],
              { variant: 'footnote', color: 'text-muted', mt: '200' },
            ),
          },
        },
        {
          type: 'Row',
          props: { gap: 'related', ay: 'start', mt: '400' },
          children: [
            { type: 'we-icon', props: { name: 'info', size: '400', color: 'text-faint', mt: '50' } },
            text(
              [
                'This app isn’t linked to a Commons yet. Whoever runs it can add one with ',
                { type: 'we-code', children: ['marketplaceUrl'] },
                ' in its seed.',
              ],
              { variant: 'footnote', color: 'text-faint' },
            ),
          ],
        },
      ],
    },
    {
      type: 'Row',
      props: {
        flex: '1',
        gap: 'peers',
        minWidth: '0',
        // Faded as a control that can't be used is, by the theme's own measure.
        opacity: 'var(--we-theme-disabled-opacity, 0.5)',
        pointerEvents: 'none',
        'aria-hidden': 'true',
        display: 'none',
        lgUpProps: { display: 'flex' },
      },
      children: [
        sampleCard('Seed swap', 'tree-structure', 'green'),
        sampleCard('Repair café', 'wrench', 'orange', true),
        sampleCard('Tenants’ union', 'users-three', 'purple'),
      ],
    },
  ],
};

const joinPrompt: SchemaNode = gatePrompt({
  icon: 'globe-hemisphere-west',
  iconGradient: 'accent',
  title: 'The Commons',
  body: {
    $: '`Templates, looks and record types other communities share with the ${appearance.brand.name} community. Borrow what works for them, and share back what works for you.`',
  },
  bodyWidth: '420px',
  children: [
    {
      type: 'we-button',
      $localState: { joining: { type: 'boolean', initial: false } },
      props: {
        variant: 'solid',
        loading: { $: 'local.joining' },
        disabled: { $: 'local.joining' },
        onClick: [
          { $setLocal: 'joining', value: true },
          {
            // `joinSpace` would focus the Commons' dataset as part of joining, so exploring it
            // silently moved you out of the space you were in — while still looking like an overlay
            // over that space. The Commons' own routes name `datasetStore.marketplaceDataset`
            // explicitly, so it never needed to be the current one.
            $invoke: 'navigation.joinSpace',
            args: [{ $: 'weApp.spaces.marketplaceId' }, false],
            onFinally: [{ $setLocal: 'joining', value: false }],
          },
        ],
      },
      children: ['Explore the Commons'],
    },
  ],
});

/** The Commons before it can be read: not linked to this app, or linked and not yet joined. */
export const marketplaceGate: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.spaces.marketplaceConfigured' },
    then: joinPrompt,
    else: notConfiguredPrompt,
  },
};
