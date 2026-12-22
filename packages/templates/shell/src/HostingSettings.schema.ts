/** This computer's hosting operator area. Schema stays data; the host holds credentials and effects. */
import type { ExpressionToken, SchemaNode, SchemaProp } from '@we/schema-shared';

import {
  body,
  disclosure,
  hint,
  hostingReachabilityLocalState,
  hostingReachabilityStep,
  listingHelp,
  stack,
  subsection,
  when,
} from './HostingReachability.schema';

const value = (name: string): ExpressionToken => ({ $: `weApp.runtime.${name}` });
/**
 * Text that names the node's ledger. `{currency}`, `{unit}` and `{address}` stand for what the
 * backend calls them (`weApp.runtime.hostingLedger`), so no word here is one backend's.
 */
const ledgerText = (text: string): ExpressionToken => ({
  $:
    '`' +
    text
      .replace(/\{currency\}/g, "${weApp.runtime.hostingLedger.currency ?? 'the ledger'}")
      .replace(/\{unit\}/g, "${weApp.runtime.hostingLedger.unit ?? ''}")
      .replace(/\{address\}/g, "${weApp.runtime.hostingLedger.addressHint ?? 'an address on the ledger'}") +
    '`',
});
/** Output that arrives as one string with line breaks (errors, wallet, history). */
const pre = (content: string | ExpressionToken): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'footnote', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  children: [content],
});
export const row = (children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', wrap: true },
  children,
});
/** A page's heading: the same title and one muted line as Profile, Security and Devices. */
export const heading = (title: string, blurb: string | ExpressionToken): SchemaNode => ({
  type: 'Column',
  props: { gap: 'tight' },
  children: [
    { type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] },
    { type: 'we-text', props: { variant: 'body', color: 'text-muted' }, children: [blurb] },
  ],
});
/** One card: an optional "Step n of 5", a title and one muted line, then what it holds. */
export const card = (
  title: string | ExpressionToken,
  children: SchemaNode[],
  options: { step?: string; blurb?: string | ExpressionToken } = {},
): SchemaNode => ({
  type: 'Card',
  props: { bg: 'surface' },
  children: [
    stack([
      ...(title || options.step || options.blurb
        ? [
            stack(
              [
                ...(options.step ? [hint(options.step)] : []),
                ...(title ? [{ type: 'we-text', props: { fontWeight: 'semibold' }, children: [title] }] : []),
                ...(options.blurb ? [hint(options.blurb)] : []),
              ],
              '100',
            ),
          ]
        : []),
      ...children,
    ]),
  ],
});
/** A row with a rule around it, for a record in a list: the shape of the Developer switches. */
export const listRow = (children: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'between', wrap: true, p: '300', r: '300', border: '1px solid border' },
  children,
});
/** A line that says something is still being read, with the design system's spinner beside it. */
export const waiting = (text: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center' },
  children: [{ type: 'we-animated-icon', props: { name: 'spinner', size: 'xs' } }, hint(text)],
});
/**
 * The node's balance wherever a page shows it: `shown` once one is known, and before that whether it
 * is still being read, could not be read, or was read and is not there. `view` is the member holding
 * `balance` and `balanceStatus`.
 */
export const balanceReading = (
  view: 'hostingWalletView' | 'hostingDashboard',
  shown: SchemaNode,
  none: SchemaNode,
): SchemaNode[] => {
  const at = `weApp.runtime.${view}`;
  return [
    when(`${at}.balance`, shown),
    when(`!${at}.balance && ${at}.balanceStatus == 'idle'`, waiting('Loading balance…')),
    when(`!${at}.balance && ${at}.balanceStatus == 'failed'`, waiting('Could not read the balance yet. Trying again…')),
    when(`!${at}.balance && ${at}.balanceStatus == 'ok'`, none),
  ];
};
export function button(
  label: string | ExpressionToken,
  action: string,
  args: SchemaProp[] = [],
  extra: Record<string, SchemaProp> = {},
): SchemaNode {
  return {
    type: 'we-button',
    props: {
      variant: 'soft',
      size: 'sm',
      disabled: value('hostingWizard.busy'),
      // A refusal is the store's to show (the step's error, the block reason, the progress line),
      // so it is handled here rather than logged as an unhandled failure.
      onClick: { $invoke: `weApp.runtime.${action}`, args, onRefused: [] },
      ...extra,
    },
    children: [label],
  };
}
export function field(label: string | ExpressionToken, name: string, type = 'text', placeholder = ''): SchemaNode {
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
          disabled: value('hostingWizard.busy'),
          onInput: { $setLocal: name, value: { $: 'event.detail' } },
        },
      },
    ],
  };
}

export const hostingLocalState = {
  ...hostingReachabilityLocalState,
  hostingTermsOpen: { type: 'boolean' as const, initial: false },
  hostingFreeListingSignIn: { type: 'boolean' as const, initial: false },
  hostingBlockDetailsOpen: { type: 'boolean' as const, initial: false },
  hostingHelpCustody: { type: 'boolean' as const, initial: false },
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
};

const inlineStatus = (step: string): SchemaNode =>
  stack(
    [
      when(`weApp.runtime.hostingWizard.stepErrors.${step}`, {
        type: 'we-alert',
        props: { tone: 'danger' },
        children: [pre(value(`hostingWizard.stepErrors.${step}`))],
      }),
      when(
        `weApp.runtime.hostingWizard.progress && weApp.runtime.hostingWizard.step == '${step}'`,
        hint(value('hostingWizard.progress')),
      ),
    ],
    '200',
  );
