/**
 * The identity's own pages in Settings: the key log, the device list, and the way to make an
 * identity on a computer that started without one.
 *
 * Every word on a row comes worded from the stores (`weApp.keys.keyLog`, `weApp.devices.devices`),
 * so these nodes only arrange.
 * Nothing here changes the identity itself: the buttons ask the backend for a change, which asks the
 * person wherever it keeps the master key and signs there, and the lists are read again when it ends.
 */
import type { SchemaNode } from '@we/schema-shared';
import { confirmModal } from '@we/template-kit';

/**
 * Why the last read or change of the identity failed, where it failed. A change resolves rather than
 * throwing (`identityStore.open`), so without this a refused one would leave the person with a
 * button that stopped spinning and nothing else.
 *
 * Two independent notices. The identity uses a newer version of Coasys than this one (in its status,
 * or a change was refused for it): the warning says so. A newer-format refusal never reaches
 * `weApp.keys.error` or `weApp.devices.error`, so an error left there is a different failure and shows
 * too, beside the warning.
 */
export const identityProblem: SchemaNode = {
  type: '$if',
  props: {
    // Nothing at all when there is no problem, so the page's own gaps stay as they are.
    condition: {
      $: "weApp.keys.newerFormat || weApp.devices.newerFormat || weApp.keys.error != '' || weApp.devices.error != ''",
    },
    then: {
      type: 'Column',
      props: { gap: 'related' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.keys.newerFormat || weApp.devices.newerFormat' },
            then: {
              type: 'we-alert',
              props: { tone: 'warning' },
              children: [
                { type: 'we-text', props: { variant: 'label' }, children: ['Update Coasys on this device'] },
                'This identity uses a newer version of Coasys. Install the latest Coasys on this device to use it.',
              ],
            },
          },
        },
        {
          type: '$if',
          props: {
            condition: { $: "weApp.keys.error != '' || weApp.devices.error != ''" },
            then: {
              type: 'we-alert',
              props: { tone: 'danger' },
              children: [{ $: "weApp.keys.error != '' ? weApp.keys.error : weApp.devices.error" }],
            },
          },
        },
      ],
    },
  },
};

/**
 * This computer lost the key that opens what is sent to it (`weApp.devices.encMismatch`): no master key
 * and no device names reach it, so the only way on is to revoke it and link it again. The words are
 * the custody service's own (`ENC_MISMATCH` in ad4m's `ad4m-custody/src/service.rs`), so the identity
 * window and this page say the same thing.
 */
export const encMismatchWarning: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.devices.encMismatch' },
    then: {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        'This computer has lost the key that opens your master key and your device list, so it can no longer receive either. On a device that holds your master key, revoke this computer, then link it again.',
      ],
    },
  },
};

const heading = (title: string, blurb: string, action?: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { gap: 'group', ay: 'start', ax: 'between', wrap: true },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight', flex: '1 1 320px', minWidth: '0' },
      children: [
        { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] },
        { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [blurb] },
      ],
    },
    ...(action ? [action] : []),
  ],
});

const footnote = (icon: string, text: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center' },
  children: [
    { type: 'we-icon', props: { name: icon, color: 'text-faint' } },
    { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [text] },
  ],
});

const back = (label: string, path: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'ghost',
    size: 'sm',
    alignSelf: 'start',
    onClick: { $invoke: 'navigation.navigate', args: [path] },
  },
  children: [{ type: 'we-icon', props: { name: 'caret-left' } }, label],
});

/**
 * One row of a list card: an icon disc, a title over its detail lines, and whatever sits at the end.
 *
 * The text may shrink, but not below 12rem: short of that, the end (badges and buttons) wraps onto
 * a line of its own, kept to the right, and wraps within itself if it is wider than that. Without
 * the floor a long badge took every pixel and left the name one letter per line. A badge never
 * wraps its own words (`we-badge`), so a sentence goes in the detail lines, not at the end.
 */
