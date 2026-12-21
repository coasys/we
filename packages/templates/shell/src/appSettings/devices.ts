/**
 * Devices: this device, and the other devices that act as you.
 *
 * WE's own drawing of Settings' Devices page: the same stores (`weApp.devices`, `weApp.keys`) and the
 * same actions, as cards of rows. The rows ask exactly what Settings' device rows ask before offering
 * a button (`deviceRow` in `IdentitySettingsPages.ts`); keep the two in step. The rare steps of the
 * master key (accept it, send it, ask for it) and the requests other devices make are Settings' own
 * cards, drawn as they are. This device's own settings stay on their page (`/devices/this`).
 */
import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';

import {
  addDeviceButton,
  addServerForm,
  encMismatchWarning,
  identityProblem,
  masterKeyCards,
  requestList,
  servingFootnote,
  servingList,
  servingProblem,
  sessionEndedNotice,
  unlinkThisComputerConfirm,
} from '../IdentitySettingsPages.ts';
import { panelCard, pill, tileIcon, words } from '../spaces/panelParts.ts';
import { linesRow } from './account.ts';
import { settingRow, smallButton, statusBadge, weArea } from './parts.ts';

const DEVICES = 'weApp.devices.devices';
const OTHERS = `filter(${DEVICES}, { thisDevice: false })`;
const THIS = `find(${DEVICES}, { thisDevice: true })`;

/** While any change to the identity runs, every button that starts one is off. */
const BUSY = { $: 'weApp.keys.busy || weApp.devices.unlinking' };

const shown = (condition: string, then: SchemaNode, otherwise?: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then, ...(otherwise ? { else: otherwise } : {}) },
});

const fine = (text: string, color = 'text-muted'): SchemaNode =>
  words([{ $: text }], { fontSize: '100', color, lineHeight: '1.45', overflowWrap: 'normal' });

/** A row's button: outlined, or outlined in the danger tone. Off while a change runs. */
const rowButton = (label: string, onClick: SchemaProp, tone?: string): SchemaNode => {
  const button = smallButton(label, onClick, tone ? { tone } : {});
  return { ...button, props: { ...button.props, disabled: BUSY } };
};

// ─── This device ────────────────────────────────────────────────────────────────

/** Naming a device: any linked device may name itself; naming another needs the master key here. */
const canRename = (device: string) =>
  `!${device}.revoked && !weApp.devices.encMismatch && (weApp.devices.canManage || (${device}.thisDevice && weApp.keys.canChange))`;

/** Removing a device: this computer leaves by itself; another device's removal needs the master key. */
const canUnlink = (device: string) =>
  `${device}.canUnlink && (weApp.devices.canManage || (${device}.thisDevice && weApp.keys.canChange))`;

const thisDeviceCard: SchemaNode = panelCard({
  props: { gap: 'peers' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', wrap: true, width: '100%' },
      children: [
        tileIcon({ $: 'weApp.devices.serving.icon' }, 'accent'),
        {
          type: 'Column',
          props: { gap: '0', flex: '1 1 10rem', minWidth: '0' },
          children: [
            words([{ $: "'This ' + weApp.devices.deviceNoun" }], { variant: 'overline', color: 'text-muted' }),
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center', minWidth: '0' },
              children: [
                words([{ $: 'weApp.session.host ? weApp.session.host.name : weApp.devices.serving.label' }], {
                  fontSize: '400',
                  fontWeight: 'medium',
                  truncate: true,
                }),
                shown(`${THIS} && ${canRename(THIS)}`, {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    square: true,
                    label: 'Rename',
                    disabled: BUSY,
                    onClick: { $invoke: 'weApp.devices.rename', args: [{ $: `${THIS}.keyId` }] },
                  },
                  children: [{ type: 'we-icon', props: { name: 'pencil-simple', size: 'xs' } }],
                }),
              ],
            },
            shown(
              "weApp.devices.serving.subtitle != ''",
              words([{ $: 'weApp.devices.serving.subtitle' }], { fontSize: '100', color: 'text-muted' }),
            ),
          ],
        },
        shown(
          THIS,
          statusBadge({ $: `${THIS}.status` }, { $: `${THIS}.revoked || ${THIS}.unlinked ? 'neutral' : 'success'` }),
        ),
      ],
    },
    settingRow('Advanced', {
      sub: 'Hosting, network, languages and logs, for when something’s wrong',
      end: smallButton(
        'Open',
        { $invoke: 'navigation.navigate', args: ['/devices/this'] },
        { icon: 'caret-right', variant: 'outline' },
      ),
    }),
    shown(
      `${THIS} && ${canUnlink(THIS)}`,
      settingRow(
        { $: "'Remove this ' + weApp.devices.deviceNoun" },
        {
          sub: 'It leaves your identity and is signed out. What it did before stays yours.',
          end: rowButton('Remove', { $invoke: 'weApp.devices.unlink', args: [{ $: `${THIS}.keyId` }] }, 'danger'),
        },
      ),
    ),
  ],
});