const step = (
  id: string,
  title: string | ExpressionToken,
  children: SchemaNode[],
  options: { step?: string; blurb?: string | ExpressionToken } = {},
): SchemaNode =>
  when(`weApp.runtime.hostingWizard.step == '${id}'`, card(title, [...children, inlineStatus(id)], options));
/** One hosted user's credits, typed inline under their row. */
const creditsEditor: SchemaNode = when(
  'local.hostingCreditsFor == user.id',
  stack([
    field('Credits', 'hostingCreditsAmount', 'number'),
    row([
      button('Save credits', 'hostingSetUserCredits', [], {
        variant: 'solid',
        onClick: {
          $invoke: 'weApp.runtime.hostingSetUserCredits',
          args: [{ $: 'user.id' }, { $: 'local.hostingCreditsAmount' }],
          // Close only when the save landed — or when the store re-read the list and the values on
          // it are current ('stale'). Any other refusal keeps the editor open with what was typed.
          onSuccess: [
            { $setLocal: 'hostingCreditsFor', value: '' },
            { $setLocal: 'hostingUserError', value: '' },
          ],
          // The refusal's own reason shows on the section's error line; a 'stale' refusal also
          // closes the editor, since the values on the rows are current then.
          onRefused: [
            { $setLocal: 'hostingUserError', value: { $: 'result.message' } },
            {
              $if: {
                condition: { $: "result.why == 'stale'" },
                then: { $setLocal: 'hostingCreditsFor', value: '' },
              },
            },
          ],
        },
      }),
      button('Cancel', 'hostingSetUserCredits', [], {
        variant: 'ghost',
        onClick: { $setLocal: 'hostingCreditsFor', value: '' },
      }),
    ]),
  ]),
);
/** Who is signed up here: online first, with last seen, standing, spaces and what they paid. */
const usersBody: SchemaNode = stack(
  [
    { type: 'we-text', props: { variant: 'label' }, children: ['Hosted users'] },
    // A refused per-user change's own reason, inside the section: the page's step error lines are
    // outside it, and an embedded section (host mode's Users page) must show its own.
    when('local.hostingUserError', {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [pre({ $: 'local.hostingUserError' })],
    }),
    when(
      'count(weApp.runtime.hostingUserRows)',
      hint({
        $: '`${weApp.runtime.hostingUsersSummary.total} users · ${weApp.runtime.hostingUsersSummary.online} online · ${weApp.runtime.hostingUsersSummary.metered} metered`',
      }),
    ),
    // Only once the users read has answered: before it, an empty list is not "nobody".
    when(
      "!count(weApp.runtime.hostingUserRows) && weApp.runtime.hostingUsersRead == 'ok'",
      stack(
        [
          hint('Nobody has signed up yet.'),
          // Only a verified-on-this-connection address is recommended; a saved draft is not.
          when(
            'weApp.runtime.hostingReachability.verified',
            hint({ $: '`People sign up at ${weApp.runtime.hostingReachability.publicUrl}`' }),
          ),
        ],
        '100',
      ),
    ),
    when(
      "!count(weApp.runtime.hostingUserRows) && weApp.runtime.hostingUsersRead == 'failed'",
      hint('The hosted users could not be read. Reopen Settings to try again.'),
    ),
    {
      type: '$each',
      props: { items: value('hostingUserRows'), as: 'user' },
      children: [
        stack(
          [
            listRow([
              stack(
                [
                  { type: 'we-text', props: { overflowWrap: 'anywhere' }, children: [{ $: 'user.name' }] },
                  hint({
                    $: "`${user.online ? '● Online' : '○ Last seen ' + user.lastSeen} · ${user.standing}${user.perspectives ? ' · ' + user.perspectives : ''}${user.paid ? ' · paid ' + user.paid : ''}`",
                  }),
                ],
                '100',
              ),
              row([
                {
                  type: 'we-switch',
                  props: {
                    label: 'Free access',
                    checked: { $: 'user.freeAccess' },
                    disabled: value('hostingWizard.busy'),
                    onChange: {
                      $invoke: 'weApp.runtime.hostingSetUserFreeAccess',
                      args: [{ $: 'user.id' }, { $: 'event.detail' }],
                      onSuccess: [{ $setLocal: 'hostingUserError', value: '' }],
                      onRefused: [{ $setLocal: 'hostingUserError', value: { $: 'result.message' } }],
                    },
                  },
                },
                button('Set credits', 'hostingSetUserCredits', [], {
                  variant: 'ghost',
                  onClick: [
                    { $setLocal: 'hostingCreditsFor', value: { $: 'user.id' } },
                    { $setLocal: 'hostingCreditsAmount', value: { $: 'user.credits' } },
                  ],
                }),
              ]),
            ]),
            creditsEditor,
          ],
          '100',
        ),
      ],
    },
    when(
      'weApp.runtime.hostingEarnings.count',
      hint({
        $: "`Paid to this host on the loaded wallet page: ${weApp.runtime.hostingEarnings.total} in ${weApp.runtime.hostingEarnings.count} ${weApp.runtime.hostingEarnings.count == 1 ? 'payment' : 'payments'}`",
      }),
    ),
    // Account flag vs policy in effect: under host-wide free the switch still edits the flag.
    when(
      'weApp.runtime.hostingFreeAccess && count(weApp.runtime.hostingUserRows)',
      hint(
        'This host is in free mode: the Free access switch sets each account’s own flag — nobody here is billed either way.',
      ),
    ),
    hint('Online means seen in the last 10 minutes. Paid covers the loaded wallet history only.'),
  ],
  '200',
);

/**
 * Where a hosting action's failure or progress lands on pages outside the wizard's Node page —
 * a refused transfer on Wallet, a refused rate save on Prices; inlineStatus only covers wizard steps.
 */