function listRow(
  icon: SchemaNode,
  title: SchemaNode,
  detail: SchemaNode | SchemaNode[],
  end: SchemaNode[],
): SchemaNode {
  return {
    type: 'Row',
    props: {
      gap: 'group',
      ay: 'center',
      wrap: true,
      /* pinned: no family: settings row inset */ px: '400',
      /* pinned: no family: settings row inset */ py: '300',
      borderBottom: '1px solid border',
    },
    children: [
      icon,
      {
        type: 'Column',
        props: { gap: 'tight', flex: '1 1 12rem', minWidth: '0' },
        children: [title, ...(Array.isArray(detail) ? detail : [detail])],
      },
      {
        type: 'Row',
        props: { gap: 'group', ay: 'center', ax: 'end', wrap: true, ml: 'auto', flex: '0 1 auto', minWidth: '0' },
        children: end,
      },
    ],
  };
}

// ─── Key log ────────────────────────────────────────────────────────────────────

const keyLogRow: SchemaNode = listRow(
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center', flexShrink: '0' },
    children: [
      {
        type: 'we-text',
        props: { fontFamily: 'mono', variant: 'footnote', color: 'text-muted', minWidth: '28px' },
        children: [{ $: 'event.position' }],
      },
      {
        type: 'we-icon',
        props: { name: { $: 'event.icon' }, color: { $: "event.icon == 'prohibit' ? 'danger-text' : 'accent-text'" } },
      },
    ],
  },
  { type: 'we-text', children: [{ $: 'event.title' }] },
  { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [{ $: 'event.detail' }] },
  [
    {
      type: 'we-tooltip',
      props: { content: { $: 'event.hash' } },
      children: [
        {
          type: 'we-text',
          props: { fontFamily: 'mono', variant: 'footnote', color: 'text-muted' },
          children: [{ $: 'event.hashShort' }],
        },
      ],
    },
  ],
);

/** The log itself, newest first. */
export const keyLogList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.keys.keyLog)' },
    then: {
      type: 'Column',
      props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
      children: [
        {
          type: '$each',
          props: { items: { $: 'weApp.keys.keyLog' }, as: 'event' },
          children: [keyLogRow],
        },
      ],
    },
    else: {
      type: 'we-text',
      props: { color: 'text-muted', loading: { $: '!answered(weApp.keys.keyLogStatus)' } },
      children: ['No key log yet. Create your identity on a computer that can keep your master key.'],
    },
  },
};

export const keyLogPage: SchemaNode = {
  type: 'Column',
  props: { gap: 'group' },
  children: [
    back('Security', '/security'),
    heading('Key log', 'Every change to your devices and keys, in order. Anyone can check it. No one can rewrite it.'),
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.keys.forked' },
        then: {
          type: 'we-alert',
          props: { tone: 'danger' },
          children: [
            'There are two different key logs for your identity. This computer keeps its own and makes no changes until this is resolved.',
          ],
        },
      },
    },
    keyLogList,
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.keys.status.head' },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center', wrap: true },
          children: [
            { type: 'we-icon', props: { name: 'seal-check', color: 'success-text' } },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: [{ $: '`Confirmed by the identity store up to #${weApp.keys.status.head.seq}.`' }],
            },
          ],
        },
      },
    },
    footnote('lock', 'The public log lists only keys. Names show only on your devices.'),
  ],
};

/** On Security: where the key log is, and how long it is. */
export const keyLogSummary: SchemaNode[] = [
  {
    type: 'Row',
    props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true },
    children: [
      {
        type: 'we-text',
        props: { color: 'text-muted' },
        children: [{ $: "count(weApp.keys.keyLog) == 1 ? '1 entry' : `${count(weApp.keys.keyLog)} entries`" }],
      },
      {
        type: 'we-button',
        props: {
          variant: 'soft',
          size: 'sm',
          onClick: { $invoke: 'navigation.navigate', args: ['/security/key-log'] },
        },
        children: ['View log'],
      },
    ],
  },
];

