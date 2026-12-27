import type { SchemaNode } from '@we/schema-shared';

/**
 * Bringing spaces an earlier version wrote up to date. Development builds only, and only with the dev
 * tools showing: it is run once for each space, by one person in it, and then has nothing left to do.
 */

const busy = { $: "'checkRecordUpgrades' in weApp.runtime.pending || 'upgradeRecords' in weApp.runtime.pending" };

const upgradeRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', p: '300', ay: 'center', bg: 'surface', r: '300', border: '1px solid border', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1', minWidth: '0' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'found.name' }] },
        { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [{ $: 'found.summary' }] },
        {
          type: '$if',
          props: {
            condition: { $: 'found.shared && found.pending' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: ['Shared: this updates it for everyone in it, so only one of you needs to.'],
            },
          },
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'found.pending' },
        then: {
          type: 'we-button',
          props: {
            text: 'Update',
            size: 'sm',
            variant: 'soft',
            disabled: busy,
            onClick: { $invoke: 'weApp.runtime.upgradeRecords', args: [{ $: 'found.id' }] },
          },
        },
      },
    },
  ],
};

export const recordUpgradeSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.devTools && weApp.runtime.canUpgradeRecords' },
    then: {
      type: 'Column',
      props: { gap: 'peers' },
      children: [
        { type: 'we-text', props: { variant: 'label' }, children: ['Update old records'] },
        {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [
            'Spaces written before records said their type in standard RDF look empty until they are updated. Nothing is removed from a record, and checking changes nothing.',
          ],
        },
        {
          type: 'Row',
          props: { gap: 'related' },
          children: [
            {
              type: 'we-button',
              props: {
                text: 'Check my spaces',
                size: 'sm',
                variant: 'soft',
                disabled: busy,
                loading: busy,
                onClick: { $invoke: 'weApp.runtime.checkRecordUpgrades' },
              },
            },
          ],
        },
        {
          type: '$each',
          props: { items: { $: 'weApp.runtime.recordUpgrades' }, as: 'found' },
          children: [upgradeRow],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.runtime.recordUpgradeStatus' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [{ $: 'weApp.runtime.recordUpgradeStatus' }],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.runtime.error' },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'danger-text' },
              children: [{ $: 'weApp.runtime.error' }],
            },
          },
        },
      ],
    },
  },
};