export const hostingActionStatus: SchemaNode = stack(
  [
    {
      type: '$each',
      props: { items: { $: 'values(weApp.runtime.hostingWizard.stepErrors)' }, as: 'failure' },
      children: [
        {
          type: 'we-alert',
          props: { tone: 'danger' },
          children: [pre({ $: 'failure' })],
        },
      ],
    },
    when('weApp.runtime.hostingWizard.progress', hint(value('hostingWizard.progress'))),
  ],
  '200',
);
/** Hosted users: online or last seen, standing and credits, spaces, what each paid, free-access switch, Set credits. */
export const hostedUsersSection: SchemaNode = {
  ...usersBody,
  $localState: {
    hostingCreditsFor: { type: 'string' as const, initial: '' },
    hostingCreditsAmount: { type: 'string' as const, initial: '' },
    /** The last refused per-user change's own reason, drawn on the section's alert line. */
    hostingUserError: { type: 'string' as const, initial: '' },
  },
};

/** The switch row, in the shape of the Developer page's switches. */
const enableRow: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', ax: 'between', p: '300', r: '300', border: '1px solid border' },
  children: [
    stack(
      [
        { type: 'we-text', props: { variant: 'label' }, children: ['Host other people on this computer?'] },
        hint({
          $: "weApp.runtime.hostingEnabled ? 'Hosting is on. Other people can create hosted accounts here.' : 'Hosting is off. This computer is for your own use. Other people can’t create hosted accounts.'",
        }),
      ],
      '100',
    ),
    {
      type: 'we-switch',
      props: {
        label: 'Host other people on this computer?',
        checked: value('hostingEnabled'),
        disabled: { $: 'weApp.runtime.hostingWizard.busy || weApp.runtime.hostingWizard.blockReason' },
        // A refusal (an older executor's custody block) is drawn by the section from the store.
        onChange: { $invoke: 'weApp.runtime.hostingSetEnabled', args: [{ $: 'event.detail' }], onRefused: [] },
      },
    },
  ],
};
/** The host owner's own identity and custody while hosting: a safety fact, kept out of the way. */
export const custodyHelp: SchemaNode = disclosure('Custody on a host', 'hostingHelpCustody', [
  body(
    'Supported nodes let you, the host owner, use your main identity’s custody while hosting. Managed users and tenants must never use custody on this host.',
  ),
  body(
    'Older nodes refuse this. Update the node and reconnect, or use a separate test node with its own data directory and a non-empty admin credential.',
  ),
  hint('Don’t turn off your own identity protection to enable hosting, and never share custody credentials.'),
]);

/** Under the switch: why it would not turn on and what to do, or how turning it off went. */
export const hostingSwitchNotes: SchemaNode[] = [
  when('!weApp.runtime.hostingWizard.blockReason', inlineStatus('off')),
  when('weApp.runtime.hostingWizard.blockReason', {
    type: 'we-alert',
    props: { tone: 'warning' },
    children: [
      stack([
        body(value('hostingWizard.blockReason')),
        { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['What you can do'] },
        body(value('hostingWizard.blockRemedy')),
        disclosure('Details', 'hostingBlockDetailsOpen', [pre(value('hostingWizard.blockDetails'))]),
      ]),
    ],
  }),
];

const enableCard: SchemaNode = card('', [enableRow, ...hostingSwitchNotes, custodyHelp]);

/** Which decisions are made, each with a way back. Buttons keep the "✓ … · edit" labels. */
const summary: SchemaNode = {
  type: 'Row',
  props: { gap: 'tight', wrap: true },
  children: [
    when(
      "weApp.runtime.hostingWizard.step != 'mode' && weApp.runtime.hostingFreeAccess",
      button('✓ Free for everyone · edit', 'hostingWizardEdit', ['mode'], { variant: 'ghost' }),
    ),
    when(
      "weApp.runtime.hostingWizard.step != 'mode' && !weApp.runtime.hostingFreeAccess",
      button(ledgerText('✓ Paid with {currency} · edit'), 'hostingWizardEdit', ['mode'], { variant: 'ghost' }),
    ),
    when(
      "!weApp.runtime.hostingFreeAccess && (weApp.runtime.hostingAccount.stage != 'signed-out' || weApp.runtime.hostingSnapshot.joined)",
      button('✓ Account · edit', 'hostingWizardEdit', ['account'], { variant: 'ghost' }),
    ),
    when(
      "!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingAccount.stage == 'ready'",
      button('✓ Email · edit', 'hostingWizardEdit', ['verify'], { variant: 'ghost' }),
    ),
    when(
      '!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingSnapshot.joined',
      button(ledgerText('✓ {currency} · details'), 'hostingWizardEdit', ['join'], { variant: 'ghost' }),
    ),
    when(
      "!weApp.runtime.hostingFreeAccess && weApp.runtime.hostingWizard.step == 'dashboard'",
      button('✓ Prices · edit', 'hostingWizardEdit', ['prices'], { variant: 'ghost' }),
    ),
  ],
};

