/**
 * Host mode: the app of a computer that hosts other people.
 *
 * While hosting is on (`weApp.runtime.hostMode`) this is the whole app. The app's rail holds the
 * host's pages instead of the person's own (`hostRailPages` in `@we/template-kit`): Dashboard, Users,
 * Prices, Wallet, Node, then Settings and Stop hosting. No spaces, no assistant. The shell keeps this
 * view open while hosting (`RuntimeStore`), so nothing leads back into the personal app; Stop hosting
 * (`/stop`, asked first) turns hosting off, and the normal app comes back.
 *
 * The pages reuse the hosting sections of Settings → Hosting (`HostingSettings.schema.ts`); the Node
 * page is that whole section, so setup that is not finished goes on there.
 *
 * A hosted user is shown by email or DID, with counts and credits. Never by the name or content of
 * their spaces.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { HOST_MODES } from '@we/template-kit';

import { hint, stack, when } from './HostingReachability.schema';
import {
  balanceReading,
  button,
  card,
  field,
  heading,
  hostedUsersSection,
  hostingActionStatus,
  hostingLocalState,
  hostingSection,
  listRow,
  pricesSection,
  row,
  sendSection,
  walletSection,
} from './HostingSettings.schema';

const go = (path: string) => ({ $invoke: 'navigation.navigate', args: [path] });

/** A dashboard number's box: what it counts, over what it says. */
const statCard = (label: string, children: SchemaNode[]): SchemaNode => ({
  type: 'Card',
  props: { bg: 'surface', flex: '1', minWidth: '160px' },
  children: [stack([hint(label), ...children], '100')],
});
const statValue = (value: SchemaNode['children']): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'heading-md' },
  children: value ?? [],
});
/** One number on the dashboard: what it counts, the number, and an optional line under it. */
const stat = (label: string, value: SchemaNode['children'], note?: SchemaNode): SchemaNode =>
  statCard(label, [statValue(value), ...(note ? [note] : [])]);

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

/** Change mode: the Node page, at its mode step, where free and paid are chosen. */
const changeMode: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'soft',
    size: 'sm',
    onClick: [{ $invoke: 'weApp.runtime.hostingWizardEdit', args: ['mode'] }, go('/node')],
  },
  children: ['Change mode'],
};

/** The mode card's face: the mode's icon in its colour, the same mark the rail shows. */
const modeFace = (mode: (typeof HOST_MODES)['paid' | 'free']): SchemaNode => ({
  type: 'Row',
  props: {
    width: '48px',
    height: '48px',
    r: 'pill',
    ax: 'center',
    ay: 'center',
    flex: '0 0 auto',
    bg: mode.bg,
    color: mode.color,
  },
  children: [{ type: 'we-icon', props: { name: mode.icon, size: '700' } }],
});

const modeCardBody = (mode: (typeof HOST_MODES)['paid' | 'free'], title: string, lines: SchemaNode[]): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ay: 'center', wrap: true, width: '100%' },
  children: [
    modeFace(mode),
    {
      type: 'Column',
      props: { flex: '1', minWidth: '200px', gap: 'tight' },
      children: [{ type: 'we-text', props: { variant: 'heading-sm', tag: 'h2' }, children: [title] }, ...lines],
    },
    changeMode,
  ],
});

/**
 * Which mode this computer hosts in, first on the dashboard: paid with HoloFuel (the network, what
 * the prices are, the balance) or free for everyone. Both lead to the mode step on the Node page.
 */
const modeCard: SchemaNode = {
  type: 'Card',
  key: 'host-mode-card',
  props: { bg: 'surface', width: '100%' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'weApp.runtime.hostFree' },
        then: modeCardBody(HOST_MODES.free, 'Free hosting', [
          hint(
            'Everyone hosted here uses it for free. Nobody is billed, so there are no prices or wallet to look after.',
          ),
        ]),
        else: modeCardBody(HOST_MODES.paid, 'Paid hosting with HoloFuel', [
          hint({ $: "'Network: ' + (weApp.runtime.hostingLedger.currency ?? 'HoloFuel')" }),
          hint({
            $: "count(weApp.runtime.hostingRates.rows) ? (count(weApp.runtime.hostingRates.rows) + ' operations priced in ' + (weApp.runtime.hostingLedger.unit ?? 'HoloFuel') + (weApp.runtime.hostingRates.unsaved ? ' · some prices not saved yet' : '')) : 'No prices set yet'",
          }),
          ...balanceReading(
            'hostingDashboard',
            hint({ $: "'Balance: ' + weApp.runtime.hostingDashboard.balance" }),
            hint('No balance yet'),
          ),
        ]),
      },
    },
  ],
};

