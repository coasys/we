/** This computer's hosting operator area. Schema stays data; the host holds credentials and effects. */
import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';

const value = (name: string): ExpressionToken => ({ $: `weApp.runtime.${name}` });
const text = (content: string | ExpressionToken): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'body' },
  children: [content],
});
const when = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});
const column = (children: SchemaNode[]): SchemaNode => ({ type: 'Column', props: { gap: '300' }, children });
const card = (title: string, children: SchemaNode[]): SchemaNode => ({
  type: 'Card',
  props: { bg: 'surface', p: '400' },
  children: [
    column([{ type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] }, ...children]),
  ],
});
function button(
  label: string,
  action: string,
  args: SchemaProp[] = [],
  extra: Record<string, SchemaProp> = {},
): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'soft',
      size: 'sm',
      disabled: value('hostingBusy'),
      onClick: { $invoke: `weApp.runtime.${action}`, args },
      ...extra,
    },
    children: [label],
  };
}
function field(label: string, name: string, type = 'text'): SchemaNode {
  return {
    type: 'we-form-field',
    props: { label },
    children: [
      {
        type: 'we-input',
        props: {
          type,
          value: { $: `local.${name}` },
          disabled: value('hostingBusy'),
          onInput: { $setLocal: name, value: { $: 'event.detail' } },
        },
      },
    ],
  };
}
const pre = (content: string | ExpressionToken): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  children: [content],
});

export const hostingLocalState = {
  hostingEmail: { type: 'string' as const, initial: '' },
  hostingCode: { type: 'string' as const, initial: '' },
  hostingAccepted: { type: 'boolean' as const, initial: false },
  hostingReplace: { type: 'string' as const, initial: '' },
  hostingDelete: { type: 'string' as const, initial: '' },
  hostingRateName: { type: 'string' as const, initial: '' },
  hostingRatePrice: { type: 'string' as const, initial: '' },
  hostingTransferTo: { type: 'string' as const, initial: '' },
  hostingTransferAmount: { type: 'string' as const, initial: '' },
  hostingTransferConfirm: { type: 'string' as const, initial: '' },
};

