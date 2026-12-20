import type { ExpressionToken, SchemaNode } from '@we/schema-shared';

/**
 * How sync of a shared space is going: the light beside it in the spaces list, and the Status tab of
 * its settings with the log of the code that syncs it. The figures are the store's, already
 * formatted for people (`spaceStore.spaceStatus`); this draws them as plain rows.
 */

/**
 * A badge saying `text`, coloured by the sync light `light` reads: green when synced, amber while
 * syncing, red when sync fails, plain with no light.
 */
const lightBadge = (light: string, text: string): SchemaNode => ({
  type: 'we-badge',
  props: {
    size: 'sm',
    tone: {
      $: `${light} == 'synced' ? 'success' : ${light} == 'failed' ? 'danger' : ${light} ? 'warning' : 'neutral'`,
    },
  },
  children: [{ $: text }],
});

/** The light of the space `space` names, beside it in the spaces list. None for a space that does not sync. */
export const syncBadge: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.spaces.spaceSync[space.id]' },
    then: lightBadge('weApp.spaces.spaceSync[space.id].light', 'weApp.spaces.spaceSync[space.id].label'),
  },
};

export const STATUS = 'weApp.spaces.spaceStatus';
export const LOG = 'weApp.spaces.spaceLog';

const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { gap: 'related', width: '100%', p: '400', bg: 'surface', r: '300', border: '1px solid border' },
  children,
});

const footnote = (text: string | ExpressionToken, color = 'text-faint'): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', color },
  children: [text],
});

/**
 * One group of rows: a title, then a label and its value on each line, in the footnote size the other
 * space settings tabs give their details (a dataset's ID and address, a section's description).
 */
const group: SchemaNode = card([
  { type: 'we-text', props: { variant: 'label' }, children: [{ $: 'group.title' }] },
  {
    type: '$each',
    props: { items: { $: 'group.rows' }, as: 'row' },
    children: [
      {
        type: 'Row',
        props: { ax: 'between', ay: 'start', gap: 'group', width: '100%' },
        children: [
          {
            type: 'we-text',
            props: { variant: 'footnote', color: 'text-muted', flexShrink: '0' },
            children: [{ $: 'row.label' }],
          },
          {
            type: 'we-text',
            // A long value (an error, an address) breaks onto more lines: the design system's default.
            props: { variant: 'footnote', textAlign: 'end', minWidth: '0' },
            children: [{ $: 'row.value' }],
          },
        ],
      },
    ],
  },
]);

const LEVELS = [
  { value: 'error', label: 'Errors' },
  { value: 'warn', label: 'Warnings' },
  { value: 'info', label: 'Info' },
  { value: 'debug', label: 'Debug' },
  { value: 'trace', label: 'Trace' },
];

/** The sync log's controls: a level to show from, follow or pause, and copy. The panel's Log fold draws them too. */
export const logControls: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center' },
  children: [
    {
      type: 'we-select',
      props: {
        size: 'sm',
        label: 'Level',
        value: { $: `${LOG}.level` },
        options: LEVELS,
        onChange: { $invoke: 'weApp.spaces.setSpaceLogLevel', args: [{ $: 'event.detail' }] },
      },
    },
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'soft',
        text: { $: `${LOG}.following ? 'Pause' : 'Resume'` },
        onClick: { $invoke: 'weApp.spaces.followSpaceLog', args: [{ $: `!${LOG}.following` }] },
      },
    },
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'soft',
        text: 'Copy',
        disabled: { $: `!${LOG}.text` },
        onClick: { $invoke: 'weApp.spaces.copySpaceLog' },
      },
    },
  ],
};

/** The sync log's lines, with a note when some were dropped. */
export const logLines: SchemaNode[] = [
  {
    type: '$if',
    props: {
      condition: { $: `${LOG}.dropped` },
      then: footnote('Some lines were dropped.', 'warning-text'),
    },
  },
  {
    type: '$if',
    props: {
      condition: { $: `${LOG}.text` },
      /*
        Plain text that wraps, so a long error line shows whole rather than running off to the
        right. The box scrolls past 40% of the screen; Copy above takes all the lines.
      */
      then: {
        type: 'Column',
        props: { width: '100%', maxHeight: '40dvh', overflowY: 'auto', p: '200', bg: 'surface-sunken', r: '200' },
        children: [
          {
            type: 'we-text',
            props: { variant: 'footnote', fontFamily: 'mono', whiteSpace: 'pre-wrap' },
            children: [{ $: `${LOG}.text` }],
          },
        ],
      },
      else: footnote({ $: `${LOG}.following ? 'No log lines yet' : 'Paused'` }),
    },
  },
];

/** The sync log: its controls beside its name, then its lines. */
const logCard: SchemaNode = card([
  {
    type: 'Row',
    props: { ax: 'between', ay: 'center', gap: 'related', width: '100%', wrap: true },
    children: [{ type: 'we-text', props: { variant: 'label' }, children: ['Log'] }, logControls],
  },
  ...logLines,
]);

/**
 * The Status tab: the sync state on top, then the groups, then the log. Read again every 5 seconds
 * (the log every 2) while it is drawn, which `SpaceSettings.ts` tells the store beside it.
 */
export const spaceStatusSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${STATUS}.phase == 'unavailable'` },
    then: footnote("Status isn't available here."),
    else: {
      type: 'Column',
      props: { gap: 'group', width: '100%' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: `${STATUS}.state` },
            then: { type: 'Row', children: [lightBadge(`${STATUS}.light`, `${STATUS}.state`)] },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: `${STATUS}.phase == 'failed'` },
            then: {
              type: 'we-alert',
              props: { tone: 'warning' },
              children: ["Can't read the status. Trying again in a few seconds."],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: `count(${STATUS}.groups)` },
            then: {
              type: '$each',
              props: { items: { $: `${STATUS}.groups` }, as: 'group' },
              children: [group],
            },
            else: { type: 'we-skeleton', props: { height: '120px' } },
          },
        },
        { type: '$if', props: { condition: { $: `${LOG}.available` }, then: logCard } },
      ],
    },
  },
};
