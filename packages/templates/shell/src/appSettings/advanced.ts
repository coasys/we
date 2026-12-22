/**
 * Advanced: hosting other people, camera and microphone, the network underneath, developer.
 *
 * WE's own drawing of what Settings' Hosting, Camera, Network and Developer pages read and change.
 * The switches and summaries are drawn as the panel's rows; what is behaviour through and through
 * (hosting's setup steps, the call's device picker, the network's own sections) is placed as it is,
 * inside a card of this panel.
 */
import type { RouteSchema, SchemaNode } from '@we/schema-shared';

import { custodyHelp, hostingLocalState, hostingSwitchNotes, hostingWizard } from '../HostingSettings.schema.ts';
import {
  executorSettings,
  executorSettingsLocalState,
  executorSupport,
  logging,
  loggingLocalState,
  networkLocalState,
  peerNetwork,
  runtimeError,
  trustedAgents,
} from '../RuntimeSettings.schema.ts';
import { panelCard, pill, words } from '../spaces/panelParts.ts';
import { groupHead, settingRow, smallButton, statusBadge, weArea, when } from './parts.ts';

const showIf = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});

/** A group's head and what it holds, drawn while `condition` holds. */
const group = (label: string, condition: string | undefined, children: SchemaNode[]): SchemaNode =>
  when(condition, {
    type: 'Column',
    props: { gap: 'related', width: '100%' },
    children: [groupHead(label), ...children],
  });

// ── Hosting ─────────────────────────────────────────────────────────────────

const R = 'weApp.runtime';

/** Where members reach this computer, once there is an address, and whether it answered. */
const addressRow: SchemaNode = showIf(`${R}.hostingReachability.publicUrl`, {
  type: 'Row',
  props: { gap: 'related', ay: 'center', width: '100%', minWidth: '0', wrap: true },
  children: [
    {
      type: 'Row',
      props: {
        gap: 'related',
        ay: 'center',
        flex: '1 1 16rem',
        minWidth: '0',
        px: '250',
        py: '150',
        r: 'item',
        bg: 'page',
        border: '1px solid border',
      },
      children: [
        { type: 'we-icon', props: { name: 'globe', size: 'xs', color: 'text-muted' } },
        words([{ $: `${R}.hostingReachability.publicUrl` }], {
          fontFamily: 'mono',
          fontSize: '100',
          truncate: true,
        }),
      ],
    },
    showIf(`${R}.hostingReachability.verified`, statusBadge('Reachable', 'success')),
  ],
});

const hostingCard: SchemaNode = panelCard({
  title: 'Host other people on this computer',
  sub: {
    $: `${R}.hostingEnabled ? (${R}.hostingFreeAccess ? 'On, free for everyone. Other people can create hosted accounts here.' : 'On, paid with ' + (${R}.hostingLedger.currency ?? 'the ledger') + '. Other people can create hosted accounts here.') : 'Off. This computer is for your own use.'`,
  },
  action: {
    type: 'we-switch',
    props: {
      label: 'Host other people on this computer',
      checked: { $: `${R}.hostingEnabled` },
      disabled: { $: `${R}.hostingWizard.busy || ${R}.hostingWizard.blockReason` },
      onChange: { $invoke: `${R}.hostingSetEnabled`, args: [{ $: 'event.detail' }] },
    },
  },
  children: [
    {
      type: 'Column',
      props: { gap: 'related', width: '100%' },
      children: [addressRow, ...hostingSwitchNotes, custodyHelp],
    },
  ],
});

// ── Camera & microphone ─────────────────────────────────────────────────────

/** The call module's own device picker: one picker in the app, this a second door onto it. */
const cameraCard: SchemaNode = panelCard({
  sub: 'What calls capture with on this computer. Remembered here, and not carried to your other devices.',
  children: [{ type: '$part', props: { id: 'call.deviceSettings' } }],
});

// ── The network ─────────────────────────────────────────────────────────────

/** Whether this node lets any of the network's sections be seen. Each one also asks for itself. */
const NETWORK = [
  `${R}.error`,
  `count(${R}.unsupportedCapabilities)`,
  `${R}.canManageTrust`,
  `${R}.canManageNetwork`,
  `${R}.canConfigureExecutor`,
].join(' || ');

const networkCard: SchemaNode = panelCard({
  sub: 'Peers, trust and logs underneath your spaces: for when something is wrong.',
  children: [
    {
      type: 'Column',
      props: { gap: 'group', width: '100%', pt: '100' },
      children: [runtimeError, executorSupport, trustedAgents, peerNetwork, logging, executorSettings],
    },
  ],
});

// ── Developer ───────────────────────────────────────────────────────────────

/** A switch bound to a `weApp.session` member and its setter. */
const sessionSwitch = (label: string, member: 'devTools' | 'testPeople'): SchemaNode => ({
  type: 'we-switch',
  props: {
    label,
    checked: { $: `weApp.session.${member}` },
    onChange: {
      $invoke: `weApp.session.${member === 'devTools' ? 'setDevTools' : 'setTestPeople'}`,
      args: [{ $: 'event.detail' }],
    },
  },
});

const developerCard: SchemaNode = panelCard({
  children: [
    settingRow('Developer tools', {
      icon: 'code',
      sub: 'The schema test pages and render logging. Off, this build looks like a shipped app. Only ever here in a development build.',
      end: sessionSwitch('Developer tools', 'devTools'),
      divided: false,
    }),
    // Off until turned on: each puts people on screen who are not there. Put away with the tools.
    showIf('weApp.session.devTools', {
      type: 'Column',
      props: { gap: '0', width: '100%' },
      children: [
        settingRow('Test people', {
          icon: 'users',
          sub: 'Fake participants and cursors in a call, and pretend people on a weighed canvas.',
          end: sessionSwitch('Test people', 'testPeople'),
        }),
        settingRow('Mock people', {
          icon: 'user-plus',
          sub: 'Fake people who walk the sidebar and the canvas. Local to this device: nothing is sent to anyone.',
          end: [
            pill({ $: 'modules.live.mockPeopleCount ?? 0' }),
            smallButton('Add 4', { $invoke: 'modules.live.addMockPeople' }),
            {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'ghost',
                disabled: { $: '!modules.live.mockPeopleCount' },
                onClick: { $invoke: 'modules.live.removeMockPeople' },
              },
              children: ['Remove all'],
            },
          ],
        }),
      ],
    }),
  ],
});

export const advancedArea: Omit<RouteSchema, 'path'> = weArea(
  [
    group('Hosting', 'weApp.runtime.canManageHosting', [hostingCard, hostingWizard]),
    group('Camera & microphone', 'modules.call', [cameraCard]),
    group('Network', NETWORK, [networkCard]),
    group('Developer', 'weApp.session.devFeatures', [developerCard]),
  ],
  { ...hostingLocalState, ...networkLocalState, ...loggingLocalState, ...executorSettingsLocalState },
);
