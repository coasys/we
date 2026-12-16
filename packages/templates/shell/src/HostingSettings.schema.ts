/** This computer's hosting operator area. Schema stays data; the host holds credentials and effects. */
import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';

import { hostingReachabilityLocalState, hostingReachabilityStep } from './HostingReachability.schema';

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
function field(label: string, name: string, type = 'text', placeholder = ''): SchemaNode {
  return {
    type: 'we-form-field',
    props: { label },
    children: [
      {
        type: 'we-input',
        props: {
          type,
          placeholder,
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
  props: { variant: 'body', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  children: [content],
});

export const hostingLocalState = {
  ...hostingReachabilityLocalState,
  hostingTermsOpen: { type: 'boolean' as const, initial: false },
  hostingBlockDetailsOpen: { type: 'boolean' as const, initial: false },
  hostingAdvanced: { type: 'boolean' as const, initial: false },
  hostingAccountAdvanced: { type: 'boolean' as const, initial: false },
  hostingProfileName: { type: 'string' as const, initial: '' },
  hostingProfileDescription: { type: 'string' as const, initial: '' },
  hostingProfileLocation: { type: 'string' as const, initial: '' },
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

const inlineStatus = (step: string): SchemaNode =>
  column([
    when(`weApp.runtime.hostingStepErrors.${step}`, {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [pre(value(`hostingStepErrors.${step}`))],
    }),
    when(
      `weApp.runtime.hostingProgress && weApp.runtime.hostingWizardStep == '${step}'`,
      text(value('hostingProgress')),
    ),
  ]);
const step = (id: string, title: string, children: SchemaNode[]): SchemaNode =>
  when(`weApp.runtime.hostingWizardStep == '${id}'`, card(title, [...children, inlineStatus(id)]));
const disclosure = (label: string, key: string, children: SchemaNode[]): SchemaNode =>
  column([
    button(label, 'hostingLoad', [], { variant: 'ghost', onClick: { $setLocal: key, value: { $: `!local.${key}` } } }),
    when(`local.${key}`, column(children)),
  ]);
const users: SchemaNode = column([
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
]);

/** Operator-only wizard: only the current decision is expanded. Settings are executor-owned. */
export const hostingSection: SchemaNode = when(
  'weApp.runtime.canManageHosting',
  column([
    { type: 'we-text', props: { variant: 'heading-md', tag: 'h1' }, children: ['Hosting'] },
    text('Share this computer with other people. Choose free access or earn HoloFuel for the resources they use.'),
    card('Host other people on this computer?', [
      {
        type: 'we-switch',
        props: {
          label: 'Host other people on this computer?',
          checked: value('hostingEnabled'),
          disabled: { $: 'weApp.runtime.hostingBusy || weApp.runtime.hostingBlockReason' },
          onChange: { $invoke: 'weApp.runtime.hostingSetEnabled', args: [{ $: 'event.detail' }] },
        },
      },
      when(
        '!weApp.runtime.hostingEnabled',
        text('Hosting is off. This computer is for your own use; other people cannot create hosted accounts.'),
      ),
      when('!weApp.runtime.hostingBlockReason', inlineStatus('off')),
      when(
        'weApp.runtime.hostingBlockReason',
        column([
          text(value('hostingBlockReason')),
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['What you can do'] },
          text('Update the AD4M executor, then reconnect and enable hosting again.'),
          disclosure('Details', 'hostingBlockDetailsOpen', [pre(value('hostingBlockDetails'))]),
        ]),
      ),
    ]),
    when(
      'weApp.runtime.hostingEnabled',
      column([
        button('Refresh settings', 'hostingLoad', [], {
          onClick: [{ $setLocal: 'hostingAccepted', value: false }, { $invoke: 'weApp.runtime.hostingLoad' }],
        }),
        text({
          $: "weApp.runtime.hostingFreeAccess ? 'Current mode: Free for everyone' : 'Current mode: Paid with HoloFuel'",
        }),
        // Completed decisions stay compact, with an explicit way back.
        {
          type: 'Row',
          props: { gap: '200', wrap: true },
          children: [
            when(
              "weApp.runtime.hostingWizardStep != 'mode' && weApp.runtime.hostingFreeAccess",
              button('✓ Free for everyone · edit', 'hostingWizardEdit', ['mode'], { variant: 'ghost' }),
            ),
            when(
              "weApp.runtime.hostingWizardStep != 'mode' && !weApp.runtime.hostingFreeAccess",
              button('✓ Paid with HoloFuel · edit', 'hostingWizardEdit', ['mode'], { variant: 'ghost' }),
            ),
            when(
              "!weApp.runtime.hostingFreeAccess && (weApp.runtime.hostingAccountStage != 'signed-out' || weApp.runtime.hostingSnapshot.joined)",
              button('✓ Account · edit', 'hostingWizardEdit', ['account'], { variant: 'ghost' }),
            ),
            when(
              "!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingAccountStage == 'ready'",
              button('✓ Email · edit', 'hostingWizardEdit', ['verify'], { variant: 'ghost' }),
            ),
            when(
              '!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingSnapshot.joined',
              button('✓ HoloFuel · details', 'hostingWizardEdit', ['join'], { variant: 'ghost' }),
            ),
            when(
              "!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingWizardStep == 'dashboard'",
              button('✓ Prices · edit', 'hostingWizardEdit', ['prices'], { variant: 'ghost' }),
            ),
          ],
        },
        step('reachability', 'Connect your host to the internet', [
          hostingReachabilityStep,
          field('Public host name (optional listing)', 'hostingProfileName', 'text', 'Host name'),
          field('Public host description', 'hostingProfileDescription'),
          field('Public location (optional; do not enter a street address)', 'hostingProfileLocation'),
          button(
            'Save verified URL to index profile',
            'hostingUpdateListingUrl',
            [
              { $: 'local.hostingProfileName' },
              { $: 'local.hostingProfileDescription' },
              { $: 'local.hostingProfileLocation' },
            ],
            {
              disabled: {
                $: "weApp.runtime.hostingBusy || !weApp.runtime.hostingReachabilityVerified || weApp.runtime.hostingReachabilityPrivate || weApp.runtime.hostingAccountStage != 'ready' || !local.hostingProfileName",
              },
            },
          ),
          text(
            'Optional: list this host publicly so people can find it. Saving publishes the verified address, name, description and coarse location — never passwords or keys. Sign in to a verified index account first; free hosting needs no index account.',
          ),
          button('Continue to dashboard', 'hostingWizardContinue', [], {
            disabled: { $: 'weApp.runtime.hostingBusy || !weApp.runtime.hostingReachabilityVerified' },
          }),
        ]),
        when(
          "weApp.runtime.hostingWizardStep == 'dashboard'",
          button('Public URL · edit', 'hostingWizardEdit', ['reachability']),
        ),
        step('mode', 'How would you like to host?', [
          text(
            'Free hosting lets everyone use this computer without paying. Paid hosting meters their usage in HoloFuel (HOT).',
          ),
          {
            type: 'Row',
            props: { gap: '200', wrap: true },
            children: [
              button('Free for everyone', 'hostingSetFreeAccess', [true], {
                variant: { $: "weApp.runtime.hostingFreeAccess ? 'solid' : 'soft'" },
              }),
              button('Paid with HoloFuel', 'hostingSetFreeAccess', [false], {
                variant: { $: "weApp.runtime.hostingFreeAccess ? 'soft' : 'solid'" },
              }),
            ],
          },
          button('Continue', 'hostingWizardContinue', [], { variant: 'solid' }),
        ]),
        when(
          "weApp.runtime.hostingFreeAccess && weApp.runtime.hostingWizardStep == 'dashboard'",
          card('Free hosting is ready', [
            text('Everyone hosted here has free access. No HoloFuel account or wallet is needed.'),
            users,
            button('Change hosting mode', 'hostingWizardEdit', ['mode']),
            inlineStatus('dashboard'),
          ]),
        ),
        when(
          '!weApp.runtime.hostingFreeAccess',
          column([
            step('account', 'Step 1 of 5 · Hosting-index account', [
              text(
                'The hosting index checks your email and issues this computer’s invitation to HoloFuel. Your password and session stay in memory only.',
              ),
              when(
                "weApp.runtime.hostingAccountStage == 'signed-out'",
                column([
                  field('Email', 'hostingEmail', 'email'),
                  {
                    type: 'we-form-field',
                    props: { label: 'Index password' },
                    children: [
                      { type: 'CredentialField', props: { purpose: 'unlock', placeholder: 'Index password' } },
                    ],
                  },
                  disclosure('Read beta terms', 'hostingTermsOpen', [
                    {
                      type: 'we-scroll-area',
                      // Fixed height: the terms arrive asynchronously, and a box that grows after
                      // opening pushes the page's scroll position and lands mid-document.
                      props: { height: '240px', maxHeight: '240px' },
                      children: [{ type: 'we-markdown', props: { content: value('hostingTerms') } }],
                    },
                  ]),
                  {
                    type: 'we-checkbox',
                    children: ['I accept the beta terms (for sign-up)'],
                    props: {
                      label: 'I accept the beta terms (for sign-up)',
                      checked: { $: 'local.hostingAccepted' },
                      onChange: { $setLocal: 'hostingAccepted', value: { $: 'event.detail' } },
                    },
                  },
                  {
                    type: 'Row',
                    props: { gap: '200', wrap: true },
                    children: [
                      button(
                        'Sign up',
                        'hostingSignup',
                        [{ $: 'local.hostingEmail' }, { $: 'local.hostingAccepted' }],
                        {
                          disabled: {
                            $: '!local.hostingAccepted || !weApp.runtime.hostingTerms || weApp.runtime.hostingBusy',
                          },
                        },
                      ),
                      button('Log in', 'hostingLogin', [{ $: 'local.hostingEmail' }]),
                    ],
                  },
                  when(
                    '!weApp.runtime.hostingTerms',
                    text('Terms could not be loaded. Refresh to retry. You can still log in.'),
                  ),
                ]),
              ),
              when(
                "weApp.runtime.hostingAccountStage != 'signed-out'",
                column([
                  text(value('hostingAccountEmail')),
                  button('Use another account', 'hostingSignOut'),
                  disclosure('Advanced · index account', 'hostingAccountAdvanced', [
                    text('Deleting removes your hosting-index account, not the local wallet, history or hosted users.'),
                    field('Type DELETE to confirm', 'hostingDelete'),
                    button('Delete index account', 'hostingDelete', [{ $: 'local.hostingDelete' }], {
                      disabled: { $: "weApp.runtime.hostingBusy || local.hostingDelete != 'DELETE'" },
                    }),
                  ]),
                  button('Continue', 'hostingWizardContinue'),
                ]),
              ),
            ]),
            step('verify', 'Step 2 of 5 · Verify your email', [
              text({
                $: '`Enter the code sent to ${weApp.runtime.hostingAccountEmail}. Email verification is required before the index can invite this computer to HoloFuel.`',
              }),
              field('Email verification code', 'hostingCode'),
              {
                type: 'Row',
                props: { gap: '200', wrap: true },
                children: [
                  button('Verify email', 'hostingVerify', [{ $: 'local.hostingCode' }]),
                  button('Send new code', 'hostingResend'),
                ],
              },
            ]),
            step('join', 'Step 3 of 5 · Join HoloFuel', [
              text(
                'We request an invitation for this computer and install the HoloFuel network locally. Keep this window open while the executor joins.',
              ),
              when(
                '!weApp.runtime.hostingSnapshot.joined',
                button('Join HoloFuel', 'hostingJoin', [], {
                  disabled: { $: "weApp.runtime.hostingBusy || weApp.runtime.hostingAccountStage != 'ready'" },
                }),
              ),
              when(
                'weApp.runtime.hostingSnapshot.joined',
                column([
                  text(
                    '✓ HoloFuel invitation saved. Installation continues in the executor; refresh to check the network status.',
                  ),
                  button('Continue to prices', 'hostingWizardContinue'),
                ]),
              ),
              when('weApp.runtime.hostingSnapshot.installError', pre(value('hostingSnapshot.installError'))),
              disclosure('Advanced · network replacement', 'hostingAdvanced', [
                text(
                  'Replacing another network removes its local source chain and wallet history. This cannot be undone.',
                ),
                field('Type REPLACE to replace the installed network', 'hostingReplace'),
                button('Replace network and join', 'hostingJoin', [{ $: 'local.hostingReplace' }], {
                  disabled: {
                    $: "weApp.runtime.hostingBusy || local.hostingReplace != 'REPLACE' || weApp.runtime.hostingAccountStage != 'ready'",
                  },
                }),
              ]),
            ]),
            step('prices', 'Step 4 of 5 · Set your prices', [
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
                      button('Save rate', 'hostingSetRate', [
                        { $: 'local.hostingRateName' },
                        { $: 'local.hostingRatePrice' },
                      ]),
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

              button('Continue to connectivity', 'hostingWizardContinue'),
            ]),
            when(
              "weApp.runtime.hostingWizardStep == 'dashboard'",
              column([
                card('Step 5 of 5 · Hosting dashboard', [
                  text('✓ HoloFuel setup saved. Review payments, hosted users and your wallet here.'),
                  when(
                    '!weApp.runtime.hostingSnapshot.networkHash',
                    text('Network installation is still pending. Refresh settings to check progress.'),
                  ),
                  when('weApp.runtime.hostingSnapshot.installError', pre(value('hostingSnapshot.installError'))),
                  when('weApp.runtime.hostingSnapshot.balanceError', pre(value('hostingSnapshot.balanceError'))),
                  users,
                  inlineStatus('dashboard'),
                ]),
                card('Wallet & earnings', [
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
                      text(
                        'Incoming HOT may include gifts or refunds. This is not a lifetime hosting-earnings statement.',
                      ),
                      when('!weApp.runtime.hostingEarnings.count', text('No incoming payments yet.')),
                      {
                        type: '$each',
                        props: { items: value('hostingEarnings.recent'), as: 'payment' },
                        children: [
                          pre({
                            $: "`${payment.amount} · ${payment.from}${payment.date ? ' · ' + payment.date : ''}`",
                          }),
                        ],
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
                card('Transfer out', [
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
                              {
                                $invoke: 'weApp.runtime.hostingConfirmTransfer',
                                args: [{ $: 'local.hostingTransferConfirm' }],
                              },
                              { $setLocal: 'hostingTransferConfirm', value: '' },
                            ],
                          }),
                          button('Cancel', 'hostingCancelTransfer', [], { variant: 'ghost' }),
                        ],
                      },
                    ]),
                  ),
                ]),
              ]),
            ),
          ]),
        ),
      ]),
    ),
  ]),
);
