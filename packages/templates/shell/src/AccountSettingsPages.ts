/**
 * Settings → Account, Devices and access: who you are, how you get in, what acts as you.
 *
 * The person's account is part of the app rather than a site beside it, so its pages sit in Settings
 * with everything else. Much of it waits on an identity backend (`weApp.session.identityCapabilities`):
 * those parts are drawn in full and marked "Coming soon" (`comingSoon` in `@we/schema-kit`), and each
 * lights up by itself when the backend in use can do it. The parts of a hosted account (its password,
 * passkeys, signing out its sessions, closing it) and exporting your data are not drawn yet: no
 * backend has them, and the desktop app has no account to change. Security has no recovery phrase
 * card: the words are shown once, and restoring with them is on Devices (`restoreButton`).
 */
import type { SchemaNode } from '@we/schema-shared';
import { comingSoon, confirmModal, GUEST_LOGOUT_FLAG, guestLogoutQuestion, logOutOrAskGuest } from '@we/template-kit';

import { accountSettings } from './AccountSettings.schema.ts';
import { cloudUsageCard, peopleCard, signupsCard } from './CloudSettingsPages.ts';
import { hostCredits, hostSection } from './HostSettings.schema.ts';
import {
  addDeviceButton,
  addServerForm,
  deviceList,
  deviceListFootnote,
  encMismatchWarning,
  identityProblem,
  keyLogSummary,
  makeIdentityCard,
  masterKeyCards,
  requestList,
  rotateMasterButton,
  servingFootnote,
  servingList,
  servingProblem,
  sessionEndedNotice,
  unlinkThisComputerConfirm,
} from './IdentitySettingsPages.ts';
import { profileEditor } from './Profile.schema.ts';
import { mcpServer } from './RuntimeSettings.schema.ts';

/**
 * The hosting index's hosts, to pick one instead of typing its address. Nothing is read until the
 * person asks; when the index does not answer, one line says so and the address field below stays.
 */
const hostPicker: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    // The one deliberate fixed entry: a notice, not a host (no button, nothing fills the address).
    // It goes when the Coasys platform lists itself in the hosting index.
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', p: '300', bg: 'surface', r: 'surface', border: '1px solid border' },
      children: [
        {
          type: 'Column',
          props: { flex: '1', minWidth: '0' },
          children: [
            { type: 'we-text', children: ['Coasys cloud'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: ['Hosting run by Coasys.'],
            },
          ],
        },
        { type: 'we-badge', props: { tone: 'neutral', size: 'sm' }, children: ['Coming soon'] },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.devices.hostDirectory.state == 'idle'" },
        then: {
          type: 'Row',
          children: [
            {
              type: 'we-button',
              props: { variant: 'soft', size: 'sm', onClick: { $invoke: 'weApp.devices.findHosts' } },
              children: ['Find a host'],
            },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.devices.hostDirectory.state == 'loading'" },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
            { type: 'we-text', props: { color: 'text-muted' }, children: ['Looking for hosts…'] },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.devices.hostDirectory.state == 'offline'" },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            {
              type: 'we-text',
              props: { color: 'text-muted' },
              children: ["Can't reach the host list. Type an address instead."],
            },
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.devices.findHosts' } },
              children: ['Try again'],
            },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: {
          $: "weApp.devices.hostDirectory.state == 'listed' && weApp.devices.hostDirectory.hosts.length == 0",
        },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            { type: 'we-text', props: { color: 'text-muted' }, children: ['No hosts are listed yet.'] },
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.devices.findHosts' } },
              children: ['Try again'],
            },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: {
          $: "weApp.devices.hostDirectory.state == 'listed' && weApp.devices.hostDirectory.hosts.length > 0",
        },
        then: {
          type: 'Column',
          props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
          children: [
            {
              type: '$each',
              props: { items: { $: 'weApp.devices.hostDirectory.hosts' }, as: 'listed' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', p: '300' },
                  children: [
                    {
                      type: 'Column',
                      props: { flex: '1', minWidth: '0' },
                      children: [
                        {
                          type: 'we-text',
                          props: { overflowWrap: 'anywhere' },
                          children: [{ $: 'listed.label' }],
                        },
                        // A host picks its own name, so its address always shows.
                        {
                          type: 'we-text',
                          props: { variant: 'footnote', color: 'text-muted', truncate: true },
                          children: [{ $: 'listed.address' }],
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: "listed.detail != ''" },
                            then: {
                              type: 'we-text',
                              props: { variant: 'footnote', color: 'text-muted', truncate: true },
                              children: [{ $: 'listed.detail' }],
                            },
                          },
                        },
                      ],
                    },
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'listed.featured' },
                        then: { type: 'we-badge', props: { tone: 'success', size: 'sm' }, children: ['Coasys'] },
                      },
                    },
                    {
                      type: 'we-button',
                      props: {
                        variant: 'soft',
                        size: 'sm',
                        loading: { $: 'weApp.keys.busy' },
                        disabled: { $: 'weApp.keys.busy' },
                        onClick: { $invoke: 'weApp.devices.addCloudDevice', args: [{ $: 'listed.address' }] },
                      },
                      children: ['Add'],
                    },
                  ],
                },
              ],
            },
          ],
        },
      },
    },
  ],
};