/**
 * Making the identity later, for somebody who chose "Start now" at the first run, or finishing one
 * made here that is not published yet (`weApp.keys.pending`): nothing publishes it unasked. Only
 * where this app keeps master keys; elsewhere the identity is made in an app that does.
 */
export const makeIdentityCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.keys.canChange && answered(weApp.keys.statusStatus) && !weApp.keys.did' },
    then: {
      type: 'Card',
      props: { bg: 'surface', gap: 'peers' },
      children: [
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'sparkle', color: 'accent-text' } },
            {
              type: 'we-text',
              props: { fontWeight: 'semibold' },
              children: [{ $: "weApp.keys.pending ? 'Finish creating your identity' : 'Create your identity'" }],
            },
          ],
        },
        {
          type: 'we-text',
          props: { variant: 'body', color: 'text-muted' },
          children: [
            {
              $: "weApp.keys.pending ? 'Your identity is made on this computer but not published yet.' : 'No email or password needed. This computer becomes your first device and keeps your master key.'",
            },
          ],
        },
        {
          type: 'Row',
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                size: 'sm',
                loading: { $: 'weApp.keys.busy' },
                disabled: { $: 'weApp.keys.busy' },
                onClick: { $invoke: 'weApp.keys.makeIdentity' },
              },
              children: [{ $: "weApp.keys.pending ? 'Finish' : 'Create identity'" }],
            },
          ],
        },
      ],
    },
  },
};

/**
 * The email check, offered while the identity has no vouch note. Nothing is refused without one, so
 * the card only offers it; the address and the code are typed in the identity window, never here.
 */
export const checkEmailCard: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.keys.canCheckEmail' },
    then: {
      type: 'Card',
      props: { bg: 'surface', gap: 'peers' },
      children: [
        {
          type: 'Row',
          props: { gap: 'control', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'envelope-simple', color: 'accent-text' } },
            { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Check your email'] },
          ],
        },
        {
          type: 'we-text',
          props: { variant: 'body', color: 'text-muted' },
          children: [
            'We send a code to your email address. When you type it in, the identity store records that a person made this identity.',
          ],
        },
        {
          type: 'Row',
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                loading: { $: 'weApp.keys.busy' },
                disabled: { $: 'weApp.keys.busy' },
                onClick: { $invoke: 'weApp.keys.checkEmail' },
              },
              children: ['Check my email'],
            },
          ],
        },
      ],
    },
  },
};

// ─── Devices ────────────────────────────────────────────────────────────────────