const dashboardPage: SchemaNode = stack(
  [
    heading('Dashboard', 'Who uses this computer, who is online, and what it has earned.'),
    modeCard,
    finishSetup,
    {
      type: 'Row',
      props: { gap: 'peers', wrap: true, width: '100%' },
      children: [
        // The counts appear only once the hosted-users read has answered; before it they are not zero.
        when(dash('usersRead'), stat('Hosted users', [{ $: `${dash('users')}` }])),
        when(dash('usersRead'), stat('Online now', [{ $: `${dash('online')}` }])),
        // Free hosting earns nothing: the mode card says so, and an old paid history is not this mode's.
        when(
          `!weApp.runtime.hostFree && ${dash('earned')}`,
          stat('Earned', [{ $: dash('earned') }], hint({ $: `'Loaded wallet page only. ' + ${dash('earnedScope')}` })),
        ),
        when(
          '!weApp.runtime.hostFree',
          statCard(
            'Wallet',
            balanceReading('hostingDashboard', statValue([{ $: dash('balance') }]), statValue(['No balance yet'])),
          ),
        ),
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
      // All-clear only once the hosted-users read answered and no read failure is on record —
      // a failed or missing read is not an empty list.
      when(
        `!count(${dash('attention')}) && ${dash('usersRead')} && !weApp.runtime.hostingWizard.stepErrors.dashboard`,
        hint('Nothing needs attention.'),
      ),
      when(
        `!count(${dash('attention')}) && weApp.runtime.hostingWizard.stepErrors.dashboard`,
        hint({
          $: "'Could not read this node yet: ' + weApp.runtime.hostingWizard.stepErrors.dashboard",
        }),
      ),
      when(
        `!count(${dash('attention')}) && !${dash('usersRead')} && !weApp.runtime.hostingWizard.stepErrors.dashboard`,
        hint('Reading this node…'),
      ),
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
    hostingActionStatus,
    card('', [hostedUsersSection]),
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
    card('', [pricesSection]),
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
      $: "weApp.runtime.hostingPayout.probeFailed ? 'Automatic payout could not be checked on this node — it is checked again. Send earnings on by hand meanwhile.' : weApp.runtime.hostingPayout.probeAnswered ? 'Automatic payout is not supported by this node. Send earnings on by hand.' : 'Checking whether this node offers automatic payout…'",
    }),
    field('Payout address (your Unyt wallet address, uhCAk…)', 'hostPayoutAddress'),
    row([
      button('Send now', 'hostingReviewTransfer', [], {
        variant: 'solid',
        // Only a known balance above zero is sendable; the balance being unread is its own case
        // below, and a replacement review binds its own SEND (the confirm field is keyed to it).
        disabled: {
          $: 'weApp.runtime.hostingWizard.busy || !local.hostPayoutAddress || !(weApp.runtime.hostingDashboard.balanceAmount > 0)',
        },
        onClick: {
          $invoke: 'weApp.runtime.hostingReviewTransfer',
          args: [{ $: 'local.hostPayoutAddress' }, { $: 'weApp.runtime.hostingDashboard.balanceAmount' }],
        },
      }),
    ]),
    ...balanceReading(
      'hostingDashboard',
      hint({ $: "'Balance: ' + weApp.runtime.hostingDashboard.balance" }),
      hint('The wallet has no balance yet, so there is nothing to send.'),
    ),
    // The shortcut fills the whole balance only in the ledger's unit: another unit's balance is
    // shown (in `balance`) but is not the amount — an amount typed by hand is always the ledger's.
    when(
      'weApp.runtime.hostingDashboard.balance && !weApp.runtime.hostingDashboard.balanceAmount',
      hint({
        $: '`The wallet balance is in ${weApp.runtime.hostingDashboard.balanceUnit}, so Send now cannot fill it — type the amount to send yourself.`',
      }),
    ),
    when(
      'weApp.runtime.hostingDashboard.balanceAmount && !(weApp.runtime.hostingDashboard.balanceAmount > 0)',
      hint('The wallet balance is zero — nothing to send.'),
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
    when('weApp.runtime.hostingPayout.readError', {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        hint({
          $: "'The node could not be re-read: ' + weApp.runtime.hostingPayout.readError + ' Shown values are the last answers it gave.'",
        }),
      ],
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
            localField('New payout address (your Unyt wallet address)', 'hostPayoutNewAddress', 'uhCAk…'),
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
          $: "'Every day at ' + (weApp.runtime.hostingPayout.timesLocal ? weApp.runtime.hostingPayout.timesLocal : '—') + ' (your time). Keeps ' + weApp.runtime.hostingPayout.keepBalance + ' on the node, skips a payout smaller than ' + weApp.runtime.hostingPayout.minAmount + (weApp.runtime.hostingPayout.maxAmount ? ', and waits for you above ' + weApp.runtime.hostingPayout.maxAmount : '') + '.'",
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
                  // The values the editor opened with: "was the field edited" is measured against
                  // them, since the stored ones may themselves move while the editor sits.
                  { $setLocal: 'hostPayoutTimesOpen', value: pv('timesLocal') },
                  { $setLocal: 'hostPayoutKeep', value: pv('keepBalance') },
                  { $setLocal: 'hostPayoutMin', value: pv('minAmount') },
                  { $setLocal: 'hostPayoutMax', value: pv('maxAmount') },
                  { $setLocal: 'hostPayoutKeepOpen', value: pv('keepBalance') },
                  { $setLocal: 'hostPayoutMinOpen', value: pv('minAmount') },
                  { $setLocal: 'hostPayoutMaxOpen', value: pv('maxAmount') },
                  // The config read the editor is built on, so a save can be refused once the
                  // node's settings moved under it.
                  { $setLocal: 'hostPayoutRev', value: pv('revision') },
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
            localField('Always keep on the node', 'hostPayoutKeep'),
            localField('Smallest payout (skip if less is left to send)', 'hostPayoutMin'),
            localField('Largest payout (wait for me above this)', 'hostPayoutMax'),
            row([
              payoutButton(
                'Save schedule',
                'hostingPayoutSetSchedule',
                [
                  {
                    $: 'local.hostPayoutTimes == local.hostPayoutTimesOpen ? null : local.hostPayoutTimes',
                  },
                  { $: 'local.hostPayoutKeep == local.hostPayoutKeepOpen ? null : local.hostPayoutKeep' },
                  { $: 'local.hostPayoutMin == local.hostPayoutMinOpen ? null : local.hostPayoutMin' },
                  { $: 'local.hostPayoutMax == local.hostPayoutMaxOpen ? null : local.hostPayoutMax' },
                  { $: 'local.hostPayoutRev' },
                ],
                {
                  variant: 'solid',
                  onClick: {
                    $invoke: 'weApp.runtime.hostingPayoutSetSchedule',
                    args: [
                      // The stored values are rewritten only from an edited field (null keeps them):
                      // edited means changed since the editor opened, not since the node last read,
                      // so a value another admin moved in between is not overwritten by an untouched one.
                      // The last arg is the config the editor opened on — the save is refused when
                      // the node's settings have moved since.
                      {
                        $: 'local.hostPayoutTimes == local.hostPayoutTimesOpen ? null : local.hostPayoutTimes',
                      },
                      { $: 'local.hostPayoutKeep == local.hostPayoutKeepOpen ? null : local.hostPayoutKeep' },
                      { $: 'local.hostPayoutMin == local.hostPayoutMinOpen ? null : local.hostPayoutMin' },
                      { $: 'local.hostPayoutMax == local.hostPayoutMaxOpen ? null : local.hostPayoutMax' },
                      { $: 'local.hostPayoutRev' },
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
    // config read could otherwise approve a payout under settings the node no longer holds. It is
    // also held to the settings it was opened on: the address or the kept amount changing —
    // a fresh read included — closes it, and it has to be opened again for what is now shown.
    when(
      'weApp.runtime.hostingPayout.address',
      stack([
        when(
          '!local.hostPayNowConfirm || weApp.runtime.hostingPayout.revision != local.hostPayNowRev',
          row([
            {
              type: 'we-button',
              props: {
                variant: 'soft',
                size: 'sm',
                disabled: {
                  $: 'weApp.runtime.hostingPayout.busy || !weApp.runtime.hostingPayout.configFresh',
                },
                onClick: [
                  // The confirmation is bound to the config read it opened on — any settings
                  // change since, a fresh read included, closes it for what is now shown.
                  { $setLocal: 'hostPayNowRev', value: pv('revision') },
                  { $setLocal: 'hostPayNowConfirm', value: true },
                ],
              },
              children: ['Pay out now'],
            },
          ]),
        ),
        when(
          '!weApp.runtime.hostingPayout.configFresh && !weApp.runtime.hostingPayout.readError',
          hint('Reading the node’s current payout settings — the payout can be confirmed once they arrive.'),
        ),
        when('local.hostPayNowConfirm && weApp.runtime.hostingPayout.revision == local.hostPayNowRev', {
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
    walletSection,
    sendSection,
  ],
  '500',
);

/** The header: says this is a host. The way out is the rail's Stop hosting (`hostRailFooter`). */
const header: SchemaNode = {
  type: 'Row',
  props: { gap: 'peers', ay: 'center', width: '100%', pb: '400', borderBottom: '1px solid border' },
  children: [
    { type: 'we-icon', props: { name: 'hard-drives', size: '700' } },
    stack(
      [
        { type: 'we-text', props: { variant: 'heading-sm', tag: 'h1' }, children: ['Host mode'] },
        hint('This computer hosts other people. Your own spaces come back when you stop hosting.'),
      ],
      '100',
    ),
  ],
};

/** Stop hosting, asked first: the page the rail's Stop hosting opens. Cancel goes back to the dashboard. */
const stopPage: SchemaNode = stack(
  [
    heading('Stop hosting', 'Turn hosting off and go back to your own spaces.'),
    hostingActionStatus,
    {
      type: 'we-alert',
      props: { tone: 'warning' },
      children: [
        stack([
          { type: 'we-text', props: { fontWeight: 'semibold' }, children: ['Stop hosting on this computer?'] },
          hint(
            'Hosted people can no longer use it. Their accounts and your wallet stay, and you can turn hosting on again in Settings → Hosting.',
          ),
          row([
            button('Stop hosting', 'hostingSetEnabled', [false], { variant: 'solid' }),
            {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: go('/') },
              children: ['Cancel'],
            },
          ]),
        ]),
      ],
    },
  ],
  '400',
);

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
    hostPayoutKeepOpen: { type: 'string' as const, initial: '' },
    hostPayoutMinOpen: { type: 'string' as const, initial: '' },
    hostPayoutMaxOpen: { type: 'string' as const, initial: '' },
    hostPayNowConfirm: { type: 'boolean' as const, initial: false },
    hostPayNowRev: { type: 'number' as const, initial: 0 },
    hostPayoutRev: { type: 'number' as const, initial: 0 },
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
    { path: '/stop', ...page([stopPage]) },
    { path: '*', ...page([dashboardPage]) },
  ],
  children: [
    {
      type: 'Column',
      props: {
        px: 'item',
        py: 'surface',
        gap: 'region',
        maxWidth: '1120px',
        width: '100%',
        smUpProps: { px: 'gutter', py: '700' },
      },
      children: [
        header,
        { type: 'Column', props: { gap: '600', width: '100%', minWidth: '0' }, children: [{ type: '$routes' }] },
      ],
    },
  ],
};
