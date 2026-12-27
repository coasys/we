/**
 * Spaces & data: every space you are in, backups and record upgrades.
 *
 * WE's own drawing of what the Settings page's Spaces page reads and calls: the spaces held
 * (`shell.spaces`, with each one's sync light), creating and joining one, a backup of everything,
 * bringing old records up to date, and every dataset as raw storage. A space's row opens its own
 * settings (`/spaces/space`).
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import type { Content } from '@we/template-kit';

import { datasetCard } from '../spaces/AdvancedDatasets.ts';
import { panelCard, pill, words } from '../spaces/panelParts.ts';
import { settingRow, smallButton, weArea } from './parts.ts';

/** The spaces held: every row but the one for joining the deployment's global space. */
const HELD = "filter(shell.spaces, { kind: ['personal', 'shared', 'foreign'] })";
const NEEDLE = "lower(local.spaceQuery ?? '')";
const SHOWN = `${HELD}.filter(s, ${NEEDLE} == '' || contains(lower(s.name), ${NEEDLE}))`;

/** Room for a row's state at its end rather than under its name. */
const WIDE = 'surface.width >= 560';

const SYNC = 'weApp.spaces.spaceSync[space.id]';
const SYNC_TONE = `${SYNC}.light == 'synced' ? 'success' : ${SYNC}.light == 'failed' ? 'danger' : ${SYNC}.light ? 'warning' : ''`;
/** The light's own colour, always a role name (a style prop must never be handed anything else). */
const SYNC_DOT = `${SYNC}.light == 'synced' ? 'success' : ${SYNC}.light == 'failed' ? 'danger' : ${SYNC}.light ? 'warning' : 'text-faint'`;

/** A space's own tile: its picture, or its letters on its colour. */
const spaceTile = (image: string, name: string, id: string, hue: string): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: image },
    initials: { $: name },
    hash: { $: id },
    hue: { $: hue },
    size: '800',
    shape: 'tile',
    fill: 'vivid',
    flexShrink: '0',
  },
});

/** A button of the toolbar or a row, with its glyph, showing that its call is under way. */
function button(
  label: Content,
  onClick: SchemaProp,
  opts: { icon?: string; variant?: string; size?: string; loading?: SchemaProp; disabled?: SchemaProp } = {},
): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: opts.variant ?? 'outline',
      ...(opts.size ? { size: opts.size } : {}),
      gap: '150',
      flexShrink: '0',
      onClick,
      ...(opts.loading ? { loading: opts.loading } : {}),
      ...(opts.disabled ? { disabled: opts.disabled } : {}),
    },
    children: [
      ...(opts.icon ? [{ type: 'we-icon', props: { name: opts.icon, size: 'xs' } } as SchemaNode] : []),
      label,
    ],
  };
}

/** Find a space, and the two ways a space gets into the list: joining one, and making one. */
const toolbar: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', wrap: true, width: '100%' },
  children: [
    {
      type: 'we-input',
      props: {
        flex: '1 1 16rem',
        minWidth: '0',
        placeholder: 'Find a space',
        label: 'Find a space',
        value: { $: 'local.spaceQuery' },
        onInput: { $setLocal: 'spaceQuery', value: { $: 'event.detail' } },
      },
      children: [
        { type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-faint', mr: '200' } },
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', flex: '0 0 auto' },
      children: [
        button('Join', { $invoke: 'shell.openJoinSpace' }, { icon: 'sign-in' }),
        button('Create space', { $invoke: 'shell.openCreateSpace' }, { icon: 'plus', variant: 'solid' }),
      ],
    },
  ],
};

/** The sync light and its words, in the light's tone. None for a space that does not sync. */
const syncState: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: SYNC },
    then: {
      type: 'Row',
      props: { gap: '150', ay: 'center', flexShrink: '0' },
      children: [
        {
          type: 'Column',
          props: {
            width: '0.5rem',
            height: '0.5rem',
            r: 'pill',
            flexShrink: '0',
            bg: { $: SYNC_DOT },
          },
        },
        words([{ $: `${SYNC}.label` }], {
          fontSize: '100',
          color: { $: `(${SYNC_TONE}) ? (${SYNC_TONE}) + '-text' : 'text-muted'` },
        }),
      ],
    },
  },
};

