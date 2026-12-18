/**
 * Host mode: the app of a computer that hosts other people.
 *
 * While hosting is on (`weApp.runtime.hostMode`) the app opens here instead of on the person's own
 * spaces, so it is plain that this node is a host. A rail on the left (Dashboard, Users, Prices,
 * Wallet, Node) and nothing of the person's own: no spaces, no assistant. "Stop hosting" turns
 * hosting off, and the app goes back to the normal one.
 *
 * The pages reuse the hosting sections of Settings → Hosting (`HostingSettings.schema.ts`); the Node
 * page is that whole section, so setup that is not finished goes on there.
 *
 * A hosted user is shown by email or DID, with counts and credits. Never by the name or content of
 * their spaces.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { hint, stack, when } from './HostingReachability.schema';
import {
  button,
  card,
  field,
  heading,
  hostingActionStatus,
  hostingLocalState,
  hostingRatesEditor,
  hostingSection,
  hostingTransferCard,
  hostingUsersList,
  hostingWalletCard,
  listRow,
  row,
} from './HostingSettings.schema';

const go = (path: string) => ({ $invoke: 'navigation.navigate', args: [path] });

/** One entry in the host rail, lit on its own page. */
function navItem(label: string, icon: string, path: string): SchemaNode {
  const selected = path === '/' ? "navigation.currentPath == '/'" : `navigation.segments[0] == '${path.slice(1)}'`;
  return {
    type: 'we-button',
    props: {
      variant: { $: `(${selected}) ? 'soft' : 'ghost'` },
      ax: 'start',
      onClick: go(path),
      smUpProps: { width: '100%' },
    },
    children: [
      { type: 'we-icon', props: { name: icon } },
      { type: 'we-text', children: [label] },
    ],
  };
}

/** One number on the dashboard: what it counts, the number, and an optional line under it. */
function stat(label: string, value: SchemaNode['children'], note?: SchemaNode): SchemaNode {
  return {
    type: 'Card',
    props: { bg: 'surface', flex: '1', minWidth: '160px' },
    children: [
      stack(
        [
          hint(label),
          { type: 'we-text', props: { variant: 'heading-md' }, children: value ?? [] },
          ...(note ? [note] : []),
        ],
        '100',
      ),
    ],
  };
}

const dash = (path: string) => `weApp.runtime.hostingDashboard.${path}`;

const finishSetup: SchemaNode = when("weApp.runtime.hostingWizard.step != 'dashboard'", {
  type: 'we-alert',
  props: { tone: 'warning' },
  children: [
    stack([
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Finish setting up this host'] },
      hint('Hosting is on, but setup is not done. Other people may not be able to reach or use this computer yet.'),
      row([
        { type: 'we-button', props: { variant: 'solid', size: 'sm', onClick: go('/node') }, children: ['Open setup'] },
      ]),
    ]),
  ],
});

