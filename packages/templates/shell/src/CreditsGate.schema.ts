import type { SchemaNode } from '@we/schema-shared';
import { field, GUEST_LOGOUT_FLAG, guestLogoutQuestion, logOutOrAskGuest } from '@we/template-kit';

/** The amount, labelled with the host's unit ("Amount (HF)"), or plainly when the host names none. */
function amountField(): SchemaNode {
  const node = field({ name: 'gateAmount', label: 'Amount', placeholder: 'Amount...' });
  return {
    ...node,
    props: {
      ...node.props,
      label: {
        $: "weApp.chrome.creditGate.unit ? 'Amount (' + weApp.chrome.creditGate.unit + ')' : 'Amount'",
      },
    },
  };
}

/**
 * CreditsGate — the one screen a person on a paid host sees when they have no credits.
 *
 * ## Why it exists
 *
 * A host that charges for use refuses every call from an account with nothing left. Without this,
 * each place that asks the host for something — publishing a name, creating the root space, the
 * personal space — shows its own error, and the host's own top-up dashboard opens on top of them.
 * `sessionStore.creditGate` is the single answer to "can this account do anything yet": while it is
 * set, this is the only thing on screen, and the stores that were refused stay quiet and try again
 * once credits arrive. See `shared/connect/hostedAccount.ts`.
 *
 * ## Why it is chrome, and protected
 *
 * Money is asked for here. A template that could draw, word or answer the screen could point a
 * person's payments at a wallet of its own, so the host draws it, in the prompt layer, above every
 * other dialog (the name prompt does not open while it is up).
 *
 * ## Why it cannot be dismissed
 *
 * Nothing works without credits, so a close button would only lead to a screen of errors. The ways
 * out are to add credits, which closes it by itself, to choose another host, or to sign out (a guest is asked first, as in Settings).
 *
 * ## Opened from Settings
 *
 * A person can also open it before the host asks (Settings → Plan & usage → Add credits), so a balance
 * is never first seen at zero: until the account has been read the balance is empty, and the screen says "Checking…". It is the same screen and the same top-up, not a second one; it says
 * `required: false`, and then has "Not now" in place of "Choose another host".
 */
export const creditsGate: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.chrome.creditGate' },
    then: {
      type: 'we-modal',
      // No `close`: the backdrop and Escape do nothing, and no close button is drawn.
      props: { size: 'sm', hideclosebutton: true },
      $localState: {
        gateWallet: { type: 'string', initial: '' },
        // Until the address is typed, the field shows the one the host has on record.
        gateWalletEdited: { type: 'boolean', initial: false },
        gateAmount: { type: 'string', initial: '10' },
        [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false },
      },
      children: [
        {
          type: 'we-text',
          slot: 'header',
          props: { variant: 'heading-md' },
          children: [{ $: "weApp.chrome.creditGate.required ? 'Add credits to start' : 'Add credits'" }],
        },
        {
          type: 'Column',
          props: { gap: 'peers' },
          children: [
            {
              type: 'we-text',
              props: { color: 'text-muted' },
              children: [
                {
                  $: "weApp.chrome.creditGate.required ? 'This host charges for use, and your balance is empty.' : 'Credits pay for what you use on this host.'",
                },
              ],
            },
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center' },
              children: [
                { type: 'we-text', props: { color: 'text-muted' }, children: ['Balance'] },
                {
                  type: 'we-text',
                  props: { fontWeight: 'semibold' },
                  children: [{ $: "weApp.chrome.creditGate.balance ? weApp.chrome.creditGate.balance : 'Checking…'" }],
                },
              ],
            },
            field({
              name: 'gateWallet',
              label: 'Wallet address',
              placeholder: 'Wallet address...',
              also: [{ $setLocal: 'gateWalletEdited', value: true }],
              props: {
                value: {
                  $: 'local.gateWalletEdited ? local.gateWallet : weApp.chrome.creditGate.walletAddress',
                },
              },
            }),
            amountField(),
            {
              type: 'Row',
              props: { gap: 'related' },
              children: ['5', '10', '25', '50'].map((amount) => ({
                type: 'we-button',
                key: `preset-${amount}`,
                props: {
                  size: 'sm',
                  variant: { $: `local.gateAmount == '${amount}' ? 'solid' : 'soft'` },
                  onClick: { $setLocal: 'gateAmount', value: amount },
                },
                // In the host's unit, which the backend names: "5 HF".
                children: [{ $: `'${amount} ' + weApp.chrome.creditGate.unit` }],
              })),
            },
            {
              // The host's own words — "The host is still syncing the Unyt currency network…" included —
              // are shown as they came, so there is one thing to read and nothing to translate.
              type: '$if',
              props: {
                condition: { $: "weApp.chrome.creditGate.message != ''" },
                then: {
                  type: 'we-text',
                  props: {
                    variant: 'footnote',
                    color: { $: "weApp.chrome.creditGate.status == 'failed' ? 'danger-text' : 'text-muted'" },
                  },
                  children: [{ $: 'weApp.chrome.creditGate.message' }],
                },
              },
            },
            {
              // The host's own gate leaves no way into the app, so the person can still leave the account.
              type: '$if',
              props: {
                condition: { $: 'weApp.chrome.creditGate.required' },
                then: {
                  type: 'Row',
                  children: [
                    {
                      type: 'we-button',
                      // A guest is asked first, as everywhere else: signing out ends a guest account.
                      props: { size: 'sm', variant: 'ghost', onClick: logOutOrAskGuest },
                      children: ['Sign out'],
                    },
                    guestLogoutQuestion,
                  ],
                },
              },
            },
          ],
        },
        {
          type: 'Row',
          slot: 'footer',
          props: { ax: 'end', gap: 'peers' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'weApp.chrome.creditGate.required' },
                then: {
                  type: 'we-button',
                  props: { variant: 'soft', onClick: { $invoke: 'weApp.session.changeHost' } },
                  children: ['Choose another host'],
                },
              },
            },
            {
              // Opened from Settings: the person can leave it. One the host needs has no way out but these.
              type: '$if',
              props: {
                condition: { $: '!weApp.chrome.creditGate.required' },
                then: {
                  type: 'we-button',
                  props: { variant: 'soft', onClick: { $invoke: 'weApp.chrome.dismissCreditGate' } },
                  children: ['Not now'],
                },
              },
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                loading: { $: "weApp.chrome.creditGate.status == 'requesting'" },
                disabled: {
                  $: "weApp.chrome.creditGate.status == 'requesting' || !local.gateAmount || !(local.gateWalletEdited ? local.gateWallet : weApp.chrome.creditGate.walletAddress)",
                },
                onClick: {
                  $invoke: 'weApp.chrome.topUp',
                  args: [
                    { $: 'local.gateWalletEdited ? local.gateWallet : weApp.chrome.creditGate.walletAddress' },
                    { $: 'local.gateAmount' },
                  ],
                },
              },
              children: ['Top up'],
            },
          ],
        },
      ],
    },
  },
};