/** What the space is, in a word. Nothing while its record is still being read. */
const KIND = `space.loading ? '' : space.kind == 'shared' ? 'Shared' : space.kind == 'personal' ? 'Personal' : 'Not set up as a space yet'`;

/** One space held: its tile, name and role, what it is and how its sync is going, and a way into its settings. */
const spaceRow: SchemaNode = {
  type: 'Column',
  props: {
    width: '100%',
    borderTop: { $: `space.id != first(${SHOWN}).id ? '1px solid border' : '0'` },
  },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        width: '100%',
        ax: 'start',
        py: 'item',
        onClick: { $invoke: 'navigation.navigate', args: ['/spaces/space', { query: { id: { $: 'space.id' } } }] },
      },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', width: '100%', minWidth: '0' },
          children: [
            spaceTile('space.avatar', 'space.name', 'space.id', 'space.hue'),
            {
              type: 'Column',
              props: { gap: '0', flex: '1', minWidth: '0', ax: 'start' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', wrap: true, minWidth: '0' },
                  children: [
                    words([{ $: 'space.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'space.canAdminister == true' },
                        then: pill('Admin', { icon: 'crown', tone: 'orange' }),
                      },
                    },
                  ],
                },
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', wrap: true, minWidth: '0' },
                  children: [
                    words([{ $: KIND }], { fontSize: '100', color: 'text-muted' }),
                    {
                      type: '$if',
                      props: {
                        condition: { $: `!(${WIDE}) && ${SYNC} && (${KIND}) != ''` },
                        then: words(['·'], { fontSize: '100', color: 'text-faint' }),
                      },
                    },
                    { type: '$if', props: { condition: { $: `!(${WIDE})` }, then: syncState } },
                  ],
                },
              ],
            },
            { type: '$if', props: { condition: { $: WIDE }, then: syncState } },
            { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint', flexShrink: '0' } },
          ],
        },
      ],
    },
  ],
};