const deviceRow: SchemaNode = listRow(
  {
    type: 'Row',
    props: {
      width: '40px',
      height: '40px',
      r: 'full',
      bg: 'surface-sunken',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
    },
    children: [{ type: 'we-icon', props: { name: { $: 'device.icon' } } }],
  },
  {
    type: 'we-text',
    // A name wraps between words, never inside one (typography defaults to `overflow-wrap: anywhere`).
    props: { color: { $: "device.revoked || device.unlinked ? 'text-muted' : 'text'" }, overflowWrap: 'normal' },
    children: [{ $: 'device.label' }],
  },
  [
    {
      type: '$if',
      props: {
        condition: { $: "device.subtitle != ''" },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted' },
          children: [{ $: 'device.subtitle' }],
        },
      },
    },
    // A master key sent and not yet taken is a sentence and pending, not a problem: a muted line that
    // wraps. As a badge it was drawn as a warning and, never wrapping, was cut off on a phone.
    {
      type: '$if',
      props: {
        condition: { $: "!device.revoked && device.holdsMaster == 'offered'" },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'text-muted', overflowWrap: 'normal' },
          children: [{ $: 'device.master' }],
        },
      },
    },
    // A revoked or unlinked device's copy of the master key is a sentence and a warning, so it is a
    // line that wraps rather than a badge (which never does).
    {
      type: '$if',
      props: {
        condition: { $: "(device.revoked || device.unlinked) && device.master != ''" },
        then: {
          type: 'we-text',
          props: { variant: 'footnote', color: 'warning-text', overflowWrap: 'normal' },
          children: [{ $: 'device.master' }],
        },
      },
    },
  ],
  [
    {
      type: '$if',
      props: {
        condition: { $: "!device.revoked && device.holdsMaster == 'yes'" },
        then: {
          type: 'we-badge',
          props: { tone: 'accent', size: 'sm' },
          children: [{ $: 'device.master' }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'device.bot' },
        then: { type: 'we-badge', props: { tone: 'neutral', size: 'sm' }, children: ['Bot'] },
      },
    },
    {
      // Plain text, not a badge: a pill beside the buttons reads as one more button.
      type: 'we-text',
      props: {
        variant: 'footnote',
        color: { $: "device.revoked || device.unlinked ? 'text-muted' : 'success-text'" },
        whiteSpace: 'nowrap',
      },
      children: [{ $: 'device.status' }],
    },
    {
      type: '$if',
      props: {
        // Any linked device may name itself; naming another needs the master key here. A name goes in
        // the private record, which a computer that lost its enc key cannot open.
        condition: {
          $: '!device.revoked && !weApp.devices.encMismatch && (weApp.devices.canManage || (device.thisDevice && weApp.keys.canChange))',
        },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            disabled: { $: 'weApp.keys.busy || weApp.devices.unlinking' },
            onClick: { $invoke: 'weApp.devices.rename', args: [{ $: 'device.keyId' }] },
          },
          children: ['Rename'],
        },
      },
    },
    {
      type: '$if',
      props: {
        // This computer's own key leaves signed by itself, with no master key, after the app's own
        // confirm: any linked computer that can sign changes may offer it. Another device's unlink
        // needs the master key here, and the confirm is the custody window's.
        condition: {
          $: 'device.canUnlink && (weApp.devices.canManage || (device.thisDevice && weApp.keys.canChange))',
        },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            disabled: { $: 'weApp.keys.busy || weApp.devices.unlinking' },
            onClick: { $invoke: 'weApp.devices.unlink', args: [{ $: 'device.keyId' }] },
          },
          children: [{ $: "device.thisDevice ? 'Remove this computer' : 'Remove device'" }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'device.canRevoke && weApp.devices.canManage' },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            tone: 'danger',
            disabled: { $: 'weApp.keys.busy || weApp.devices.unlinking' },
            onClick: { $invoke: 'weApp.devices.revoke', args: [{ $: 'device.keyId' }] },
          },
          children: ['Lost or stolen…'],
        },
      },
    },
    {
      // A revoked device whose copy of the master key still counts: rotating it is the way out.
      type: '$if',
      props: {
        condition: { $: 'device.rotateMaster && weApp.devices.canRotateMaster' },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            disabled: { $: 'weApp.keys.busy || weApp.devices.unlinking' },
            onClick: { $invoke: 'weApp.devices.rotateMaster' },
          },
          children: ['Rotate master key'],
        },
      },
    },
  ],
);

/** Every device key of the person, valid first. */
export const deviceList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(weApp.devices.devices)' },
    then: {
      type: 'Column',
      props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
      children: [
        { type: '$each', props: { items: { $: 'weApp.devices.devices' }, as: 'device' }, children: [deviceRow] },
      ],
    },
    else: {
      type: 'we-text',
      props: { color: 'text-muted', loading: { $: '!answered(weApp.devices.devicesStatus) && !!weApp.keys.did' } },
      children: ['No devices yet. Create your identity first.'],
    },
  },
};

/**
 * "Remove this computer?", raised by `weApp.devices.unlink` on this computer's own row. Dismissing it
 * unlinks nothing. Unlinking deletes a master key kept here, and the confirm says so. It adds a
 * warning when this computer keeps the only copy a linked device could use
 * (`weApp.devices.unlinkLeavesNoMaster`).
 */