/** A capability of the identity backend, as `comingSoon` reads it. */
const can = (name: string) => ({ $: `weApp.session.identityCapabilities.${name}` });

const heading = (title: string, blurb: string): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] },
    { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [blurb] },
  ],
});

/** A row of buttons that would act, drawn for a preview. */
const actions = (...labels: string[]): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', wrap: true },
  children: labels.map((label) => ({
    type: 'we-button',
    props: { variant: 'soft', size: 'sm' },
    children: [label],
  })),
});

// ─── Profile ────────────────────────────────────────────────────────────────────

/** Your identifier, with a way to copy it. */
const identifier: SchemaNode = {
  type: 'Card',
  props: { bg: 'surface', gap: 'related' },
  children: [
    { type: 'we-text', props: { variant: 'label', color: 'text-muted' }, children: ['Identifier'] },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'we-text',
          props: { fontFamily: 'mono', truncate: true, flex: '1', minWidth: '0' },
          // Who I am: the person once they have made an identity, this device's own key before then.
          // The last of `identity.ownDids`, the one answer the host gives everywhere.
          children: [{ $: 'last(identity.ownDids)' }],
        },
        {
          type: 'we-tooltip',
          props: { content: 'Copy' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                label: 'Copy identifier',
                onClick: {
                  $invoke: 'weApp.chrome.copy',
                  args: [{ $: 'last(identity.ownDids)' }, 'Identifier'],
                },
              },
              children: [{ type: 'we-icon', props: { name: 'copy' } }],
            },
          ],
        },
      ],
    },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-muted' },
      // Spaces show a person by their identity, whichever device signed what they wrote.
      children: [
        {
          $: "weApp.keys.did ? 'Shared by all your devices. Spaces show you by it, whichever device you write from.' : 'This device’s key. Spaces show you by it.'",
        },
      ],
    },
  ],
};

const avatar: SchemaNode = {
  type: 'EditableImage',
  props: {
    src: { $: 'identity.ownProfile.avatar' },
    alt: 'Profile picture',
    fit: 'cover',
    width: '96px',
    height: '96px',
    r: 'avatar',
    placeholderIcon: 'user',
    uploadLabel: 'Add photo',
    editLabel: 'Change photo',
    fontSize: '200',
    onImageChange: { $invoke: 'identity.setOwnProfileImage', args: ['avatar', { $: 'arg' }] },
    onImageRemove: { $invoke: 'identity.setOwnProfileImage', args: ['avatar', null] },
  },
};

