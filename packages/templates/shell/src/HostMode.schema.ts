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
        stat('Hosted users', [{ $: `${dash('users')}` }]),
        stat('Online now', [{ $: `${dash('online')}` }]),
        when(
          dash('earned'),
          stat('Earned', [{ $: dash('earned') }], hint({ $: `'Loaded wallet page only. ' + ${dash('earnedScope')}` })),
        ),
        when(dash('balance'), stat('Wallet', [{ $: dash('balance') }])),
      ],
    },
    card('Online now', [
      when(`!${dash('online')}`, hint('Nobody is online right now.')),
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
const payoutCard: SchemaNode = card(
  'Payout',
  [
    when(
      '!weApp.runtime.hostingPayoutSupported',
      hint('Automatic payout is not supported by this node yet. Send earnings on by hand below.'),
    ),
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

const walletPage = stack(
  [
    heading('Wallet', 'This computer’s own wallet: what hosted users paid, and sending it on.'),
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
  $localState: { ...hostingLocalState, hostPayoutAddress: { type: 'string' as const, initial: '' } },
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