export const unlinkThisComputerConfirm: SchemaNode = confirmModal({
  open: { $: 'weApp.devices.confirmingUnlink' },
  close: { $invoke: 'weApp.devices.cancelUnlink' },
  title: 'Remove this computer?',
  body: 'This computer leaves your identity and is signed out. Any master key kept here is deleted. What it did before stays yours.',
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.devices.unlinkLeavesNoMaster' },
        then: {
          type: 'we-alert',
          props: { tone: 'warning' },
          children: [
            'This computer has the only copy of your master key, and removing this computer deletes it. To keep it, send it to another device and accept it there first.',
          ],
        },
      },
    },
  ],
  confirmLabel: 'Remove this computer',
  cancelLabel: 'Cancel',
  confirm: { $invoke: 'weApp.devices.unlinkThisComputer' },
  busy: { $: 'weApp.devices.unlinking' },
});

/**
 * A button that opens one identity change. While any change runs every such button is off, and only
 * the one whose change it is (`running`, an expression over `weApp.keys.running`) spins.
 */
const stepButton = (
  label: string,
  invoke: string,
  running: string,
  variant = 'solid',
  args: unknown[] = [],
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant,
    size: 'sm',
    loading: { $: running },
    disabled: { $: 'weApp.keys.busy || weApp.devices.unlinking' },
    onClick: { $invoke: invoke, ...(args.length ? { args } : {}) },
  },
  children: [label],
});

/** `running` for a change of this kind (an `IdentityChange` kind, as `deviceStore` opens it). */
const runs = (kind: string) => `weApp.keys.running.kind == '${kind}'`;

/**
 * "Link a device", where this computer can sign one in: by the code a device shows, or a host or a
 * bot by a link this computer gives it.
 */
export const addDeviceButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.devices.canManage' },
    then: {
      type: 'Row',
      props: { gap: 'related', wrap: true },
      children: [
        stepButton('Enter link', 'weApp.devices.scanDevice', runs('scan-device')),
        stepButton('Link a host or phone', 'weApp.devices.addDevice', runs('add-device'), 'soft'),
        stepButton('Add a bot', 'weApp.devices.addBot', runs('add-bot'), 'soft'),
      ],
    },
  },
};

/** "Rotate master key": from the 12 words, on any device of the identity that takes them. */
export const rotateMasterButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.devices.canRotateMaster' },
    then: stepButton('Rotate master key', 'weApp.devices.rotateMaster', runs('rotate-master'), 'soft'),
  },
};

/** "Restore with recovery phrase": brings the identity back on a computer of none. */
export const restoreButton: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.devices.canRestore' },
    then: stepButton('Restore with recovery phrase', 'weApp.devices.restore', runs('restore'), 'soft'),
  },
};

/** Words a card shows: as written, or an expression where they name this device. */
type Words = string | { $: string };

/** "this computer" on the desktop, "this phone" on a phone, inside a sentence's expression. */
const THIS = "' + weApp.devices.deviceNoun + '";

/** A sentence naming this device: `this${THIS}` is "this computer" or "this phone". */
const naming = (sentence: string): Words => ({ $: `'${sentence}'` });

/** A card with an icon, a title, a sentence and its buttons. */
const stepCard = (icon: string, title: Words, text: Words, buttons: SchemaNode[]): SchemaNode => ({
  type: 'Card',
  props: { bg: 'surface', gap: 'peers' },
  children: [
    {
      type: 'Row',
      props: { gap: 'peers', ay: 'center' },
      children: [
        { type: 'we-icon', props: { name: icon, color: 'accent-text' } },
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: [title] },
      ],
    },
    { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [text] },
    { type: 'Row', props: { gap: 'related', wrap: true }, children: buttons },
  ],
});