const dashboardPage: SchemaNode = stack(
  [
    heading('Dashboard', 'Who uses this computer, who is online, and what it has earned.'),
    finishSetup,
    {
      type: 'Row',
      props: { gap: '300', wrap: true, width: '100%' },
      children: [
        // The counts appear only once the hosted-users read has answered; before it they are not zero.
        when(dash('usersRead'), stat('Hosted users', [{ $: `${dash('users')}` }])),
        when(dash('usersRead'), stat('Online now', [{ $: `${dash('online')}` }])),
        when(
          dash('earned'),
          stat('Earned', [{ $: dash('earned') }], hint({ $: `'Loaded wallet page only. ' + ${dash('earnedScope')}` })),
        ),
        when(dash('balance'), stat('Wallet', [{ $: dash('balance') }])),
      ],
    },
    card('Online now', [
      when(`${dash('usersRead')} && !${dash('online')}`, hint('Nobody is online right now.')),
      {
        type: '$each',
        props: { items: { $: dash('onlineUsers') }, as: 'user' },
        children: [
          listRow([
            { type: 'we-text', props: { overflowWrap: 'anywhere' }, children: [{ $: 'user.name' }] },
            hint({ $: 'user.standing' }),
          ]),
        ],
      },
    ]),
    card('Needs attention', [
      when(`!count(${dash('attention')})`, hint('Nothing needs attention.')),
      {
        type: '$each',
        props: { items: { $: dash('attention') }, as: 'item' },
        children: [
          listRow([
            { type: 'we-text', props: { overflowWrap: 'anywhere' }, children: [{ $: 'item.text' }] },
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                onClick: { $invoke: 'navigation.navigate', args: [{ $: "'/' + item.page" }] },
              },
              children: ['Open'],
            },
          ]),
        ],
      },
    ]),
    when(
      `count(${dash('recent')})`,
      card(
        'Last payments',
        [
          {
            type: '$each',
            props: { items: { $: dash('recent') }, as: 'payment' },
            children: [
              listRow([
                { type: 'we-text', children: [{ $: 'payment.amount' }] },
                hint({ $: "payment.from + (payment.date ? ' · ' + payment.date : '')" }),
              ]),
            ],
          },
        ],
        { blurb: 'Incoming payments on the loaded wallet page.' },
      ),
    ),
  ],
  '500',
);

const usersPage = stack(
  [
    heading('Users', 'The people this computer hosts. Their spaces stay theirs: you see counts and credits only.'),
    card('', [hostingUsersList]),
  ],
  '500',
);

const pricesPage = stack(
  [
    heading('Prices', 'What hosted users pay for each operation this computer meters.'),
    hostingActionStatus,
    when('weApp.runtime.hostingFreeAccess', {
      type: 'we-alert',
      props: { tone: 'neutral' },
      children: [hint('Hosting is free for everyone. Prices apply once you switch to paid hosting on the Node page.')],
    }),
    card('', hostingRatesEditor),
  ],
  '500',
);

/**
 * Sending the earnings on to the operator's own address. Automatic payout needs the executor's
 * payout support (`weApp.runtime.hostingPayoutSupported`), which no node has yet; until then "Send
 * now" fills the transfer below with the address and the whole balance, and goes through the same
 * review and typed SEND confirmation.
 */
const manualPayoutCard: SchemaNode = card(
  'Payout',
  [
    hint({
      $: "weApp.runtime.hostingPayout.probeFailed ? 'Automatic payout could not be checked on this node — it is checked again. Send earnings on by hand meanwhile.' : 'Automatic payout is not supported by this node. Send earnings on by hand.'",
    }),
    field('Payout address (your own agent key)', 'hostPayoutAddress'),
    row([
      button('Send now', 'hostingReviewTransfer', [], {
        variant: 'solid',
        disabled: {
          $: 'weApp.runtime.hostingWizard.busy || !local.hostPayoutAddress || !weApp.runtime.hostingDashboard.balanceAmount',
        },
        onClick: [
          { $setLocal: 'hostingTransferTo', value: { $: 'local.hostPayoutAddress' } },
          { $setLocal: 'hostingTransferAmount', value: { $: 'weApp.runtime.hostingDashboard.balanceAmount' } },
          { $setLocal: 'hostingTransferConfirm', value: '' },
          {
            $invoke: 'weApp.runtime.hostingReviewTransfer',
            args: [{ $: 'local.hostPayoutAddress' }, { $: 'weApp.runtime.hostingDashboard.balanceAmount' }],
          },
        ],
      }),
    ]),
    when(
      '!weApp.runtime.hostingDashboard.balanceAmount',
      hint('The wallet balance is not known yet, so there is nothing to send.'),
    ),
  ],
  {
    blurb:
      'Sends the whole wallet balance to your address. You review the transfer and type SEND before anything leaves.',
  },
);