/** Index sign-up/log-in form: the paid Account step and the optional free-mode listing sign-in share it. */
const signedOutForm: SchemaNode = stack([
  field('Email', 'hostingEmail', 'email'),
  {
    type: 'we-form-field',
    props: { label: 'Index password' },
    children: [{ type: 'CredentialField', props: { purpose: 'unlock', placeholder: 'Index password' } }],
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
  row([
    button('Sign up', 'hostingSignup', [{ $: 'local.hostingEmail' }, { $: 'local.hostingAccepted' }], {
      variant: 'solid',
      disabled: { $: '!local.hostingAccepted || !weApp.runtime.hostingTerms || weApp.runtime.hostingWizard.busy' },
    }),
    button('Log in', 'hostingLogin', [{ $: 'local.hostingEmail' }]),
  ]),
  {
    type: 'Column',
    // Reserve the two-line loading/error hint's space: removing it after terms arrive must not
    // move the Settings scroll anchor while the operator is reading below the disclosure.
    props: { minHeight: '40px' },
    children: [
      when(
        '!weApp.runtime.hostingTerms',
        hint('Can’t load the terms. Reopen Settings to try again. You can still log in.'),
      ),
    ],
  },
]);

/** Email-code entry: the paid Verify step and the optional free-mode listing sign-in share it. */
const verifyForm: SchemaNode[] = [
  field('Email verification code', 'hostingCode'),
  row([
    button('Verify email', 'hostingVerify', [{ $: 'local.hostingCode' }], { variant: 'solid' }),
    button('Send new code', 'hostingResend'),
  ]),
];

/** Optional public profile: what is published, the fields, and the save. */
const listing: SchemaNode = stack([
  subsection('List this host (optional)', [
    hint(
      'Listing makes this host easy to find. It publishes the verified address, name, description and a coarse location, never passwords or keys. Sign in to a verified index account first. Free hosting needs no index account.',
    ),
  ]),
  // Free hosting needs no account, but listing does. Offer the sign-in here, optional, so a free
  // operator never has to switch to paid mode (which changes the node’s setting) to reach it.
  when(
    "weApp.runtime.hostingFreeAccess && weApp.runtime.hostingAccount.stage != 'ready'",
    disclosure('Sign in to the hosting index (only for listing)', 'hostingFreeListingSignIn', [
      when("weApp.runtime.hostingAccount.stage == 'signed-out'", signedOutForm),
      when("weApp.runtime.hostingAccount.stage != 'signed-out'", stack(verifyForm)),
    ]),
  ),
  when(
    "weApp.runtime.hostingFreeAccess && weApp.runtime.hostingAccount.stage == 'ready'",
    listRow([
      hint({ $: '`Listing as ${weApp.runtime.hostingAccount.email}`' }),
      button('Use another account', 'hostingSignOut', [], { variant: 'ghost' }),
    ]),
  ),
  field('Public host name', 'hostingProfileName', 'text', 'Host name'),
  field('Public host description', 'hostingProfileDescription'),
  field('Public location (not a street address)', 'hostingProfileLocation'),
  row([
    button(
      'List this host',
      'hostingUpdateListingUrl',
      [
        { $: 'local.hostingProfileName' },
        { $: 'local.hostingProfileDescription' },
        { $: 'local.hostingProfileLocation' },
      ],
      {
        disabled: {
          $: "weApp.runtime.hostingWizard.busy || !weApp.runtime.hostingReachability.publicUrl || !weApp.runtime.hostingReachability.verified || weApp.runtime.hostingReachability.private || weApp.runtime.hostingAccount.stage != 'ready' || !local.hostingProfileName",
        },
      },
    ),
  ]),
  listingHelp,
]);
/** The listing is its own part of the step: a rule above it separates it from the connection check. */
const listingPart: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', pt: '400', borderTop: '1px solid border' },
  children: [listing],
};

const reachabilityStep = step(
  'reachability',
  'Connect your host to the internet',
  [
    hostingReachabilityStep,
    listingPart,
    row([
      button('Continue to dashboard', 'hostingWizardContinue', [], {
        variant: 'solid',
        disabled: {
          $: 'weApp.runtime.hostingWizard.busy || !weApp.runtime.hostingReachability.publicUrl || !weApp.runtime.hostingReachability.verified',
        },
      }),
    ]),
  ],
  {
    blurb:
      'Other people’s apps need a public address and a trusted HTTPS certificate to connect to this computer. Configure them below.',
  },
);

const modeStep = step(
  'mode',
  'How would you like to host?',
  [
    row([
      button('Free for everyone', 'hostingSetFreeAccess', [true], {
        variant: { $: "weApp.runtime.hostingFreeAccess ? 'solid' : 'soft'" },
      }),
      button(ledgerText('Paid with {currency}'), 'hostingSetFreeAccess', [false], {
        variant: { $: "weApp.runtime.hostingFreeAccess ? 'soft' : 'solid'" },
      }),
    ]),
    row([button('Continue', 'hostingWizardContinue', [], { variant: 'solid' })]),
  ],
  {
    blurb: ledgerText(
      'Free hosting lets everyone use this computer without paying. Paid hosting meters their usage in {currency} ({unit}).',
    ),
  },
);

/**
 * The public address on the dashboard: a background re-check runs after every restart, and the
 * dashboard does not wait for it. Checking, verified at a time, or a warning with a re-check.
 */
const reachabilityNotice: SchemaNode[] = [
  when(
    "weApp.runtime.hostingReachability.outcome == 'checking' && weApp.runtime.hostingReachability.publicUrl",
    hint({ $: '`Checking that your node answers at ${weApp.runtime.hostingReachability.publicUrl}…`' }),
  ),
  when("weApp.runtime.hostingReachability.outcome == 'success'", hint(value('hostingReachability.status'))),
  when(
    "weApp.runtime.hostingReachability.publicUrl && !weApp.runtime.hostingReachability.settled && weApp.runtime.hostingReachability.outcome == 'idle'",
    {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        stack([
          body({
            $: '`${weApp.runtime.hostingReachability.publicUrl} is not verified yet. People may not reach this node there.`',
          }),
          row([button('Verify now', 'hostingRecheckReachability')]),
        ]),
      ],
    },
  ),
  when("!weApp.runtime.hostingReachability.publicUrl && weApp.runtime.hostingReachability.outcome != 'failure'", {
    type: 'we-alert',
    props: { tone: 'warning' },
    children: [
      stack([
        body(
          'No public address is saved on this device. People outside this network can’t sign up here until you add one.',
        ),
        row([button('Add public address', 'hostingWizardEdit', ['reachability'])]),
      ]),
    ],
  }),
  when("weApp.runtime.hostingReachability.outcome == 'failure'", {
    type: 'we-alert',
    props: { tone: 'warning' },
    children: [
      stack([
        body({
          $: '`Your node isn’t reachable at ${weApp.runtime.hostingReachability.publicUrl}: ${weApp.runtime.hostingReachability.status}`',
        }),
        row([button('Verify again', 'hostingRecheckReachability')]),
      ]),
    ],
  }),
];