const when = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});

/**
 * What this device can do about the master key and joining an identity: show its code to join
 * one, or bring it back from the 12 words; take the master key sent here, send one that did not go,
 * ask a device that keeps it, or delete one left behind by an unlink. Each waits for the person to
 * press it. Rotating the master key is Security's (`rotateMasterButton`); here only a device row offers
 * it, for a lost or stolen device.
 */
export const masterKeyCards: SchemaNode[] = [
  when(
    'weApp.devices.canShowCode || weApp.devices.canRestore',
    stepCard(
      'qr-code',
      'Link to another device',
      naming(
        `Show this ${THIS}’s code, then enter it on a device you already use. Lost all your devices? Use your recovery phrase.`,
      ),
      [
        when('weApp.devices.canShowCode', stepButton('Show code', 'weApp.devices.showCode', runs('show-code'))),
        restoreButton,
      ],
    ),
  ),
  when(
    'weApp.devices.masterWaiting',
    stepCard(
      'key',
      naming(`Master key sent to this ${THIS}`),
      naming(`Accept it so this ${THIS} can add and remove devices.`),
      [stepButton('Accept master key', 'weApp.devices.takeMaster', runs('take-master'))],
    ),
  ),
  when(
    'weApp.devices.recordOwed',
    stepCard('key', naming(`Finish setting up this ${THIS}`), 'Your device list wasn’t saved. Try again.', [
      stepButton('Finish setting up', 'weApp.devices.takeMaster', runs('take-master')),
    ]),
  ),
  when(
    'weApp.devices.masterUnsent',
    stepCard('key', 'Master key not sent', 'It hasn’t reached your other device yet.', [
      stepButton('Send master key', 'weApp.devices.sendMaster', runs('retry-send')),
    ]),
  ),
  when(
    'weApp.devices.masterLeft',
    stepCard('key', 'Master key still on this computer', 'This computer is unlinked, so delete the key it still has.', [
      // Not a step in the identity window: it deletes at once, and asks no unlock.
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          loading: { $: 'weApp.devices.deletingMaster' },
          disabled: { $: 'weApp.devices.deletingMaster || weApp.devices.unlinking' },
          onClick: { $invoke: 'weApp.devices.deleteMasterKey' },
        },
        children: ['Delete master key'],
      },
    ]),
  ),
  when(
    'weApp.devices.canAskMaster',
    stepCard(
      'key',
      naming(`No master key on this ${THIS}`),
      'Ask for it, then send it from a device that has it, in Settings > Devices.',
      [stepButton('Ask for master key', 'weApp.devices.askMaster', runs('ask-master'), 'soft')],
    ),
  ),
];

const requestRow: SchemaNode = listRow(
  {
    type: 'Row',
    props: {
      width: '40px',
      height: '40px',
      r: 'full',
      bg: 'surface-sunken',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
    },
    children: [{ type: 'we-icon', props: { name: { $: "request.kind == 'send-master' ? 'key' : 'prohibit'" } } }],
  },
  { type: 'we-text', children: [{ $: 'request.title' }] },
  { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [{ $: 'request.detail' }] },
  [
    stepButton(
      'Review',
      'weApp.devices.answerRequest',
      `${runs('answer-request')} && weApp.keys.running.id == request.id`,
      'solid',
      [{ $: 'request.id' }],
    ),
  ],
);

/** What your other devices asked, while this computer keeps the master key. */
export const requestList: SchemaNode = when('count(weApp.devices.requests)', {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Requests'] },
    {
      type: 'Column',
      props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
      children: [
        { type: '$each', props: { items: { $: 'weApp.devices.requests' }, as: 'request' }, children: [requestRow] },
      ],
    },
  ],
});

export const deviceListFootnote: SchemaNode = footnote(
  'lock',
  'Remove device signs it out, and what it did before stays yours. Lost or stolen… also stops trusting what it did after a time you choose. Only your devices can see device names.',
);

