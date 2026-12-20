/**
 * The space panel's Advanced area: how sync is going, how calls connect, and — folded — the engine's
 * own figures and its log.
 *
 * The figures are the store's, already in words (`spaceStore.spaceStatus`): its `summary` leads the
 * sync card, and its groups, every figure the backend reports, are the Sync engine fold. Read while
 * the area is drawn (`statusWatch`), every few seconds while the panel is in sight. A backend whose
 * spaces never sync says so, and the card says that rather than showing nothing.
 */
import type { SchemaNode } from '@we/schema-shared';
import { type Content, statusLight } from '@we/template-kit';

import { foldCard, panelCard, words } from './panelParts.ts';
import { statusWatch } from './SpaceSettings.ts';
import { LOG, logControls, logLines, STATUS } from './SpaceStatus.ts';

/** The light's tone for the store's light: green synced, amber waiting, red failed, unlit otherwise. */
const TONE = `${STATUS}.light == 'synced' ? 'success' : (${STATUS}.light == 'failed' ? 'danger' : (${STATUS}.light ? 'warning' : ''))`;

const SUMMARY = `${STATUS}.summary`;

/** A label and its value on one line: the card's rows, and the engine's. */
function figure(label: Content, value: Content): SchemaNode {
  return {
    type: 'Row',
    props: { gap: 'peers', ay: 'start', py: '0.4375rem', width: '100%', minWidth: '0' },
    children: [
      words([label], { fontSize: '0.78125rem', color: 'text-muted', flex: '1', minWidth: '0' }),
      // A long value (an error, an address) breaks onto more lines rather than running off.
      words([value], { fontSize: '0.78125rem', fontWeight: 'medium', textAlign: 'end', minWidth: '0' }),
    ],
  };
}

/** What the card says under its state: when it last synced and when it checks next, or why it cannot say. */
const SYNC_LINE = `${STATUS}.phase == 'unavailable' ? 'This kind of space doesn’t report how sync is going.' : (${STATUS}.phase == 'failed' ? 'Can’t read the status. Trying again in a few seconds.' : (${SUMMARY} ? ((${SUMMARY}.lastSync ? 'Last synced ' + ${SUMMARY}.lastSync : 'Not synced yet') + (${SUMMARY}.nextSync ? ' · next check ' + ${SUMMARY}.nextSync : '')) : 'Reading…'))`;

/** The state's word, or what stands in for it. */
const SYNC_STATE = `${STATUS}.phase == 'unavailable' ? 'Status isn’t available here' : (${STATUS}.state ? ${STATUS}.state : 'Checking')`;

const syncCard: SchemaNode = panelCard({
  children: [
    {
      type: 'Row',
      props: {
        gap: 'peers',
        ay: 'center',
        width: '100%',
        /* pinned: no family: space under a summary header */ pb: '200',
        mb: '100',
        // The rows under it only where there are some.
        borderBottom: { $: `${SUMMARY} ? '1px solid border' : '0'` },
      },
      children: [
        statusLight({ tone: { $: TONE }, size: 'lg' }),
        {
          type: 'Column',
          props: { gap: 'lines', flex: '1', minWidth: '0' },
          children: [
            words([{ $: SYNC_STATE }], { fontSize: '200', fontWeight: 'medium' }),
            words([{ $: SYNC_LINE }], {
              fontSize: '100',
              color: { $: `${STATUS}.phase == 'failed' ? 'warning-text' : 'text-muted'` },
              lineHeight: '1.4',
            }),
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: SUMMARY },
        then: {
          type: 'Column',
          props: { gap: '0', width: '100%' },
          children: [
            figure('Waiting to send', { $: `${SUMMARY}.waiting` }),
            figure('Last received', { $: `${SUMMARY}.lastReceived` }),
            figure('Stored here', { $: `${SUMMARY}.stored` }),
          ],
        },
      },
    },
  ],
});

/**
 * Whether new calls here go through a server rather than connecting everyone directly. Stored with
 * the space, so every member reads the same answer; only where the call module runs and the backend
 * can configure it. Only the space's creator can change it — the backend refuses anyone else.
 */
const callsCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'modules.call.callConfigSupported' },
    then: panelCard({
      title: 'Calls',
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', width: '100%' },
          children: [
            {
              type: 'Column',
              props: { gap: 'lines', flex: '1', minWidth: '0' },
              children: [
                words(['Route calls through a server'], { fontSize: '200', fontWeight: 'medium' }),
                words(
                  [
                    'Better for bigger calls; everyone in the call must be signed in to the server the members share. Only calls started after a change use it. Only the space’s creator can change this.',
                  ],
                  { fontSize: '100', color: 'text-muted', lineHeight: '1.4' },
                ),
              ],
            },
            {
              type: 'we-switch',
              props: {
                label: 'Route calls through a server',
                checked: { $: 'modules.call.newCallsUseSfu' },
                disabled: { $: '!space.canAdminister || modules.call.callConfigSaving' },
                onChange: { $invoke: 'modules.call.setNewCallsUseSfu', args: [{ $: 'event.detail' }] },
              },
            },
          ],
        },
      ],
    }),
  },
};

/** Every figure the backend reports, under its group's name. */
const engineFold: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${STATUS}.groups)` },
    then: foldCard('syncEngineOpen', 'Sync engine', [
      {
        type: '$each',
        props: { items: { $: `${STATUS}.groups` }, as: 'group' },
        children: [
          {
            type: 'Column',
            props: { gap: '0', width: '100%', px: '150', /* pinned: no family: tail space of a fold card */ pb: '200' },
            children: [
              words([{ $: 'group.title' }], {
                fontSize: '50',
                fontWeight: 'semibold',
                color: 'text-faint',
                pb: '100',
              }),
              {
                type: '$each',
                props: { items: { $: 'group.rows' }, as: 'row' },
                children: [figure({ $: 'row.label' }, { $: 'row.value' })],
              },
            ],
          },
        ],
      },
    ]),
  },
};

/** The log of the code that syncs the space, where the backend lets this person read it. */
const logFold: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `${LOG}.available` },
    then: foldCard('logOpen', 'Log', [
      {
        type: 'Column',
        props: {
          gap: 'related',
          width: '100%',
          px: '150',
          /* pinned: no family: tail space of a fold card */ pb: '200',
        },
        children: [logControls, ...logLines],
      },
    ]),
  },
};

export const spaceAdvancedArea: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', width: '100%' },
  $localState: {
    syncEngineOpen: { type: 'boolean', initial: false },
    logOpen: { type: 'boolean', initial: false },
  },
  children: [statusWatch('panel'), syncCard, callsCard, engineFold, logFold],
};