// ─── Your other devices ─────────────────────────────────────────────────────────

const deviceRow: SchemaNode = linesRow(
  { $: 'device.label' },
  [
    shown("device.subtitle != ''", fine('device.subtitle')),
    // A master key sent and not yet taken: pending, not a problem.
    shown("!device.revoked && device.holdsMaster == 'offered'", fine('device.master')),
    // A removed device that may still hold the master key: a warning, with the way out at the end.
    shown("(device.revoked || device.unlinked) && device.master != ''", fine('device.master', 'warning-text')),
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', wrap: true },
      children: [
        words([{ $: 'device.status' }], {
          fontSize: '100',
          color: { $: "device.revoked || device.unlinked ? 'text-muted' : 'success-text'" },
        }),
        shown("!device.revoked && device.holdsMaster == 'yes'", pill({ $: 'device.master' }, { tone: 'accent' })),
        shown('device.bot', pill('Bot')),
      ],
    },
  ],
  {
    icon: { $: 'device.icon' },
    divided: { $: `device.keyId != first(${OTHERS}).keyId` },
    end: [
      shown(
        canRename('device'),
        rowButton('Rename', { $invoke: 'weApp.devices.rename', args: [{ $: 'device.keyId' }] }),
      ),
      shown(
        canUnlink('device'),
        rowButton('Remove', { $invoke: 'weApp.devices.unlink', args: [{ $: 'device.keyId' }] }, 'danger'),
      ),
      shown(
        'device.canRevoke && weApp.devices.canManage',
        rowButton('Lost or stolen…', { $invoke: 'weApp.devices.revoke', args: [{ $: 'device.keyId' }] }, 'danger'),
      ),
      shown(
        'device.rotateMaster && weApp.devices.canRotateMaster',
        rowButton('Rotate master key', { $invoke: 'weApp.devices.rotateMaster' }),
      ),
    ],
  },
);

const otherDevicesCard: SchemaNode = shown(
  'weApp.session.identityCapabilities.devices',
  panelCard({
    title: 'Your other devices',
    sub: 'Each holds its own copy of your key. Removing one signs it out, and what it did before stays yours. Lost or stolen… also stops trusting what it did after a time you choose.',
    children: [
      shown(
        `count(${OTHERS})`,
        { type: '$each', props: { items: { $: OTHERS }, as: 'device' }, children: [deviceRow] },
        words(['No other devices yet.'], {
          fontSize: '100',
          color: 'text-muted',
          loading: { $: '!answered(weApp.devices.devicesStatus) && !!weApp.keys.did' },
        }),
      ),
      // Linking needs the master key here.
      shown('weApp.devices.canManage', { type: 'Row', props: { pt: 'item' }, children: [addDeviceButton] }),
    ],
  }),
  panelCard({
    title: 'Your other devices',
    tag: pill('Coming soon'),
    sub: 'Each holds its own copy of your key. Link a phone, a host or a bot, and remove one you no longer use.',
    children: [],
  }),
);

// ─── Which device serves you ────────────────────────────────────────────────────

const servingCard: SchemaNode = shown(
  'weApp.devices.canSwitch',
  panelCard({
    title: 'Which device serves you',
    sub: 'Open your spaces from this computer or from a host you run.',
    children: [servingProblem, servingList, addServerForm, servingFootnote],
  }),
);

export const devicesArea: Omit<RouteSchema, 'path'> = weArea([
  identityProblem,
  encMismatchWarning,
  sessionEndedNotice,
  thisDeviceCard,
  requestList,
  ...masterKeyCards,
  otherDevicesCard,
  servingCard,
  unlinkThisComputerConfirm,
]);