const yourSpaces: SchemaNode = panelCard({
  title: 'Your spaces',
  sub: { $: `count(${HELD}) == 1 ? '1 space' : count(${HELD}) + ' spaces'` },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN})` },
        then: {
          type: 'Column',
          props: { gap: '0', width: '100%' },
          children: [{ type: '$each', props: { items: { $: SHOWN }, as: 'space' }, children: [spaceRow] }],
        },
        else: words([{ $: `count(${HELD}) ? 'No space matches.' : 'No spaces yet.'` }], {
          fontSize: '100',
          color: 'text-muted',
          py: 'item',
        }),
      },
    },
  ],
});

/** Everything this account holds, to a file and back. Only where the host can name a file. */
const backup: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.runtime.canBackUp' },
    then: panelCard({
      title: 'Backup',
      sub: 'Everything this account holds, in one file you keep. The file is written by the data layer, on this machine.',
      children: [
        settingRow('Export everything', {
          icon: 'archive',
          sub: {
            $: "weApp.runtime.backupStatus ? weApp.runtime.backupStatus : 'Write everything this account holds to a file.'",
          },
          end: button(
            'Export…',
            { $invoke: 'weApp.runtime.exportDatabase' },
            { icon: 'export', size: 'sm', loading: { $: "'exportDatabase' in weApp.runtime.pending" } },
          ),
          divided: false,
        }),
        settingRow('Restore from a file', {
          icon: 'upload-simple',
          sub: 'Read a backup file back in.',
          end: button(
            'Choose file…',
            { $invoke: 'weApp.runtime.importDatabase' },
            { size: 'sm', loading: { $: "'importDatabase' in weApp.runtime.pending" } },
          ),
        }),
      ],
    }),
  },
};

const UPGRADING = "'checkRecordUpgrades' in weApp.runtime.pending || 'upgradeRecords' in weApp.runtime.pending";
const WAITING = 'count(weApp.runtime.recordUpgrades.filter(f, f.pending))';

/** One space found with records to bring up to date: its tile, what was found, and Upgrade. */
const upgradeRow: SchemaNode = {
  ...settingRow(
    { $: 'found.name' },
    {
      sub: {
        $: "found.summary + (found.shared && found.pending ? ' Shared: this updates it for everyone in it, so only one of you needs to.' : '')",
      },
      end: {
        type: '$if',
        props: {
          condition: { $: 'found.pending' },
          then: smallButton('Upgrade', { $invoke: 'weApp.runtime.upgradeRecords', args: [{ $: 'found.id' }] }),
        },
      },
      divided: { $: 'found.id != first(weApp.runtime.recordUpgrades).id' },
    },
  ),
};
upgradeRow.children = [
  spaceTile(
    "find(shell.spaces, { id: found.id }).avatar ?? ''",
    'found.name',
    'found.id',
    'find(shell.spaces, { id: found.id }).hue',
  ),
  ...(upgradeRow.children ?? []),
];

/** Bringing records an earlier version wrote up to date. Development builds, with the dev tools showing. */
const recordUpgrades: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.devTools && weApp.runtime.canUpgradeRecords' },
    then: panelCard({
      title: 'Record upgrades',
      sub: 'Spaces written before records said their type in standard RDF look empty until they are updated. Nothing is removed from a record, and checking changes nothing.',
      tag: {
        type: '$if',
        props: {
          condition: { $: WAITING },
          then: pill({ $: `${WAITING} + ' waiting'` }, { tone: 'warning' }),
        },
      },
      action: button(
        'Check my spaces',
        { $invoke: 'weApp.runtime.checkRecordUpgrades' },
        { size: 'sm', icon: 'arrows-clockwise', loading: { $: UPGRADING }, disabled: { $: UPGRADING } },
      ),
      children: [
        { type: '$each', props: { items: { $: 'weApp.runtime.recordUpgrades' }, as: 'found' }, children: [upgradeRow] },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.runtime.recordUpgradeStatus' },
            then: words([{ $: 'weApp.runtime.recordUpgradeStatus' }], { fontSize: '100', color: 'text-muted' }),
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.runtime.error' },
            then: words([{ $: 'weApp.runtime.error' }], { fontSize: '100', color: 'danger-text' }),
          },
        },
      ],
    }),
  },
};

/** Every dataset as raw storage, folded: about storage rather than communities, and holding delete. */
const advanced: SchemaNode = {
  type: 'Column',
  props: { border: '1px solid border', r: 'surface', width: '100%', px: '350', py: '150', gap: 'related' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        width: '100%',
        ax: 'start',
        py: '150',
        'aria-expanded': { $: 'local.advancedOpen' },
        onClick: { $toggleLocal: 'advancedOpen' },
      },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center', width: '100%', wrap: true },
          children: [
            {
              type: 'we-icon',
              props: { name: { $: "local.advancedOpen ? 'caret-down' : 'caret-right'" }, size: 'xs' },
            },
            words(['Advanced datasets'], { fontSize: '200', flex: '1 0 auto', textAlign: 'start' }),
            words(['Raw storage, the app’s own included'], { fontSize: '100', color: 'text-muted' }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: 'local.advancedOpen' },
        then: {
          type: 'Column',
          props: { gap: 'related', pb: 'item', width: '100%' },
          children: [
            { type: '$each', props: { items: { $: 'weApp.spaces.datasets' }, as: 'dataset' }, children: [datasetCard] },
          ],
        },
      },
    },
  ],
};

export const spacesArea: Omit<RouteSchema, 'path'> = weArea([toolbar, yourSpaces, backup, recordUpgrades, advanced], {
  spaceQuery: { type: 'string', initial: '' },
  advancedOpen: { type: 'boolean', initial: false },
});
