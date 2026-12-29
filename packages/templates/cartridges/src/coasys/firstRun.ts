import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * The first run on a computer that keeps master keys: "Set up Coasys".
 *
 * Whole window, over the rail and the space, while `weApp.keys.needsFirstRun`: the desktop
 * shell keeps master keys, this computer's key is not known to speak for anybody (an identity that
 * cannot be read counts as not known), and "Continue as guest" was not chosen here. It offers the ways in that work on one computer:
 *
 * - **Create new identity** opens the identity window, which shows the 12 words, asks for two of
 *   them back and keeps master #0 on this computer. The question goes away by itself once the
 *   identity exists, because `needsFirstRun` reads the key log again when the window closes.
 * - **Link to another device** opens the identity window on `show-code`: this computer shows a
 *   code, a device that holds the master key scans it (Settings → Devices → Link a device).
 *   Drawn disabled where the backend's `linkDevice` capability is off.
 * - **Restore with recovery phrase** opens the identity window on `restore`: the person types the
 *   12 words there. Drawn disabled where `recoveryWords` is off.
 * - **Continue as guest** uses the app with no identity, remembered for this account on this computer;
 *   Settings → Security offers "Create new identity" again. The same words as the base app's row,
 *   and the only way past this screen without an identity: a cancelled or failed step returns here.
 *
 * Where no identity can be made (`weApp.keys.changeBlocked`: the executor reports no identity
 * store, or one it trusts no key for), the three identity rows are drawn disabled and the first
 * says why in place of its detail; "Continue as guest" is the way in.
 *
 * While the identity cannot be told (`weApp.keys.identityUnknown`: the status or the custody state is
 * not read, or its read failed) the same doors are off, `changeBlocked` being the reason, and a
 * "Try again" row (`weApp.keys.refresh`) is drawn beside "Continue as guest". The reason is said once,
 * in the first door's detail, so the alert below does not repeat it.
 *
 * There is no "Log in with your Coasys account" row: no flow exists for it yet.
 */

/** One row of the doors card. */
function door(options: {
  icon: string;
  title: string;
  detail?: ExpressionToken | string;
  onClick?: SchemaProp;
  busy?: boolean;
  /** The last row: it draws no line under itself, the card's border closes it. */
  last?: boolean;
  /** An expression: while it holds, the door is drawn but cannot be opened, and its detail says why. */
  off?: string;
}): SchemaNode {
  const off = options.off;
  const text: SchemaNode[] = [{ type: 'we-text', children: [options.title] }];
  if (options.detail) {
    text.push({ type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [options.detail] });
  }
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      width: '100%',
      disabled: off ? { $: `weApp.keys.busy || ${off}` } : options.busy ? { $: 'weApp.keys.busy' } : false,
      ...(options.onClick ? { onClick: options.onClick } : {}),
    },
    children: [
      {
        type: 'Row',
        props: {
          width: '100%',
          gap: '400',
          ay: 'center',
          px: '400',
          py: '400',
          ...(options.last ? {} : { borderBottom: '1px solid border' }),
          opacity: off ? { $: `${off} ? 0.55 : 1` } : 1,
          hoverProps: { bg: 'surface-hover' },
        },
        children: [
          {
            type: 'Row',
            props: {
              width: '44px',
              height: '44px',
              r: 'full',
              bg: 'surface-sunken',
              ax: 'center',
              ay: 'center',
              flexShrink: '0',
            },
            children: [{ type: 'we-icon', props: { name: options.icon, color: 'accent-text' } }],
          },
          { type: 'Column', props: { gap: '100', flex: '1', minWidth: '0', textAlign: 'left' }, children: text },
          { type: 'we-icon', props: { name: 'caret-right', color: 'text-faint' } },
        ],
      },
    ],
  };
}

/** The line under "Create new identity": why it cannot be made here, or what it asks. */
const createLine: ExpressionToken = {
  $: "weApp.keys.changeBlocked ? weApp.keys.changeBlocked : 'No email or password needed.'",
};

/** The part of an `off` expression every identity row shares: nothing can be changed here. */
const BLOCKED = "weApp.keys.changeBlocked != ''";

export const coasysFirstRun: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.keys.needsFirstRun' },
    then: {
      type: 'Column',
      props: {
        position: 'fixed',
        top: '0',
        left: '0',
        width: '100vw',
        height: '100dvh',
        zIndex: 'modal',
        bg: 'page',
        overflowY: 'auto',
        p: '600',
        gap: '800',
      },
      children: [
        {
          type: 'Row',
          props: { gap: '200', ay: 'center' },
          children: [
            {
              type: 'we-image',
              props: { src: { $: 'appearance.brand.mark' }, alt: 'Coasys', width: '28px', height: '28px' },
            },
            { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Coasys'] },
            { type: 'we-text', props: { color: 'text-muted' }, children: ['Identity'] },
          ],
        },
        {
          type: 'Column',
          props: { width: '100%', maxWidth: '720px', mx: 'auto', gap: '600' },
          children: [
            {
              type: 'we-text',
              props: { variant: 'heading-xl', tag: 'h1', textAlign: 'center' },
              children: ['Set up Coasys'],
            },
            {
              type: 'Column',
              props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
              children: [
                door({
                  icon: 'sparkle',
                  title: 'Create new identity',
                  detail: createLine,
                  busy: true,
                  off: BLOCKED,
                  onClick: { $invoke: 'weApp.keys.makeIdentity' },
                }),
                door({
                  icon: 'qr-code',
                  title: 'Link to another device',
                  detail: 'Show a code to scan on a device that has your master key.',
                  busy: true,
                  off: `${BLOCKED} || !weApp.session.identityCapabilities.linkDevice`,
                  onClick: { $invoke: 'weApp.keys.linkToDevice' },
                }),
                door({
                  icon: 'key',
                  title: 'Restore with recovery phrase',
                  detail: 'Enter your recovery phrase.',
                  busy: true,
                  off: `${BLOCKED} || !weApp.session.identityCapabilities.recoveryWords`,
                  onClick: { $invoke: 'weApp.keys.restoreIdentity' },
                }),
                {
                  type: '$if',
                  props: {
                    condition: { $: 'weApp.keys.identityUnknown' },
                    then: door({
                      icon: 'arrow-clockwise',
                      title: 'Try again',
                      onClick: { $invoke: 'weApp.keys.refresh' },
                    }),
                  },
                },
                door({
                  icon: 'arrow-right',
                  title: 'Continue as guest',
                  detail: 'No identity yet. Set one up later in Settings.',
                  busy: true,
                  last: true,
                  onClick: { $invoke: 'weApp.keys.startWithoutIdentity' },
                }),
              ],
            },
            {
              type: '$if',
              props: {
                condition: {
                  $: "weApp.keys.lastOutcome == 'failed' || (weApp.keys.error != '' && !weApp.keys.identityUnknown)",
                },
                then: {
                  type: 'we-alert',
                  props: { tone: 'danger' },
                  children: [
                    {
                      $: "weApp.keys.error != '' ? `Something went wrong: ${weApp.keys.error}` : 'Something went wrong. Nothing was published. Try again.'",
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    },
  },
};