const pv = (name: string) => ({ $: `weApp.runtime.hostingPayout.${name}` });
const payoutBusy = { $: 'weApp.runtime.hostingPayout.busy' };
const payoutButton = (
  label: string,
  action: string,
  args: SchemaNode['children'],
  extra: Record<string, unknown> = {},
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'soft',
    size: 'sm',
    disabled: payoutBusy,
    onClick: { $invoke: `weApp.runtime.${action}`, args },
    ...extra,
  },
  children: [label],
});
const localField = (label: string, name: string, placeholder = ''): SchemaNode => ({
  type: 'we-form-field',
  props: { label },
  children: [
    {
      type: 'we-input',
      props: {
        placeholder,
        value: { $: `local.${name}` },
        disabled: payoutBusy,
        onInput: { $setLocal: name, value: { $: 'event.detail' } },
      },
    },
  ],
});

/**
 * Automatic payout, run by the node (ad4m#2274): where it stands, the address, the schedule in local
 * time, a payout by hand, and the log. A new address is saved only with its last four characters
 * typed back, and pauses payouts until one payout by hand to it succeeds.
 */
const autoPayoutCard: SchemaNode = card(
  'Automatic payout',
  [
    when('weApp.runtime.hostingPayout.error', {
      type: 'we-alert',
      props: { tone: 'danger' },
      children: [hint(pv('error'))],
    }),
    when('weApp.runtime.hostingPayout.progress', hint(pv('progress'))),
    when('weApp.runtime.hostingPayout.statusText', {
      type: 'we-alert',
      props: {
        tone: {
          $: "weApp.runtime.hostingPayout.phase == 'failed' || weApp.runtime.hostingPayout.phase == 'awaitingConfirmation' ? 'warning' : 'neutral'",
        },
      },
      children: [
        stack(
          [
            { type: 'we-text', children: [pv('statusText')] },
            when(
              'weApp.runtime.hostingPayout.nextRun',
              hint({ $: "'Next payout: ' + weApp.runtime.hostingPayout.nextRun + ' (your time)'" }),
            ),
            when(
              'weApp.runtime.hostingPayout.consecutiveFailures',
              hint({ $: "'Failed attempts in a row: ' + weApp.runtime.hostingPayout.consecutiveFailures" }),
            ),
          ],
          '100',
        ),
      ],
    }),
    listRow([
      stack(
        [
          { type: 'we-text', props: { variant: 'label' }, children: ['Pay out automatically'] },
          hint('The node sends your earnings to your address at the times below, also while this app is closed.'),
        ],
        '100',
      ),
      {
        type: 'we-switch',
        props: {
          label: 'Pay out automatically',
          checked: pv('enabled'),
          disabled: payoutBusy,
          onChange: { $invoke: 'weApp.runtime.hostingPayoutSetEnabled', args: [{ $: 'event.detail' }] },
        },
      },
    ]),
    // The address, and changing it.
    stack(
      [
        { type: 'we-text', props: { variant: 'label' }, children: ['Payout address'] },
        {
          type: 'we-text',
          props: { overflowWrap: 'anywhere' },
          children: [
            {
              $: "weApp.runtime.hostingPayout.address ? weApp.runtime.hostingPayout.address : 'No payout address set.'",
            },
          ],
        },
        when(
          'weApp.runtime.hostingPayout.address && !weApp.runtime.hostingPayout.addressConfirmed',
          hint('Not confirmed yet: automatic payouts start after one payout by hand to this address succeeds.'),
        ),
        when(
          '!local.hostPayoutChanging',
          row([
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                disabled: payoutBusy,
                onClick: { $setLocal: 'hostPayoutChanging', value: true },
              },
              children: [{ $: "weApp.runtime.hostingPayout.address ? 'Change address' : 'Set address'" }],
            },
          ]),
        ),
        when(
          'local.hostPayoutChanging',
          stack([
            localField('New payout address (your own agent key)', 'hostPayoutNewAddress', 'uhCAk…'),
            localField('Type the last 4 characters of that address', 'hostPayoutLastFour'),
            hint('A new address pauses automatic payouts until one payout by hand to it succeeds.'),
            row([
              payoutButton(
                'Save address',
                'hostingPayoutSetAddress',
                [{ $: 'local.hostPayoutNewAddress' }, { $: 'local.hostPayoutLastFour' }],
                {
                  variant: 'solid',
                  onClick: {
                    $invoke: 'weApp.runtime.hostingPayoutSetAddress',
                    args: [{ $: 'local.hostPayoutNewAddress' }, { $: 'local.hostPayoutLastFour' }],
                    // The editor closes on a committed save; on a refusal it stays with what was typed.
                    onSuccess: [
                      {
                        $if: {
                          condition: { $: 'result' },
                          then: [
                            { $setLocal: 'hostPayoutLastFour', value: '' },
                            { $setLocal: 'hostPayoutChanging', value: false },
                          ],
                        },
                      },
                    ],
                  },
                },
              ),
              {
                type: 'we-button',
                props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'hostPayoutChanging', value: false } },
                children: ['Cancel'],
              },
            ]),
          ]),
        ),
      ],
      '200',
    ),
    // The schedule, in local time.
    stack(
      [
        { type: 'we-text', props: { variant: 'label' }, children: ['Schedule'] },
        hint({
          $: "'Every day at ' + (weApp.runtime.hostingPayout.timesLocal ? weApp.runtime.hostingPayout.timesLocal : '—') + ' (your time). Keeps ' + weApp.runtime.hostingPayout.keepBalance + ' on the node, skips payouts under ' + weApp.runtime.hostingPayout.minAmount + (weApp.runtime.hostingPayout.maxAmount ? ', and waits for you above ' + weApp.runtime.hostingPayout.maxAmount : '') + '.'",
        }),
        when(
          '!local.hostPayoutScheduling',
          row([
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                disabled: payoutBusy,
                onClick: [
                  { $setLocal: 'hostPayoutTimes', value: pv('timesLocal') },
                  // The value the editor opened with: "was the times field edited" is measured
                  // against it, since the stored times may themselves move while the editor sits.
                  { $setLocal: 'hostPayoutTimesOpen', value: pv('timesLocal') },
                  { $setLocal: 'hostPayoutKeep', value: pv('keepBalance') },
                  { $setLocal: 'hostPayoutMin', value: pv('minAmount') },
                  { $setLocal: 'hostPayoutMax', value: pv('maxAmount') },
                  { $setLocal: 'hostPayoutScheduling', value: true },
                ],
              },
              children: ['Edit schedule'],
            },
          ]),
        ),
        when(
          'local.hostPayoutScheduling',
          stack([
            localField('Times, your time (one to four, e.g. 02:00, 14:00)', 'hostPayoutTimes'),
            localField('Keep on the node', 'hostPayoutKeep'),
            localField('Only pay out above', 'hostPayoutMin'),
            localField('Wait for me above', 'hostPayoutMax'),
            row([
              payoutButton(
                'Save schedule',
                'hostingPayoutSetSchedule',
                [
                  {
                    $: 'local.hostPayoutTimes == local.hostPayoutTimesOpen ? null : local.hostPayoutTimes',
                  },
                  { $: 'local.hostPayoutKeep' },
                  { $: 'local.hostPayoutMin' },
                  { $: 'local.hostPayoutMax' },
                ],
                {
                  variant: 'solid',
                  onClick: {
                    $invoke: 'weApp.runtime.hostingPayoutSetSchedule',
                    args: [
                      // The stored times are rewritten only from an edited field (null keeps them):
                      // edited means changed since the editor opened, not since the node last read.
                      {
                        $: 'local.hostPayoutTimes == local.hostPayoutTimesOpen ? null : local.hostPayoutTimes',
                      },
                      { $: 'local.hostPayoutKeep' },
                      { $: 'local.hostPayoutMin' },
                      { $: 'local.hostPayoutMax' },
                    ],
                    onSuccess: [
                      {
                        $if: {
                          condition: { $: 'result' },
                          then: [{ $setLocal: 'hostPayoutScheduling', value: false }],
                        },
                      },
                    ],
                  },
                },
              ),
              {
                type: 'we-button',
                props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'hostPayoutScheduling', value: false } },
                children: ['Cancel'],
              },
            ]),
          ]),
        ),
      ],
      '200',
    ),
    // A payout by hand: past the threshold and the cap, and what confirms a new address. The
    // confirmation is gated on the settings on screen being a current read — a stale or failed
    // config read could otherwise approve a payout under settings the node no longer holds.
    when(
      'weApp.runtime.hostingPayout.address',
      stack([
        when(
          '!local.hostPayNowConfirm',
          row([
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                disabled: {
                  $: 'weApp.runtime.hostingPayout.busy || !weApp.runtime.hostingPayout.configFresh',
                },
                onClick: { $setLocal: 'hostPayNowConfirm', value: true },
              },
              children: ['Pay out now'],
            },
          ]),
        ),
        when(
          '!weApp.runtime.hostingPayout.configFresh',
          hint('Reading the node’s current payout settings — the payout can be confirmed once they arrive.'),
        ),
        when('local.hostPayNowConfirm', {
          type: 'we-alert',
          props: { tone: 'warning' },
          children: [
            stack([
              {
                type: 'we-text',
                children: [
                  {
                    $: "'Send everything above the amount kept on the node to ' + weApp.runtime.hostingPayout.address + ' now?'",
                  },
                ],
              },
              row([
                payoutButton('Pay out now', 'hostingPayoutNow', [], {
                  variant: 'solid',
                  disabled: {
                    $: 'weApp.runtime.hostingPayout.busy || !weApp.runtime.hostingPayout.configFresh',
                  },
                  onClick: [
                    { $setLocal: 'hostPayNowConfirm', value: false },
                    { $invoke: 'weApp.runtime.hostingPayoutNow', args: [] },
                  ],
                }),
                {
                  type: 'we-button',
                  props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'hostPayNowConfirm', value: false } },
                  children: ['Cancel'],
                },
              ]),
            ]),
          ],
        }),
      ]),
    ),
    // The log, newest first.
    stack(
      [
        { type: 'we-text', props: { variant: 'label' }, children: ['Payout log'] },
        when('weApp.runtime.hostingPayout.logRead && !count(weApp.runtime.hostingPayout.log)', hint('No payouts yet.')),
        {
          type: '$each',
          props: { items: pv('log'), as: 'entry' },
          children: [
            listRow([
              { type: 'we-text', children: [{ $: 'entry.when' }] },
              hint({ $: "entry.text + (entry.tx ? ' · ' + entry.tx : '')" }),
            ]),
          ],
        },
      ],
      '200',
    ),
  ],
  {
    blurb:
      'Your earnings go from this node to your own address on a schedule. Changes need this computer’s admin access.',
  },
);