const freeDashboard: SchemaNode = when(
  "weApp.runtime.hostingFreeAccess && weApp.runtime.hostingWizard.step == 'dashboard'",
  card(
    'Free hosting is ready',
    [
      ...reachabilityNotice,
      hostedUsersSection,
      row([button('Change hosting mode', 'hostingWizardEdit', ['mode'])]),
      inlineStatus('dashboard'),
    ],
    { blurb: 'Everyone hosted here has free access. No ledger account or wallet is needed.' },
  ),
);

const accountStep = step(
  'account',
  'Hosting-index account',
  [
    when("weApp.runtime.hostingAccount.stage == 'signed-out'", signedOutForm),
    when(
      "weApp.runtime.hostingAccount.stage != 'signed-out'",
      stack([
        listRow([
          stack(
            [
              hint('Signed in as'),
              { type: 'we-text', props: { overflowWrap: 'anywhere' }, children: [value('hostingAccount.email')] },
            ],
            '100',
          ),
          button('Use another account', 'hostingSignOut', [], { variant: 'ghost' }),
        ]),
        disclosure('Advanced · index account', 'hostingAccountAdvanced', [
          hint('Deleting removes your hosting-index account. Your local wallet, history and hosted users stay.'),
          field('Type DELETE to confirm', 'hostingDelete'),
          row([
            button('Delete index account', 'hostingDelete', [{ $: 'local.hostingDelete' }], {
              tone: 'danger',
              disabled: { $: "weApp.runtime.hostingWizard.busy || local.hostingDelete != 'DELETE'" },
            }),
          ]),
        ]),
        row([button('Continue', 'hostingWizardContinue', [], { variant: 'solid' })]),
      ]),
    ),
  ],
  {
    step: 'Step 1 of 5',
    blurb: ledgerText(
      'The hosting index checks your email and invites this computer to {currency}. Your password and session stay in memory only.',
    ),
  },
);

const verifyStep = step('verify', 'Verify your email', [...verifyForm], {
  step: 'Step 2 of 5',
  blurb: {
    $: "`Enter the code sent to ${weApp.runtime.hostingAccount.email}. The index needs it before it can invite this computer to ${weApp.runtime.hostingLedger.currency ?? 'the ledger'}.`",
  },
});

const joinStep = step(
  'join',
  ledgerText('Join {currency}'),
  [
    when(
      '!weApp.runtime.hostingSnapshot.joined',
      row([
        button(ledgerText('Join {currency}'), 'hostingJoin', [], {
          variant: 'solid',
          disabled: { $: "weApp.runtime.hostingWizard.busy || weApp.runtime.hostingAccount.stage != 'ready'" },
        }),
      ]),
    ),
    when(
      'weApp.runtime.hostingSnapshot.joined',
      stack([
        {
          type: 'we-alert',
          props: { tone: 'success' },
          children: [
            body(
              ledgerText(
                '{currency} invitation saved. Installation continues on the node. Reopen Settings to check the network.',
              ),
            ),
          ],
        },
        row([button('Continue to prices', 'hostingWizardContinue', [], { variant: 'solid' })]),
      ]),
    ),
    when('weApp.runtime.hostingSnapshot.installError', pre(value('hostingSnapshot.installError'))),
    disclosure('Advanced · network replacement', 'hostingAdvanced', [
      {
        type: 'we-alert',
        props: { tone: 'danger' },
        children: [
          body('Replacing another network removes its local source chain and wallet history. You can’t undo this.'),
        ],
      },
      field('Type REPLACE to replace the installed network', 'hostingReplace'),
      row([
        button('Replace network and join', 'hostingJoin', [{ $: 'local.hostingReplace' }], {
          tone: 'danger',
          disabled: {
            $: "weApp.runtime.hostingWizard.busy || local.hostingReplace != 'REPLACE' || weApp.runtime.hostingAccount.stage != 'ready'",
          },
        }),
      ]),
    ]),
  ],
  {
    step: 'Step 3 of 5',
    blurb: ledgerText(
      'This app asks the index for an invitation and installs the {currency} network here. Keep this window open while it joins.',
    ),
  },
);

