import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';

/**
 * The first run on a computer that keeps master keys: "Set up Coasys".
 *
 * Whole window, over the rail and the space, while `identityStore.needsFirstRun`: the desktop
 * shell keeps master keys, this computer's key speaks for nobody, and "Start now" was not chosen
 * here. It offers the ways in that work on one computer:
 *
 * - **Create new identity** opens the identity window, which shows the 12 words, asks for two of
 *   them back and keeps master #0 on this computer. The question goes away by itself once the
 *   identity exists, because `needsFirstRun` reads the key log again when the window closes.
 * - **Link to another device** opens the identity window on `show-code`: this computer shows a
 *   code, a device that holds the master key scans it (Settings → Devices → Link a device).
 *   Drawn disabled where the backend's `linkDevice` capability is off.
 * - **Restore with recovery phrase** opens the identity window on `restore`: the person types the
 *   12 words there. Drawn disabled where `recoveryWords` is off.
 * - **Start now** uses the app with no identity, remembered for this account on this computer;
 *   Settings → Security offers "Create new identity" again.
 *
 * Where no identity can be made (`identityStore.changeBlocked`: the executor reports no identity
 * store, or one it trusts no key for), the three identity rows are drawn disabled and the first
 * says why in place of its detail; "Start now" is the way in.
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
      disabled: off ? { $: `identityStore.busy || ${off}` } : options.busy ? { $: 'identityStore.busy' } : false,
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
  $: "identityStore.changeBlocked ? identityStore.changeBlocked : 'No email or password needed.'",
};

/** The part of an `off` expression every identity row shares: nothing can be changed here. */
const BLOCKED = "identityStore.changeBlocked != ''";

export const coasysFirstRun: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'identityStore.needsFirstRun' },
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
                  onClick: { $invoke: 'identityStore.makeIdentity' },
                }),
                door({
                  icon: 'qr-code',
                  title: 'Link to another device',
                  detail: 'Show a code to scan on a device that has your master key.',
                  busy: true,
                  off: `${BLOCKED} || !sessionStore.identityCapabilities.linkDevice`,
                  onClick: { $invoke: 'identityStore.linkToDevice' },
                }),
                door({
                  icon: 'key',
                  title: 'Restore with recovery phrase',
                  detail: 'Enter your 12 words.',
                  busy: true,
                  off: `${BLOCKED} || !sessionStore.identityCapabilities.recoveryWords`,
                  onClick: { $invoke: 'identityStore.restoreIdentity' },
                }),
                door({
                  icon: 'arrow-right',
                  title: 'Start now',
                  detail: 'Use Coasys on this computer alone. Create an identity later to share spaces.',
                  busy: true,
                  last: true,
                  onClick: { $invoke: 'identityStore.startWithoutIdentity' },
                }),
              ],
            },
            {
              type: '$if',
              props: {
                condition: { $: "identityStore.lastOutcome == 'failed'" },
                then: {
                  type: 'we-alert',
                  props: { tone: 'danger' },
                  children: [
                    {
                      $: "identityStore.error != '' ? `That did not work: ${identityStore.error}` : 'That did not work. Nothing was published. Try again.'",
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