const payoutCard: SchemaNode = {
  type: '$if',
  props: { condition: { $: 'weApp.runtime.hostingPayoutSupported' }, then: autoPayoutCard, else: manualPayoutCard },
};

const walletPage = stack(
  [
    heading('Wallet', 'This computer’s own wallet: what hosted users paid, and sending it on.'),
    hostingActionStatus,
    payoutCard,
    hostingWalletCard,
    hostingTransferCard,
  ],
  '500',
);

/** The header: says this is a host, and offers the way out. */
const header: SchemaNode = {
  type: 'Column',
  props: { gap: '300', width: '100%', pb: '400', borderBottom: '1px solid border' },
  $localState: { hostStopConfirm: { type: 'boolean', initial: false } },
  children: [
    {
      type: 'Row',
      props: { gap: '300', ay: 'center', ax: 'between', wrap: true, width: '100%' },
      children: [
        {
          type: 'Row',
          props: { gap: '300', ay: 'center' },
          children: [
            { type: 'we-icon', props: { name: 'hard-drives', size: '28px' } },
            stack(
              [
                { type: 'we-text', props: { variant: 'heading-sm', tag: 'h1' }, children: ['Host mode'] },
                hint('This computer hosts other people. Your own spaces come back when you stop hosting.'),
              ],
              '100',
            ),
          ],
        },
        {
          type: 'we-button',
          props: { variant: 'soft', tone: 'danger', onClick: { $setLocal: 'hostStopConfirm', value: true } },
          children: ['Stop hosting'],
        },
      ],
    },
    when('local.hostStopConfirm', {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        stack([
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Stop hosting on this computer?'] },
          hint(
            'Hosted people can no longer use it. Their accounts and your wallet stay, and you can turn hosting on again in Settings → Hosting.',
          ),
          row([
            button('Stop hosting', 'hostingSetEnabled', [false], {
              variant: 'solid',
              onClick: [
                { $setLocal: 'hostStopConfirm', value: false },
                { $invoke: 'weApp.runtime.hostingSetEnabled', args: [false] },
              ],
            }),
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'hostStopConfirm', value: false } },
              children: ['Cancel'],
            },
          ]),
        ]),
      ],
    }),
  ],
};