/** Hidden on web, remote nodes and tenant sessions, even when reached by a direct settings route. */
export const hostingSection: SchemaNode = when(
  'weApp.runtime.canManageHosting',
  column([
    { type: 'we-text', props: { variant: 'heading-md', tag: 'h1' }, children: ['Hosting'] },
    text('Run this computer as a HoloFuel host. These settings affect everyone hosted here.'),
    button('Refresh node', 'hostingLoad', [], {
      onClick: [{ $setLocal: 'hostingAccepted', value: false }, { $invoke: 'weApp.runtime.hostingLoad' }],
    }),
    when('weApp.runtime.hostingError', {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [pre(value('hostingError'))],
    }),
    when('weApp.runtime.hostingProgress', text(value('hostingProgress'))),
    card('1. Unyt status', [
      when(
        'weApp.runtime.hostingSnapshot',
        column([
          text({
            $: "`Installed DNA: ${weApp.runtime.hostingSnapshot.installedVersion ? weApp.runtime.hostingSnapshot.installedVersion : 'Not installed'} · Bundled: ${weApp.runtime.hostingSnapshot.bundledVersion}`",
          }),
          pre({
            $: "`Agent key: ${weApp.runtime.hostingSnapshot.agentKey ? weApp.runtime.hostingSnapshot.agentKey : 'Created when you join'}`",
          }),
          text({ $: "weApp.runtime.hostingSnapshot.joined ? 'Network provision saved' : 'Not joined'" }),
          pre({ $: '`Network: ${weApp.runtime.hostingSnapshot.networkSeed}`' }),
          when('weApp.runtime.hostingSnapshot.installError', pre(value('hostingSnapshot.installError'))),
          when('weApp.runtime.hostingSnapshot.balanceError', pre(value('hostingSnapshot.balanceError'))),
        ]),
      ),
    ]),
    card('2. Hosting-index account', [
      when(
        "weApp.runtime.hostingAccountStage == 'signed-out'",
        column([
          text(
            'Create an index account, or sign in to an existing one. Your password and index session stay in memory only.',
          ),
          field('Email', 'hostingEmail', 'email'),
          {
            type: 'we-form-field',
            props: { label: 'Index password' },
            children: [{ type: 'CredentialField', props: { purpose: 'unlock', placeholder: 'Index password' } }],
          },
          when(
            'weApp.runtime.hostingTerms',
            column([
              pre(value('hostingTerms')),
              {
                type: 'we-checkbox',
                children: ['I accept these beta terms'],
                props: {
                  label: 'I accept these beta terms',
                  checked: { $: 'local.hostingAccepted' },
                  onChange: { $setLocal: 'hostingAccepted', value: { $: 'event.detail' } },
                },
              },
            ]),
          ),
          {
            type: 'Row',
            props: { gap: '200', wrap: true },
            children: [
              button('Sign up', 'hostingSignup', [{ $: 'local.hostingEmail' }, { $: 'local.hostingAccepted' }], {
                disabled: { $: '!local.hostingAccepted || !weApp.runtime.hostingTerms || weApp.runtime.hostingBusy' },
              }),
              button('Log in', 'hostingLogin', [{ $: 'local.hostingEmail' }]),
            ],
          },
          when(
            '!weApp.runtime.hostingTerms',
            text('Beta terms unavailable. Refresh to try again; sign-up is blocked until they load.'),
          ),
        ]),
      ),
      when(
        "weApp.runtime.hostingAccountStage != 'signed-out'",
        column([
          text(value('hostingAccountEmail')),
          when(
            "weApp.runtime.hostingAccountStage == 'verify'",
            column([
              field('Email verification code', 'hostingCode'),
              {
                type: 'Row',
                props: { gap: '200', wrap: true },
                children: [
                  button('Verify email', 'hostingVerify', [{ $: 'local.hostingCode' }]),
                  button('Resend code', 'hostingResend'),
                ],
              },
            ]),
          ),
          when("weApp.runtime.hostingAccountStage == 'ready'", text('Email verified.')),
          button('Sign out of index', 'hostingSignOut'),
        ]),
      ),
    ]),
    card('3. Join HoloFuel', [
      text(
        'Verify your index account first. Joining requests a proof for this node and installs the network DNA locally. The executor requires its admin credential; tokenless local sessions cannot join.',
      ),
      button('Join HoloFuel', 'hostingJoin', [], {
        disabled: { $: "weApp.runtime.hostingBusy || weApp.runtime.hostingAccountStage != 'ready'" },
      }),
      {
        type: 'we-alert',
        props: { tone: 'warning' },
        children: [
          text('Replacing another network removes its local source chain and wallet history. This cannot be undone.'),
        ],
      },
      field('Type REPLACE only to replace the installed network', 'hostingReplace'),
      button('Replace network and join', 'hostingJoin', [{ $: 'local.hostingReplace' }], {
        disabled: {
          $: "weApp.runtime.hostingBusy || local.hostingReplace != 'REPLACE' || weApp.runtime.hostingAccountStage != 'ready'",
        },
      }),
    ]),
    card('4. Host settings', [
      text('Free access for everyone'),
      {
        type: 'we-switch',
        props: {
          label: 'Free access for everyone',
          checked: value('hostingFreeAccess'),
          disabled: value('hostingBusy'),
          onChange: { $invoke: 'weApp.runtime.hostingSetFreeAccess', args: [{ $: 'event.detail' }] },
        },
      },
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Rates'] },
      text(
        'What hosted users pay in HOT for each operation this node meters. Free access bypasses billing. AI models are priced one by one, by model name; add models in the AI section.',
      ),
      {
        type: '$each',
        props: { items: value('hostingRateRows'), as: 'rate' },
        children: [
          {
            type: 'Row',
            props: { gap: '200', wrap: true, ay: 'center', ax: 'between' },
            children: [
              column([text({ $: 'rate.label' }), pre({ $: 'rate.summary' })]),
              button('Edit', 'hostingSetRate', [], {
                variant: 'ghost',
                onClick: [
                  { $setLocal: 'hostingRateName', value: { $: 'rate.key' } },
                  { $setLocal: 'hostingRatePrice', value: { $: '`${rate.effective}`' } },
                ],
              }),
            ],
          },
        ],
      },
      when(
        'weApp.runtime.hostingRatesUnsaved',
        column([
          text(
            'Some operations have no saved rate: link writes then cost the executor default of 0.25 HOT, unsaved AI models cost nothing. Suggested: link writes 0, transcription 0.01 per word, embeddings 0.001 and LLMs 0.05 per token.',
          ),
          button('Save suggested rates', 'hostingSaveSuggestedRates'),
        ]),
      ),
      when(
        'local.hostingRateName',
        column([
          text({ $: '`Rate for ${local.hostingRateName}`' }),
          field('HOT per unit', 'hostingRatePrice', 'number'),
          {
            type: 'Row',
            props: { gap: '200', wrap: true },
            children: [
              button('Save rate', 'hostingSetRate', [{ $: 'local.hostingRateName' }, { $: 'local.hostingRatePrice' }]),
              button('Cancel', 'hostingSetRate', [], {
                variant: 'ghost',
                onClick: { $setLocal: 'hostingRateName', value: '' },
              }),
            ],
          },
        ]),
      ),
      when(
        'count(weApp.runtime.hostingUnmeteredRates)',
        column([
          text('Saved but not billed by this node (old entries or removed models):'),
          {
            type: '$each',
            props: { items: value('hostingUnmeteredRates'), as: 'rate' },
            children: [pre({ $: '`${rate.description}: ${rate.price} HOT`' })],
          },
        ]),
      ),
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Hosted users'] },
      when('!count(weApp.runtime.hostingUsers)', text('No hosted users.')),
      {
        type: '$each',
        props: { items: value('hostingUsers'), as: 'user' },
        children: [
          column([
            text({ $: 'user.email' }),
            text({ $: "`${user.credits} credits · ${user.freeAccess ? 'Free access' : 'Metered'}`" }),
          ]),
        ],
      },
    ]),
    card('5. Host wallet', [
      text(
        'The operator’s Unyt wallet, not a hosted user’s payment wallet. Amounts are shown in HOT with two decimals; entries the ledger does not describe are listed field by field.',
      ),
      button('Refresh wallet and history', 'hostingLoadWallet'),
      pre(value('hostingWallet')),
      when(
        'weApp.runtime.hostingEarnings',
        column([
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Earnings'] },
          text({
            $: "`Incoming total: ${weApp.runtime.hostingEarnings.total} (${weApp.runtime.hostingEarnings.count} ${weApp.runtime.hostingEarnings.count == 1 ? 'payment' : 'payments'})`",
          }),
          pre(value('hostingEarnings.scope')),
          text('Incoming HOT may include gifts or refunds. This is not a lifetime hosting-earnings statement.'),
          when('!weApp.runtime.hostingEarnings.count', text('No incoming payments yet.')),
          {
            type: '$each',
            props: { items: value('hostingEarnings.recent'), as: 'payment' },
            children: [pre({ $: "`${payment.amount} · ${payment.from}${payment.date ? ' · ' + payment.date : ''}`" })],
          },
          when(
            'count(weApp.runtime.hostingEarnings.perUser)',
            column([
              text('By hosted user'),
              {
                type: '$each',
                props: { items: value('hostingEarnings.perUser'), as: 'payer' },
                children: [pre({ $: '`${payer.email}: ${payer.total} (${payer.count})`' })],
              },
            ]),
          ),
        ]),
      ),
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['History'] },
      pre(value('hostingHistory')),
    ]),
    card('6. Transfer out', [
      text(
        'Send HOT from this node’s wallet to an agent key (uhCAk…) or a hosted user’s email. The executor needs its admin credential; the recipient’s node accepts the transfer.',
      ),
      field('Recipient (agent key or hosted user email)', 'hostingTransferTo'),
      field('Amount in HOT', 'hostingTransferAmount', 'number'),
      button(
        'Review transfer',
        'hostingReviewTransfer',
        [{ $: 'local.hostingTransferTo' }, { $: 'local.hostingTransferAmount' }],
        {
          onClick: [
            { $setLocal: 'hostingTransferConfirm', value: '' },
            {
              $invoke: 'weApp.runtime.hostingReviewTransfer',
              args: [{ $: 'local.hostingTransferTo' }, { $: 'local.hostingTransferAmount' }],
            },
          ],
        },
      ),
      when(
        'weApp.runtime.hostingTransferReview',
        column([
          {
            type: 'we-alert',
            props: { tone: 'warning' },
            children: [text(value('hostingTransferReview'))],
          },
          field('Type SEND to confirm', 'hostingTransferConfirm'),
          {
            type: 'Row',
            props: { gap: '200', wrap: true },
            children: [
              button('Send HOT', 'hostingConfirmTransfer', [{ $: 'local.hostingTransferConfirm' }], {
                disabled: { $: "weApp.runtime.hostingBusy || local.hostingTransferConfirm != 'SEND'" },
                onClick: [
                  { $invoke: 'weApp.runtime.hostingConfirmTransfer', args: [{ $: 'local.hostingTransferConfirm' }] },
                  { $setLocal: 'hostingTransferConfirm', value: '' },
                ],
              }),
              button('Cancel', 'hostingCancelTransfer', [], { variant: 'ghost' }),
            ],
          },
        ]),
      ),
    ]),
    when(
      "weApp.runtime.hostingAccountStage != 'signed-out'",
      card('Delete index account', [
        text('Removes your hosting-index account. It does not erase the local Unyt wallet, history or hosted users.'),
        field('Type DELETE to confirm', 'hostingDelete'),
        button('Delete index account', 'hostingDelete', [{ $: 'local.hostingDelete' }], {
          disabled: { $: "weApp.runtime.hostingBusy || local.hostingDelete != 'DELETE'" },
        }),
      ]),
    ),
  ]),
);