/** The price table: every metered operation with its price, edited in place. */
const rateRows: SchemaNode[] = [
  stack(
    [
      { type: 'we-text', props: { variant: 'label' }, children: ['Rates'] },
      hint(
        ledgerText(
          'What hosted users pay in {unit} for each operation this host meters. Free access skips billing. AI models are priced one by one, by model name. Add models in the AI settings.',
        ),
      ),
      {
        type: '$each',
        props: { items: value('hostingRates.rows'), as: 'rate' },
        children: [
          stack(
            [
              listRow([
                stack([{ type: 'we-text', children: [{ $: 'rate.label' }] }, pre({ $: '`${rate.summary}`' })], '100'),
                row([
                  when('rate.saved == null', {
                    type: 'we-badge',
                    props: { size: 'xs' },
                    children: ['default'],
                  }),
                  button('Edit', 'hostingSetRate', [], {
                    variant: 'ghost',
                    onClick: [
                      { $setLocal: 'hostingRateName', value: { $: 'rate.key' } },
                      { $setLocal: 'hostingRatePrice', value: { $: 'rate.plain' } },
                    ],
                  }),
                ]),
              ]),
              when(
                'local.hostingRateName == rate.key',
                stack([
                  field(ledgerText('{unit} per unit'), 'hostingRatePrice', 'number'),
                  row([
                    button(
                      'Save rate',
                      'hostingSetRate',
                      [{ $: 'local.hostingRateName' }, { $: 'local.hostingRatePrice' }],
                      { variant: 'solid' },
                    ),
                    button('Cancel', 'hostingSetRate', [], {
                      variant: 'ghost',
                      onClick: { $setLocal: 'hostingRateName', value: '' },
                    }),
                  ]),
                ]),
              ),
            ],
            '100',
          ),
        ],
      },
    ],
    '200',
  ),
  when('weApp.runtime.hostingRates.unsaved', {
    type: 'we-alert',
    props: { tone: 'warning' },
    children: [
      stack([
        body('Some operations have no saved rate. Each is billed at the node’s default, shown beside it.'),
        hint('Suggested: link writes 0, transcription 0.01 per word, embeddings 0.001 and LLMs 0.05 per token.'),
        row([button('Save suggested rates', 'hostingSaveSuggestedRates')]),
      ]),
    ],
  }),
  when(
    'count(weApp.runtime.hostingRates.unmetered)',
    stack(
      [
        hint('Saved but not billed by this host (old entries or removed models):'),
        {
          type: '$each',
          props: { items: value('hostingRates.unmetered'), as: 'rate' },
          children: [pre({ $: "`${rate.description}: ${rate.price} ${weApp.runtime.hostingLedger.unit ?? ''}`" })],
        },
      ],
      '100',
    ),
  ),
];

/** The price table: every metered operation, a `default` badge when unsaved, edited in place. */
export const pricesSection: SchemaNode = {
  ...stack(rateRows, '200'),
  $localState: {
    hostingRateName: { type: 'string' as const, initial: '' },
    hostingRatePrice: { type: 'string' as const, initial: '' },
  },
};

const pricesStep = step(
  'prices',
  'Set your prices',
  [pricesSection, row([button('Continue to connectivity', 'hostingWizardContinue', [], { variant: 'solid' })])],
  { step: 'Step 4 of 5' },
);