const page = (children: SchemaNode[]) => ({
  $localState: {
    ...hostingLocalState,
    hostPayoutAddress: { type: 'string' as const, initial: '' },
    hostPayoutChanging: { type: 'boolean' as const, initial: false },
    hostPayoutNewAddress: { type: 'string' as const, initial: '' },
    hostPayoutLastFour: { type: 'string' as const, initial: '' },
    hostPayoutScheduling: { type: 'boolean' as const, initial: false },
    hostPayoutTimes: { type: 'string' as const, initial: '' },
    hostPayoutTimesOpen: { type: 'string' as const, initial: '' },
    hostPayoutKeep: { type: 'string' as const, initial: '' },
    hostPayoutMin: { type: 'string' as const, initial: '' },
    hostPayoutMax: { type: 'string' as const, initial: '' },
    hostPayNowConfirm: { type: 'boolean' as const, initial: false },
  },
  type: 'Column' as const,
  props: { gap: '600', width: '100%' },
  children,
});

export const hostModeTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: {
    name: 'Host mode',
    description: 'This computer as a host: its users, prices, wallet and node.',
    icon: 'hard-drives',
  },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'chrome', ax: 'center' },
  routes: [
    { path: '/', ...page([dashboardPage]) },
    { path: '/users', ...page([usersPage]) },
    { path: '/prices', ...page([pricesPage]) },
    { path: '/wallet', ...page([walletPage]) },
    { path: '/node', ...page([hostingSection]) },
    { path: '*', ...page([dashboardPage]) },
  ],
  children: [
    {
      type: 'Column',
      props: {
        px: '300',
        py: '500',
        gap: '500',
        maxWidth: '1120px',
        width: '100%',
        smUpProps: { px: '400', py: '700' },
      },
      children: [
        header,
        {
          type: 'Row',
          props: { gap: '600', width: '100%', ay: 'start', wrap: true },
          children: [
            {
              type: 'Row',
              props: { gap: '100', wrap: true, width: '100%', smUpProps: { width: '200px', minWidth: '200px' } },
              children: [
                navItem('Dashboard', 'gauge', '/'),
                navItem('Users', 'users', '/users'),
                navItem('Prices', 'tag', '/prices'),
                navItem('Wallet', 'wallet', '/wallet'),
                navItem('Node', 'hard-drives', '/node'),
              ],
            },
            { type: 'Column', props: { flex: '1', gap: '600', minWidth: '0' }, children: [{ type: '$routes' }] },
          ],
        },
      ],
    },
  ],
};