/*
  The identifier waits behind Advanced: a person is their name and picture on this page, and the
  identifier is for whoever needs to paste it somewhere (a developer, a support question).
*/
const advancedIdentifier: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers' },
  $localState: { showAdvanced: { type: 'boolean', initial: false, persist: 'settings.profile.advanced' } },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center', ax: 'between' },
      children: [
        {
          type: 'Column',
          props: { gap: 'tight' },
          children: [
            { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Advanced'] },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: ['Show your identifier so you can copy it.'],
            },
          ],
        },
        {
          type: 'we-switch',
          props: {
            checked: { $: 'local.showAdvanced' },
            onChange: { $setLocal: 'showAdvanced', value: { $: 'event.detail' } },
          },
        },
      ],
    },
    { type: '$if', props: { condition: { $: 'local.showAdvanced' }, then: identifier } },
  ],
};

/** The picture you change, as Profile draws it: WE's own Account area draws it too. */
export { avatar as profilePicture };

export const profilePage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    heading('Profile', 'What other people see in spaces and on your messages.'),
    { type: 'Row', props: { gap: 'group', ay: 'center' }, children: [avatar] },
    profileEditor,
    advancedIdentifier,
  ],
};

// ─── Security ───────────────────────────────────────────────────────────────────

export const securityPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    heading('Security', 'How you protect and recover your identity.'),
    identityProblem,
    makeIdentityCard,
    comingSoon({
      available: can('masterKey'),
      icon: 'key',
      title: 'Master key',
      description: 'Links and removes your devices. Keep it on a device you trust.',
      preview: [actions('Send to a device', 'Rotate')],
      children: [{ type: 'Row', props: { gap: 'related', wrap: true }, children: [rotateMasterButton] }],
    }),
    comingSoon({
      available: can('keyLog'),
      icon: 'scroll',
      title: 'Key log',
      description: 'Every change to your devices and keys, in order. Anyone can check it.',
      preview: [actions('View log', 'Export')],
      children: keyLogSummary,
    }),
  ],
};

// ─── Plan & usage ───────────────────────────────────────────────────────────────

export const planPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    heading('Plan & usage', 'What your account includes, and how much of it you have used.'),
    // A hosted node's balance, where the operator charges for it; nothing elsewhere.
    hostCredits,
    comingSoon({
      available: can('plan'),
      icon: 'chart-bar',
      title: 'Usage',
      description: 'How much AI your account has used this month, and by which of your bots.',
      preview: [{ type: 'we-progress-bar', props: { value: 0, max: 100, label: 'AI runs' } }],
    }),
    comingSoon({
      available: can('billing'),
      icon: 'credit-card',
      title: 'Plans & billing',
      description: 'More AI, more devices, a cloud device of your own.',
      preview: [actions('See plans')],
    }),
  ],
};

// ─── Log out ────────────────────────────────────────────────────────────────────

/**
 * Logging out, as the action at the foot of Settings' nav rather than a page of its own: a page whose
 * only content is the button was a click spent getting to the click.
 *
 * One-way for a guest — see the sidebar's logout, which says why. Told before it happens, not
 * refused: a guest may genuinely want to leave. The flag sits on this node so the button and the
 * dialog share it.
 *
 * Where this computer keeps the master key and another device keeps it too, log out asks whether to
 * remove it here. Where this is the only copy, which the custody service would refuse to remove, it
 * signs out without asking. A removal refused anyway is said in the custody window ("Nothing was
 * removed"), and log out still goes ahead, keeping the key. A removal that did not finish (the record
 * write or the inbox acknowledgement was not answered) keeps the window on its remove screen to try
 * again; closing the window stays signed in.
 */