const sendCard: SchemaNode = card(
  'Send',
  [
    stack(
      [
        field(ledgerText('Payout address (saved on this device only)'), 'hostingPayout', 'text'),
        // A plain Unyt wallet has no separate "agent key": its address is the key, shown under Receive.
        hint(ledgerText('Paste {address}.')),
        row([
          button('Save payout address', 'hostingSetPayoutAddress', [{ $: 'local.hostingPayout' }]),
          when(
            'weApp.runtime.hostingPayoutAddress',
            button('Send to payout address', 'hostingSetPayoutAddress', [], {
              variant: 'ghost',
              onClick: [
                // A shortcut whose target is not the reviewed recipient voids that review — the
                // review's own address is compared, not the field, which another page's review
                // (Send now) never wrote.
                {
                  $if: {
                    condition: {
                      $: 'weApp.runtime.hostingTransferReview && weApp.runtime.hostingTransferRecipient != weApp.runtime.hostingPayoutAddress',
                    },
                    then: [
                      { $invoke: 'weApp.runtime.hostingCancelTransfer' },
                      { $setLocal: 'hostingTransferConfirm', value: '' },
                    ],
                  },
                },
                { $setLocal: 'hostingTransferTo', value: value('hostingPayoutAddress') },
              ],
            }),
          ),
        ]),
        when(
          'weApp.runtime.hostingPayoutAddress',
          hint({ $: '`Saved payout address: ${weApp.runtime.hostingPayoutAddress}`' }),
        ),
      ],
      '100',
    ),
    {
      type: 'we-form-field',
      props: { label: 'Recipient (Unyt wallet address or hosted user’s email)' },
      children: [
        {
          type: 'we-input',
          props: {
            type: 'text',
            value: { $: 'local.hostingTransferTo' },
            disabled: value('hostingWizard.busy'),
            onInput: [
              { $setLocal: 'hostingTransferTo', value: { $: 'event.detail' } },
              // Typing changes what was reviewed: a kept review would send somewhere else.
              {
                $if: {
                  condition: { $: 'weApp.runtime.hostingTransferReview' },
                  then: [
                    { $invoke: 'weApp.runtime.hostingCancelTransfer' },
                    { $setLocal: 'hostingTransferConfirm', value: '' },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
    when(
      'count(weApp.runtime.hostingUsers)',
      stack(
        [
          hint('Or pick a hosted user:'),
          row([
            {
              type: '$each',
              props: { items: value('hostingUsers'), as: 'payee' },
              children: [
                when(
                  'payee.email && payee.walletAddress',
                  button({ $: 'payee.email' }, 'hostingReviewTransfer', [], {
                    variant: 'ghost',
                    onClick: [
                      // A pick whose wallet is not the reviewed recipient voids that review — the
                      // review's own address is compared, not the field, which another page's
                      // review (Send now) never wrote.
                      {
                        $if: {
                          condition: {
                            $: 'weApp.runtime.hostingTransferReview && weApp.runtime.hostingTransferRecipient != payee.walletAddress',
                          },
                          then: [
                            { $invoke: 'weApp.runtime.hostingCancelTransfer' },
                            { $setLocal: 'hostingTransferConfirm', value: '' },
                          ],
                        },
                      },
                      { $setLocal: 'hostingTransferTo', value: { $: 'payee.email' } },
                    ],
                  }),
                ),
              ],
            },
          ]),
        ],
        '100',
      ),
    ),
    field(ledgerText('Amount in {unit}'), 'hostingTransferAmount', 'number'),
    row([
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
    ]),
    when(
      'weApp.runtime.hostingTransferReview',
      stack([
        { type: 'we-alert', props: { tone: 'warning' }, children: [body(value('hostingTransferReview'))] },
        // The typed SEND is bound to the review it was typed under: a review that replaces it —
        // Send now included — asks for its own.
        {
          type: 'we-form-field',
          props: { label: 'Type SEND to confirm' },
          children: [
            {
              type: 'we-input',
              props: {
                type: 'text',
                value: { $: 'local.hostingTransferConfirm' },
                disabled: value('hostingWizard.busy'),
                onInput: [
                  { $setLocal: 'hostingTransferConfirm', value: { $: 'event.detail' } },
                  { $setLocal: 'hostingTransferConfirmFor', value: value('hostingTransferReview') },
                ],
              },
            },
          ],
        },
        row([
          button(ledgerText('Send {unit}'), 'hostingConfirmTransfer', [{ $: 'local.hostingTransferConfirm' }], {
            variant: 'solid',
            disabled: {
              $: "weApp.runtime.hostingWizard.busy || local.hostingTransferConfirm != 'SEND' || local.hostingTransferConfirmFor != weApp.runtime.hostingTransferReview",
            },
            onClick: [
              { $invoke: 'weApp.runtime.hostingConfirmTransfer', args: [{ $: 'local.hostingTransferConfirm' }] },
              { $setLocal: 'hostingTransferConfirm', value: '' },
              { $setLocal: 'hostingTransferConfirmFor', value: '' },
            ],
          }),
          {
            type: 'we-button',
            props: {
              variant: 'ghost',
              size: 'sm',
              onClick: [
                { $invoke: 'weApp.runtime.hostingCancelTransfer' },
                { $setLocal: 'hostingTransferConfirm', value: '' },
                { $setLocal: 'hostingTransferConfirmFor', value: '' },
              ],
            },
            children: ['Cancel'],
          },
        ]),
      ]),
    ),
  ],
  {
    blurb: ledgerText(
      'Send from this host’s wallet to {address} or a hosted user’s email. The node may need its admin credential, and the recipient’s node accepts the transfer.',
    ),
  },
);

/** One transfer: what happened, when, how much and with whom; Details opens the rest. */
const historyRow: SchemaNode = stack(
  [
    listRow([
      stack(
        [
          { type: 'we-text', children: [{ $: "`${entry.label}${entry.amount ? ' · ' + entry.amount : ''}`" }] },
          hint({
            $: "`${entry.direction == 'in' ? 'from ' : entry.direction == 'out' ? 'to ' : ''}${entry.counterparty}${entry.date ? ' · ' + entry.date : ''}`",
          }),
        ],
        '100',
      ),
      when(
        'count(entry.details)',
        button({ $: "local.hostingHistoryRow == entry.key ? 'Hide' : 'Details'" }, 'hostingLoadWallet', [], {
          variant: 'ghost',
          // Opening a row reads nothing, so it stays usable while the wallet reloads.
          disabled: false,
          onClick: {
            $setLocal: 'hostingHistoryRow',
            value: { $: "local.hostingHistoryRow == entry.key ? '' : entry.key" },
          },
        }),
      ),
    ]),
    when('local.hostingHistoryRow == entry.key', {
      type: '$each',
      props: { items: { $: 'entry.details' }, as: 'line' },
      children: [pre({ $: 'line' })],
    }),
  ],
  '100',
);

/** The node's own wallet, as the ADAM Launcher's Wallet shows it: balance, receive, in/out, history. */
const walletBody: SchemaNode = card(
  'Wallet',
  [
    ...balanceReading(
      'hostingWalletView',
      {
        type: 'we-text',
        props: { variant: 'heading-lg', tag: 'p' },
        children: [value('hostingWalletView.balance')],
      },
      { type: 'we-text', props: { variant: 'heading-lg', tag: 'p' }, children: ['No balance yet'] },
    ),
    when(
      "weApp.runtime.hostingWalletView.balance && weApp.runtime.hostingWalletView.balanceStatus == 'failed'",
      hint('This is the last known balance. The latest read failed; it is tried again.'),
    ),
    when('weApp.runtime.hostingWalletView.proposed', body(value('hostingWalletView.proposed'))),
    when('weApp.runtime.hostingWalletView.feesOwed', body(value('hostingWalletView.feesOwed'))),
    // Totals over the loaded history page only — before a page is read they are not zero.
    when(
      'weApp.runtime.hostingWalletView.historyRead',
      body({
        $: '`In: ${weApp.runtime.hostingWalletView.incoming.total} (${weApp.runtime.hostingWalletView.incoming.count}) · Out: ${weApp.runtime.hostingWalletView.outgoing.total} (${weApp.runtime.hostingWalletView.outgoing.count})`',
      }),
    ),
    when(
      "weApp.runtime.hostingWalletView.historyRead || weApp.runtime.hostingWalletView.historyStatus == 'ok'",
      hint(value('hostingWalletView.scope')),
    ),
    when(
      "!weApp.runtime.hostingWalletView.historyRead && weApp.runtime.hostingWalletView.historyStatus == 'idle'",
      waiting('Loading history…'),
    ),
    when(
      "!weApp.runtime.hostingWalletView.historyRead && weApp.runtime.hostingWalletView.historyStatus == 'failed'",
      waiting('Could not read the wallet history yet. Trying again…'),
    ),
    hint('Incoming payments may include gifts or refunds. This is not a lifetime hosting-earnings statement.'),
    when(
      'weApp.runtime.hostingWalletView.address',
      stack(
        [
          { type: 'we-text', props: { variant: 'label' }, children: ['Receive'] },
          hint(ledgerText('Others pay this host at this {currency} address.')),
          pre(value('hostingWalletView.address')),
        ],
        '100',
      ),
    ),
    disclosure('Show history', 'hostingHistoryOpen', [
      when(
        'weApp.runtime.hostingWalletView.historyRead && !count(weApp.runtime.hostingWalletView.entries)',
        hint('No transactions on the loaded page.'),
      ),
      when('!weApp.runtime.hostingWalletView.historyRead', hint('No history is loaded yet.')),
      {
        type: '$each',
        props: { items: value('hostingWalletView.entries'), as: 'entry' },
        children: [historyRow],
      },
    ]),
  ],
  {
    blurb: ledgerText(
      'This is the host operator’s own wallet on the ledger, not a hosted user’s payment wallet. Amounts show in {unit} with two decimals.',
    ),
  },
);

/*
 * The dashboard's sections, exported for other pages (host mode's Users page) to embed unchanged.
 * Each carries its own `$localState`, so it needs nothing from the page around it, and reads only
 * `weApp.runtime.hosting*` members.
 */

/** The node's own wallet: balance, pending and fees, settled in/out, receive address, history rows. */
export const walletSection: SchemaNode = {
  ...walletBody,
  $localState: {
    hostingHistoryOpen: { type: 'boolean' as const, initial: false },
    hostingHistoryRow: { type: 'string' as const, initial: '' },
  },
};
/** Send: payout address, recipient (or a hosted user), amount, review, and the typed SEND confirmation. */
export const sendSection: SchemaNode = {
  ...sendCard,
  $localState: {
    hostingPayout: { type: 'string' as const, initial: '' },
    hostingTransferTo: { type: 'string' as const, initial: '' },
    hostingTransferAmount: { type: 'string' as const, initial: '' },
    hostingTransferConfirm: { type: 'string' as const, initial: '' },
    // The review text the typed SEND belongs to — a replaced review is not confirmed by it.
    hostingTransferConfirmFor: { type: 'string' as const, initial: '' },
  },
};

const paidDashboard: SchemaNode = when(
  "weApp.runtime.hostingWizard.step == 'dashboard'",
  stack([
    card(
      'Hosting dashboard',
      [
        when(
          '!weApp.runtime.hostingSnapshot.networkHash',
          hint('Network installation is still pending. Reopen Settings to check progress.'),
        ),
        when('weApp.runtime.hostingSnapshot.installError', pre(value('hostingSnapshot.installError'))),
        when('weApp.runtime.hostingSnapshot.balanceError', pre(value('hostingSnapshot.balanceError'))),
        ...reachabilityNotice,
        hostedUsersSection,
        inlineStatus('dashboard'),
      ],
      {
        step: 'Step 5 of 5',
        blurb: ledgerText('{currency} setup saved. Review payments, hosted users and your wallet here.'),
      },
    ),
    card('Prices', [pricesSection], {
      blurb: 'Every operation this host meters, with the price hosted users pay. Edit a row to change it.',
    }),
    walletSection,
    sendSection,
  ]),
);

/** Once hosting is on: the decisions made, each with a way back, and the one being made. */
export const hostingWizard: SchemaNode = when(
  'weApp.runtime.hostingEnabled',
  stack(
    [
      listRow([
        hint({
          $: "weApp.runtime.hostingFreeAccess ? 'Current mode: Free for everyone' : 'Current mode: Paid with ' + (weApp.runtime.hostingLedger.currency ?? 'the ledger')",
        }),
      ]),
      // Completed decisions stay compact, with an explicit way back.
      summary,
      reachabilityStep,
      when(
        "weApp.runtime.hostingWizard.step == 'dashboard'",
        row([
          // The runtime owns the displayed URL and verification together, including after a restart.
          {
            type: 'we-button',
            props: {
              variant: 'soft',
              size: 'sm',
              disabled: value('hostingWizard.busy'),
              onClick: [
                {
                  $invoke: 'weApp.runtime.hostingPublicUrlChanged',
                  args: [{ $: 'weApp.runtime.hostingReachability.publicUrl' }],
                },
                { $invoke: 'weApp.runtime.hostingWizardEdit', args: ['reachability'] },
              ],
            },
            children: ['Public URL · edit'],
          },
        ]),
      ),
      modeStep,
      freeDashboard,
      when('!weApp.runtime.hostingFreeAccess', stack([accountStep, verifyStep, joinStep, pricesStep, paidDashboard])),
    ],
    '400',
  ),
);

/** Operator-only wizard: only the current decision is expanded. Settings are the node’s. */
export const hostingSection: SchemaNode = when(
  'weApp.runtime.canManageHosting',
  stack(
    [
      heading(
        'Hosting',
        ledgerText('Share this computer with other people for free, or earn {currency} for the resources they use.'),
      ),
      // While hosting is on the app is in host mode; this is the way back to its dashboard.
      when(
        "weApp.runtime.hostMode && shell.activeView != 'host'",
        listRow([
          hint('This computer is a host.'),
          {
            type: 'we-button',
            props: { variant: 'solid', size: 'sm', onClick: { $invoke: 'shell.openView', args: ['host'] } },
            children: ['Open host dashboard'],
          },
        ]),
      ),
      enableCard,
      hostingWizard,
    ],
    '400',
  ),
);