// ─── Which device serves you ────────────────────────────────────────────────────

/** This computer or a server, with Switch on the ones not serving now. */
const servingRow: SchemaNode = listRow(
  {
    type: 'Row',
    props: {
      width: '40px',
      height: '40px',
      r: 'full',
      bg: 'surface-sunken',
      ax: 'center',
      ay: 'center',
      flexShrink: '0',
    },
    children: [{ type: 'we-icon', props: { name: { $: 'server.icon' } } }],
  },
  { type: 'we-text', children: [{ $: 'server.name' }] },
  {
    type: 'we-text',
    props: { variant: 'footnote', color: 'text-muted', truncate: true },
    children: [{ $: 'server.subtitle' }],
  },
  [
    {
      type: '$if',
      props: {
        condition: { $: 'server.current' },
        then: { type: 'we-badge', props: { tone: 'success', size: 'sm' }, children: ['In use'] },
        else: {
          type: 'Row',
          props: { gap: 'tight', ay: 'center' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'server.canRemove' },
                then: {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    disabled: { $: 'weApp.devices.serverBusy' },
                    onClick: { $invoke: 'weApp.devices.removeServer', args: [{ $: 'server.id' }] },
                  },
                  children: ['Remove'],
                },
              },
            },
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                disabled: { $: 'weApp.devices.serverBusy' },
                onClick: { $invoke: 'weApp.devices.serveFrom', args: [{ $: 'server.id' }] },
              },
              children: ['Switch'],
            },
          ],
        },
      },
    },
  ],
);

/** The devices that can serve this session, the one serving now marked. */
export const servingList: SchemaNode = {
  type: 'Column',
  props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
  children: [{ type: '$each', props: { items: { $: 'weApp.devices.servers' }, as: 'server' }, children: [servingRow] }],
};

/** An address, then a login there with this computer's key; the server is listed once it lets it in. */
export const addServerForm: SchemaNode = {
  type: 'Column',
  props: { gap: 'related' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        {
          type: 'we-input',
          props: {
            flex: '1',
            minWidth: '0',
            label: 'Host address',
            placeholder: 'https://host.example:12000',
            value: { $: 'weApp.devices.serverAddress' },
            onInput: { $invoke: 'weApp.devices.setServerAddress', args: [{ $: 'event.detail' }] },
          },
        },
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            loading: { $: 'weApp.devices.serverBusy' },
            disabled: { $: "weApp.devices.serverBusy || weApp.devices.serverAddress == ''" },
            onClick: { $invoke: 'weApp.devices.addServer' },
          },
          children: ['Add host'],
        },
      ],
    },
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-muted' },
      children: ['Use an https:// address. http:// works only for a host on this computer.'],
    },
    {
      type: '$if',
      props: {
        condition: { $: "weApp.devices.serverError != ''" },
        then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: 'weApp.devices.serverError' }] },
      },
    },
  ],
};

/** The chosen server is not serving this session: this computer serves instead, and why. */
export const servingProblem: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "weApp.devices.servingProblem != ''" },
    then: { type: 'we-alert', props: { tone: 'warning' }, children: [{ $: 'weApp.devices.servingProblem' }] },
  },
};

/** The server ended this session — most often because this device was removed — and the way back. */
export const sessionEndedNotice: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.devices.sessionEnded' },
    then: {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [
        {
          type: 'Column',
          props: { gap: 'related' },
          children: [
            { type: 'we-text', children: [{ $: 'weApp.devices.sessionEnded.message' }] },
            {
              type: 'Row',
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'solid',
                    size: 'sm',
                    loading: { $: 'weApp.devices.serverBusy' },
                    onClick: { $invoke: 'weApp.devices.serveFrom', args: ['this-computer'] },
                  },
                  children: ['Switch to this computer'],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

export const servingFootnote: SchemaNode = footnote('key', 'If you remove this device, every host signs it out.');