export const logOutAction: SchemaNode = {
  type: 'Column',
  $localState: {
    [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false },
    confirmMasterLogout: { type: 'boolean', initial: false },
  },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        width: '100%',
        ax: 'start',
        color: 'danger-text',
        onClick: {
          $if: {
            condition: { $: '!weApp.session.isGuest && weApp.devices.canRemoveMaster' },
            then: { $setLocal: 'confirmMasterLogout', value: true },
            else: logOutOrAskGuest,
          },
        },
      },
      children: [
        { type: 'we-icon', props: { name: 'sign-out' } },
        { type: 'we-text', children: ['Log out'] },
      ],
    },
    guestLogoutQuestion,
    confirmModal({
      open: { $: 'local.confirmMasterLogout' },
      close: { $setLocal: 'confirmMasterLogout', value: false },
      title: 'Remove master key from this computer?',
      body: 'Your other devices with the master key, and your recovery phrase, can still add and remove devices.',
      detail: "Keep it if this is your computer and you'll sign in here again.",
      tone: 'accent',
      confirmLabel: 'Remove and sign out',
      confirm: {
        $invoke: 'weApp.devices.removeMaster',
        onSuccess: [
          {
            $if: {
              condition: { $: "result != 'cancelled'" },
              then: { $invoke: 'weApp.session.logout' },
            },
          },
        ],
      },
      cancelLabel: 'Keep and sign out',
      cancel: [{ $setLocal: 'confirmMasterLogout', value: false }, { $invoke: 'weApp.session.logout' }],
    }),
  ],
};

/**
 * Leaving the host this session is on, from Settings, to pick another or add one by address.
 *
 * Only on a hosted session: where the executor is this computer's there is no host to leave. The same
 * on a password session and a device-key one, which is why it reads `hosted` and not `host`: only a
 * password session knows the host's name. It signs out (`weApp.session.changeHost`) and lands on the
 * choice of hosts. Nothing is cleared that the person did not choose: the hosts they added stay listed.
 */
export const changeHostAction: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.session.hosted' },
    then: {
      type: 'Column',
      $localState: { confirmChangeHost: { type: 'boolean', initial: false } },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            width: '100%',
            ax: 'start',
            onClick: { $setLocal: 'confirmChangeHost', value: true },
          },
          children: [
            { type: 'we-icon', props: { name: 'arrows-left-right' } },
            { type: 'we-text', children: ['Change host'] },
          ],
        },
        confirmModal({
          open: { $: 'local.confirmChangeHost' },
          close: { $setLocal: 'confirmChangeHost', value: false },
          title: 'Change host?',
          body: "You'll be signed out of this host. Then pick another host, or add one by its address.",
          detail: 'Your spaces stay on this host.',
          tone: 'accent',
          confirmLabel: 'Change host',
          cancelLabel: 'Stay',
          confirm: { $invoke: 'weApp.session.changeHost' },
        }),
      ],
    },
  },
};

// ─── Devices ────────────────────────────────────────────────────────────────────

/** The device serving this session — the one Settings can always say something about. */
const thisDeviceRow: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    width: '100%',
    onClick: { $invoke: 'navigation.navigate', args: ['/devices/this'] },
  },
  children: [
    {
      type: 'Card',
      props: { bg: 'surface', width: '100%', hoverProps: { bg: 'surface-hover' } },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center', ax: 'between' },
          children: [
            {
              type: 'Row',
              props: { gap: 'peers', ay: 'center' },
              children: [
                { type: 'we-icon', props: { name: { $: 'weApp.devices.serving.icon' }, size: 'md' } },
                {
                  type: 'Column',
                  props: { gap: '0' },
                  children: [
                    {
                      type: 'we-text',
                      props: { fontWeight: 'semibold' },
                      children: [{ $: 'weApp.session.host ? weApp.session.host.name : weApp.devices.serving.label' }],
                    },
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-muted' },
                      children: [{ $: 'weApp.devices.serving.subtitle' }],
                    },
                  ],
                },
              ],
            },
            { type: 'we-icon', props: { name: 'caret-right', color: 'text-faint' } },
          ],
        },
      ],
    },
  ],
};

export const devicesPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    heading('Devices', 'This computer and the devices you link to it.'),
    identityProblem,
    encMismatchWarning,
    sessionEndedNotice,
    thisDeviceRow,
    requestList,
    ...masterKeyCards,
    comingSoon({
      available: can('devices'),
      icon: 'devices',
      title: 'Your devices',
      description:
        'Remove a device you still have or no longer use. If one was lost or stolen, choose "Lost or stolen…" instead.',
      preview: [actions('Remove device')],
      children: [deviceList, deviceListFootnote, unlinkThisComputerConfirm],
    }),
    comingSoon({
      // Linking needs the master key here: `canManage` is the backend's `linkDevice` and this
      // computer holding the key.
      available: { $: 'weApp.devices.canManage' },
      icon: 'qr-code',
      title: 'Link a device',
      description:
        'Enter the code the new device shows, or send a link to a host or a bot. Then check that the code matches on both.',
      preview: [actions('Link a device')],
      children: [{ type: 'Row', children: [addDeviceButton] }],
    }),
    comingSoon({
      available: { $: 'weApp.devices.canAddCloudDevice' },
      icon: 'cloud',
      title: 'Add a hosted device',
      description: 'Keep a copy of your identity on a host you pick or name.',
      preview: [actions('Add a hosted device')],
      children: [
        {
          type: 'Column',
          props: { gap: 'related' },
          $localState: { cloudAddress: { type: 'string', initial: '' } },
          children: [
            hostPicker,
            {
              type: 'we-input',
              props: {
                label: 'Host address',
                placeholder: 'host.example.com',
                value: { $: 'local.cloudAddress' },
                onInput: { $setLocal: 'cloudAddress', value: { $: 'event.detail' } },
              },
            },
            {
              type: 'Row',
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    loading: { $: 'weApp.keys.busy' },
                    disabled: { $: "weApp.keys.busy || trim(local.cloudAddress) == ''" },
                    onClick: { $invoke: 'weApp.devices.addCloudDevice', args: [{ $: 'local.cloudAddress' }] },
                  },
                  children: ['Add a hosted device'],
                },
              ],
            },
          ],
        },
      ],
    }),
    cloudUsageCard,
    comingSoon({
      // The backend's `switchDevice` and a host that keeps the account's servers.
      available: { $: 'weApp.devices.canSwitch' },
      icon: 'arrows-left-right',
      title: 'Which device serves you',
      description: 'Open your spaces from this computer or from a host you run.',
      preview: [actions('Switch device')],
      children: [servingProblem, servingList, addServerForm, servingFootnote],
    }),
  ],
};

/** Settings for the device serving this session. Its expert parts wait behind Advanced. */
export function thisDevicePage(advanced: SchemaNode[]): SchemaNode {
  return {
    type: 'Column',
    props: { gap: 'group' },
    $localState: { showAdvanced: { type: 'boolean', initial: false, persist: 'settings.device.advanced' } },
    children: [
      {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'navigation.navigate', args: ['/devices'] } },
        children: [{ type: 'we-icon', props: { name: 'caret-left' } }, 'Devices'],
      },
      heading('This device', "Settings for the computer or host you're using now."),
      hostSection,
      signupsCard,
      peopleCard,
      accountSettings,
      /*
        In view rather than under Advanced: the executor on this device runs it, and connecting an
        agent to it is something a person sets out to do. Absent where the app does not start its
        own executor — there is no server here to configure.
      */
      mcpServer,
      {
        type: 'Row',
        props: { gap: 'peers', ay: 'center', ax: 'between' },
        children: [
          {
            type: 'Column',
            props: { gap: 'tight' },
            children: [
              { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Advanced'] },
              {
                type: 'we-text',
                props: { variant: 'footnote', color: 'text-muted' },
                children: ['Network, languages, logs and the rest of what runs underneath.'],
              },
            ],
          },
          {
            type: 'we-switch',
            props: {
              checked: { $: 'local.showAdvanced' },
              onChange: { $setLocal: 'showAdvanced', value: { $: 'event.detail' } },
            },
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: 'local.showAdvanced' },
          then: { type: 'Column', props: { gap: '600' }, children: advanced },
        },
      },
    ],
  };
}
