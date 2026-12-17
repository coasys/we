import type { ExpressionToken, SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

import { COLLAPSED } from './lockup.ts';

/**
 * The Coasys app before a session: the same cartridge, with no backend connected yet.
 *
 * Drawn by the base host (`BaseApp`) against `baseStore` alone, on every platform Coasys runs on —
 * the desktop, the phone, a browser — so there is one way in and no separate identity app anywhere.
 * What it asks, in the order `weApp.start.stage` gives:
 *
 * - **starting / failed** — the desktop's own backend coming up, and why it did not, with "Try
 *   again". It used to be an error box and a quit.
 * - **first-run** — this device speaks for nobody yet: "Create new identity", "Link to another device",
 *   "Restore with recovery phrase", and, on a computer, "Skip for now" (a phone has no skip: it cannot sign in to a host without an identity): a phone makes an
 *   identity and keeps its master key, links to one, or restores one from the 12 words. A browser makes
 *   and restores nothing: those doors are drawn closed and say to make the identity in the Coasys app on a
 *   phone or computer, and its one open door, "Link this browser", opens the link page; "Skip for now"
 *   keeps the email sign-in for a browser that is not linked. A door a host
 *   cannot open is drawn closed with its reason. Every door opens the host's own identity window — the
 *   only place the 12 words are ever shown or typed. A desktop whose account is not made yet, or is
 *   locked, draws "Create account" or "Sign in" in place of the three doors.
 * - **connect** — where this device gets its session: this computer, the servers added on it (listed,
 *   but not wired on the desktop yet: choosing one says so, coasys/we#428), the hosts a phone's key
 *   signs in to (added in Settings > Devices; with none, "Add a host" opens it), or the browser's connect screen. Coasys cloud and the hosting index have a place
 *   of their own, labelled as coming, with nothing listed until they exist.
 * - **offline** — the place chosen could not be reached, with "Try again" and the way back to the
 *   choice.
 *
 * Devices and Security open over any of these, read-only: changes to them are made in Settings once
 * a session runs, where the master key is asked for.
 */

const MARK = '28px';

/** Words a screen draws: written out, or read from the store. */
type Words = string | ExpressionToken;

/** The mark and name, where the rail draws them once a session runs. */
const header: SchemaNode = {
  type: 'Row',
  props: { width: '100%', ay: 'center', ax: 'space-between', gap: '300', minHeight: COLLAPSED },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: '300', pl: `calc((${COLLAPSED} - ${MARK}) / 2)` },
      children: [
        {
          type: 'we-image',
          props: { src: { $: 'weApp.start.brand.mark' }, alt: '', width: MARK, height: MARK, flexShrink: 0 },
        },
        {
          type: 'we-text',
          props: { variant: 'body', fontWeight: 'semibold', letterSpacing: 'tight' },
          children: [{ $: 'weApp.start.brand.name' }],
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: '200', pr: '400' },
      children: [
        // Settings, where this device keeps the hosts the person adds (the phone).
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.start.canAddHosts' },
            then: {
              type: 'we-button',
              props: { variant: 'ghost', size: 'sm', onClick: { $invoke: 'weApp.start.openPage', args: ['settings'] } },
              children: [{ type: 'we-icon', props: { name: 'gear', slot: 'start' } }, 'Settings'],
            },
          },
        },
        // The identity's pages, once there is an identity to show. Where Settings is offered (the
        // phone) they are in it: three buttons do not fit a phone's header beside the brand.
        {
          type: '$if',
          props: {
            condition: { $: "!weApp.start.canAddHosts && weApp.start.identityKnown && weApp.start.did != ''" },
            then: {
              type: 'Row',
              props: { gap: '200' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    onClick: { $invoke: 'weApp.start.openPage', args: ['devices'] },
                  },
                  children: [{ type: 'we-icon', props: { name: 'devices', slot: 'start' } }, 'Devices'],
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'ghost',
                    size: 'sm',
                    onClick: { $invoke: 'weApp.start.openPage', args: ['security'] },
                  },
                  children: [{ type: 'we-icon', props: { name: 'shield-check', slot: 'start' } }, 'Security'],
                },
              ],
            },
          },
        },
      ],
    },
  ],
};

/** A whole-window screen: the header, then its content in a column of reading width. */
function screen(id: string, content: SchemaNode[]): SchemaNode {
  return {
    id,
    type: 'Column',
    props: {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100vw',
      height: '100dvh',
      bg: 'page',
      overflowY: 'auto',
      gap: '600',
      pb: '800',
    },
    children: [
      header,
      {
        type: 'Column',
        props: { width: '100%', maxWidth: '720px', mx: 'auto', px: '600', gap: '600' },
        children: content,
      },
    ],
  };
}

/** A screen of one sentence under a spinner, while something is under way. */
function waiting(id: string, words: Words): SchemaNode {
  return {
    id,
    type: 'Column',
    props: {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100vw',
      height: '100dvh',
      bg: 'page',
      ax: 'center',
      ay: 'center',
      gap: '500',
    },
    children: [
      { type: 'we-image', props: { src: { $: 'weApp.start.brand.mark' }, alt: '', width: '48px', height: '48px' } },
      { type: 'we-animated-icon', props: { name: 'spinner', size: 'lg' } },
      { type: 'we-text', props: { color: 'text-muted' }, children: [words] },
    ],
  };
}

const card = (children: SchemaNode[]): SchemaNode => ({
  type: 'Column',
  props: { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
  children,
});

/** One row of a card that does something on a press: an icon, a title, a line under it. */
function row(options: {
  icon: SchemaProp;
  title: Words;
  detail?: Words;
  onClick: SchemaProp;
  /** An expression: while it holds, the row is drawn but cannot be pressed. */
  off?: string;
  /** What stands at the end of the row in place of the caret. */
  end?: SchemaNode;
}): SchemaNode {
  const text: SchemaNode[] = [{ type: 'we-text', children: [options.title] }];
  if (options.detail) {
    text.push({ type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [options.detail] });
  }
  return {
    type: 'we-button',
    props: {
      variant: 'bare',
      width: '100%',
      disabled: { $: options.off ? `weApp.start.busy || ${options.off}` : 'weApp.start.busy' },
      onClick: options.onClick,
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
          borderBottom: '1px solid border',
          opacity: options.off ? { $: `${options.off} ? 0.55 : 1` } : 1,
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
          options.end ?? { type: 'we-icon', props: { name: 'caret-right', color: 'text-faint' } },
        ],
      },
    ],
  };
}

/**
 * A door of the first run: open, or drawn closed with the reason this device gives. `detail` is what an
 * open door says; one that reads differently on a phone (the phone takes an offer, where a computer
 * shows its code; it keeps the master key itself) says so in `{ computer, phone }`.
 */
function door(
  name: 'make' | 'link' | 'words',
  icon: string,
  title: Words,
  detail: string | { computer: string; phone: string; browser?: string },
  action: string,
): SchemaNode {
  const open =
    typeof detail === 'string'
      ? `'${detail}'`
      : `(weApp.start.hostKind == 'phone' ? '${detail.phone}' : ${
          detail.browser ? `weApp.start.hostKind == 'browser' ? '${detail.browser}' : ` : ''
        }'${detail.computer}')`;
  return row({
    icon,
    title,
    detail: { $: `weApp.start.doors.${name}.open ? ${open} : weApp.start.doors.${name}.note` },
    off: `!weApp.start.doors.${name}.open`,
    onClick: { $invoke: `weApp.start.${action}` },
  });
}

const failedAlert = (condition: string, words: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: condition },
    then: { type: 'we-alert', props: { tone: 'danger' }, children: [{ $: words }] },
  },
});

const PUBLISH_FAILED = 'Couldn’t publish your identity.';

const firstRun = screen('base__first-run', [
  {
    type: 'Column',
    props: { gap: '200', ax: 'center', textAlign: 'center' },
    children: [
      {
        type: 'we-text',
        props: { variant: 'heading-xl', tag: 'h1' },
        children: ['Set up Coasys'],
      },
      {
        type: 'we-text',
        props: { color: 'text-muted' },
        children: [
          {
            $: "weApp.start.signInFirst == 'create-account' ? 'First, create an account on this computer.' : weApp.start.signInFirst == 'sign-in' ? 'First, sign in to your account on this computer.' : weApp.start.hostKind == 'phone' ? 'No email or password needed.' : weApp.start.hostKind == 'browser' ? 'Make your identity in the Coasys app on your phone or computer, then link this browser from there.' : 'Choose how to start.'",
          },
        ],
      },
    ],
  },
  card([
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.signInFirst != ''" },
        then: row({
          icon: 'sign-in',
          title: { $: "weApp.start.signInFirst == 'create-account' ? 'Create account' : 'Sign in'" },
          onClick: { $invoke: 'weApp.start.signIn' },
        }),
        else: {
          type: 'Column',
          children: [
            door(
              'make',
              'sparkle',
              'Create new identity',
              { computer: 'Your master key stays on this computer.', phone: 'Your master key stays on this phone.' },
              'makeIdentity',
            ),
            door(
              'link',
              'qr-code',
              { $: "weApp.start.hostKind == 'browser' ? 'Link this browser' : 'Link to another device'" },
              {
                computer: 'Show a code to scan on a device that has your master key.',
                phone: 'Enter the code from a computer that has your master key.',
                browser: 'Paste the link from the Coasys app on your phone or computer.',
              },
              'linkIdentity',
            ),
            door('words', 'key', 'Restore with recovery phrase', 'Enter your 12 words.', 'useWords'),
          ],
        },
      },
    },
    // Only where there are no hosts to add: a phone with no identity cannot sign in to any host, so
    // it has no way to start without one.
    {
      type: '$if',
      props: {
        condition: { $: '!weApp.start.canAddHosts' },
        then: row({
          icon: 'arrow-right',
          title: 'Skip for now',
          detail: {
            $: "weApp.start.hostKind == 'browser' ? 'Sign in with an email and password instead.' : 'Set up your identity later in Settings.'",
          },
          onClick: { $invoke: 'weApp.start.startNow' },
        }),
      },
    },
  ]),
  // A step that made the identity and could not publish it did change something: the master key
  // is kept here. Said whenever it is so, after the step and after a relaunch alike.
  {
    type: '$if',
    props: {
      condition: { $: "weApp.start.unpublished != ''" },
      then: {
        type: 'we-alert',
        props: { tone: 'warning' },
        children: [
          {
            $: `weApp.start.signInFirst != '' ? '${PUBLISH_FAILED} It is kept on this computer.' : '${PUBLISH_FAILED} To publish it, choose Create new identity: it publishes the same identity, with the same recovery phrase.'`,
          },
        ],
      },
    },
  },
  // Nothing tells the base that a failed step changed nothing (with the executor down, custody
  // cannot say it kept the key either), so it says only that the step did not finish.
  failedAlert(
    "weApp.start.lastOutcome == 'failed' && weApp.start.unpublished == ''",
    "weApp.start.error != '' ? weApp.start.error : 'Something went wrong. Try again.'",
  ),
  failedAlert(
    "weApp.start.lastOutcome == 'failed' && weApp.start.unpublished != '' && weApp.start.error != ''",
    'weApp.start.error',
  ),
  failedAlert("weApp.start.lastOutcome != 'failed' && weApp.start.error != ''", 'weApp.start.error'),
]);

/** One row of the connection choice's lists: `items` is the store member that holds them. */
function placeRows(items: string): SchemaNode {
  return {
    type: '$each',
    props: { items: { $: items }, as: 'place' },
    children: [
      row({
        icon: { $: 'place.icon' },
        title: { $: 'place.label' },
        detail: { $: 'place.detail' },
        onClick: { $invoke: 'weApp.start.choose', args: [{ $: 'place.id' }] },
        end: {
          type: '$if',
          props: {
            condition: { $: 'place.chosen' },
            then: { type: 'we-tag', props: { tone: 'neutral' }, children: ['Last used'] },
            else: { type: 'we-icon', props: { name: 'caret-right', color: 'text-faint' } },
          },
        },
      }),
    ],
  };
}

const groupTitle = (words: string): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'heading-md', tag: 'h2' },
  children: [words],
});

const whileHostBusy = 'weApp.start.byAddressBusy';

/**
 * The connection choice, in the order a person looks for a place: this computer, the hosts used
 * before, a host by its address, then the hosting index's list.
 */
const connectionGroups: SchemaNode[] = [
  {
    id: 'base__this-computer',
    type: '$if',
    props: {
      condition: { $: 'weApp.start.thisComputer.length > 0' },
      then: {
        type: 'Column',
        props: { gap: '200' },
        children: [groupTitle('This computer'), card([placeRows('weApp.start.thisComputer')])],
      },
    },
  },
  {
    id: 'base__my-hosts',
    type: '$if',
    props: {
      condition: { $: 'weApp.start.myHosts.length > 0' },
      then: {
        type: 'Column',
        props: { gap: '200' },
        children: [groupTitle('My hosts'), card([placeRows('weApp.start.myHosts')])],
      },
    },
  },
  {
    id: 'base__by-address',
    type: '$if',
    props: {
      condition: { $: 'weApp.start.canAddByAddress' },
      then: {
        type: 'Column',
        props: { gap: '200' },
        children: [
          groupTitle('Add a host by address'),
          {
            type: 'Row',
            props: { gap: '200', ay: 'end' },
            children: [
              {
                type: 'we-input',
                props: {
                  flex: '1',
                  minWidth: '0',
                  label: 'Host address',
                  placeholder: 'host.example',
                  value: { $: 'weApp.start.byAddress' },
                  onInput: { $invoke: 'weApp.start.setByAddress', args: [{ $: 'event.detail' }] },
                  onKeyDown: {
                    $if: {
                      condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing" },
                      then: [{ $invoke: 'weApp.start.useAddress' }],
                    },
                  },
                },
              },
              {
                type: 'we-button',
                props: {
                  variant: 'solid',
                  loading: { $: whileHostBusy },
                  disabled: { $: `${whileHostBusy} || weApp.start.byAddress == ''` },
                  onClick: { $invoke: 'weApp.start.useAddress' },
                },
                children: ['Add host'],
              },
            ],
          },
          failedAlert("weApp.start.byAddressError != ''", 'weApp.start.byAddressError'),
        ],
      },
    },
  },
  {
    id: 'base__find-a-host',
    type: '$if',
    props: {
      condition: { $: 'weApp.start.canAddByAddress' },
      then: {
        type: 'Column',
        props: { gap: '200' },
        children: [
          groupTitle('Find a host'),
          {
            type: '$if',
            props: {
              condition: { $: "weApp.start.directory.state == 'loading' || weApp.start.directory.state == 'idle'" },
              then: {
                type: 'Row',
                props: { gap: '200', ay: 'center' },
                children: [
                  { type: 'we-animated-icon', props: { name: 'spinner', size: 'sm' } },
                  { type: 'we-text', props: { color: 'text-muted' }, children: ['Looking for hosts…'] },
                ],
              },
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: "weApp.start.directory.state == 'offline'" },
              then: {
                type: 'Column',
                props: { gap: '200', p: '400', r: 'surface', border: '1px dashed border', ax: 'start' },
                children: [
                  { type: 'we-text', children: ["Can't reach the host list."] },
                  {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-muted' },
                    children: ['You can still add a host by its address.'],
                  },
                  {
                    type: 'we-button',
                    props: { variant: 'secondary', onClick: { $invoke: 'weApp.start.findHosts' } },
                    children: ['Try again'],
                  },
                ],
              },
            },
          },
          {
            type: '$if',
            props: {
              condition: { $: "weApp.start.directory.state == 'listed'" },
              then: {
                type: '$if',
                props: {
                  condition: { $: 'weApp.start.directory.hosts.length > 0' },
                  then: card([
                    {
                      type: '$each',
                      props: { items: { $: 'weApp.start.directory.hosts' }, as: 'listed' },
                      children: [
                        row({
                          icon: 'globe',
                          title: { $: 'listed.label' },
                          detail: { $: "listed.detail != '' ? listed.detail : listed.address" },
                          off: whileHostBusy,
                          onClick: { $invoke: 'weApp.start.pickListed', args: [{ $: 'listed.address' }] },
                        }),
                      ],
                    },
                  ]),
                  else: { type: 'we-text', props: { color: 'text-muted' }, children: ['No hosts are listed yet.'] },
                },
              },
            },
          },
        ],
      },
    },
  },
];

const connect = screen('base__connect', [
  {
    type: 'Column',
    props: { gap: '200' },
    children: [
      // Read as the list grows: today this computer, later a server of your own or a host you trust.
      // No "you can change this later": a place once chosen is taken again at each start, and only an
      // unreachable one brings this choice back. A phone keeps no spaces itself, so it says what it
      // needs: a host, added or chosen.
      {
        id: 'base__connect-title',
        type: '$if',
        props: {
          condition: { $: 'weApp.start.canAddHosts' },
          then: {
            type: 'Column',
            props: { gap: '200' },
            children: [
              {
                type: '$if',
                props: {
                  condition: { $: 'weApp.start.connections.length == 0' },
                  then: {
                    type: 'we-text',
                    props: { variant: 'heading-xl', tag: 'h1' },
                    children: ['Connect to a host'],
                  },
                  else: { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Choose a host'] },
                },
              },
              {
                type: 'we-text',
                props: { color: 'text-muted' },
                children: ['This phone opens your spaces from a host, a computer that stays online.'],
              },
            ],
          },
          else: {
            type: 'we-text',
            props: { variant: 'heading-xl', tag: 'h1' },
            children: ['Where to keep your spaces'],
          },
        },
      },
    ],
  },
  ...connectionGroups,
  failedAlert("weApp.start.error != ''", 'weApp.start.error'),
  // A reason here is one a second try may clear: an identity that could not be read, a place that
  // refused. "Try again" reads the identity and the places again, as a relaunch would.
  {
    type: '$if',
    props: {
      condition: { $: "weApp.start.error != ''" },
      then: {
        type: 'Row',
        children: [
          {
            type: 'we-button',
            props: {
              variant: 'secondary',
              loading: { $: 'weApp.start.busy' },
              onClick: { $invoke: 'weApp.start.retry' },
            },
            children: ['Try again'],
          },
        ],
      },
    },
  },
]);

const offline = screen('chrome__offline', [
  {
    type: 'Column',
    props: { gap: '200' },
    children: [
      { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Can’t connect'] },
      { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: 'weApp.start.offlineReason' }] },
    ],
  },
  {
    type: 'Row',
    props: { gap: '300' },
    children: [
      {
        type: 'we-button',
        props: { variant: 'solid', loading: { $: 'weApp.start.busy' }, onClick: { $invoke: 'weApp.start.retry' } },
        children: ['Try again'],
      },
      {
        type: 'we-button',
        props: {
          variant: 'secondary',
          disabled: { $: 'weApp.start.busy' },
          onClick: { $invoke: 'weApp.start.showConnections' },
        },
        children: ['Choose another'],
      },
    ],
  },
]);

const failed = screen('chrome__executor-failed', [
  {
    type: 'Column',
    props: { gap: '200' },
    children: [
      // Stopped after it ran (outside the app, from the tray) or failed to start: the same screen, in
      // the words for each.
      {
        type: 'we-text',
        props: { variant: 'heading-xl', tag: 'h1' },
        children: [{ $: "weApp.start.executorStopped ? 'Coasys stopped' : 'Coasys couldn’t start'" }],
      },
      {
        type: '$if',
        props: {
          condition: { $: 'weApp.start.executorStopped' },
          then: { type: 'we-text', props: { color: 'text-muted' }, children: ['Start it to open your spaces.'] },
        },
      },
    ],
  },
  {
    type: 'we-alert',
    props: { tone: 'danger' },
    children: [{ $: "weApp.start.executorReason != '' ? weApp.start.executorReason : 'Something went wrong.'" }],
  },
  {
    type: 'Row',
    children: [
      {
        type: 'we-button',
        props: { variant: 'solid', loading: { $: 'weApp.start.busy' }, onClick: { $invoke: 'weApp.start.retry' } },
        children: [{ $: "weApp.start.executorStopped ? 'Start Coasys' : 'Try again'" }],
      },
    ],
  },
]);

/** A line of a read-only page: a label, and what it says. */
const fact = (label: string, value: Words): SchemaNode => ({
  type: 'Row',
  props: { gap: '400', px: '400', py: '300', borderBottom: '1px solid border', ay: 'center' },
  children: [
    { type: 'we-text', props: { color: 'text-muted', width: '160px', flexShrink: '0' }, children: [label] },
    { type: 'we-text', props: { flex: '1', minWidth: '0' }, children: [value] },
  ],
});

/** A page over the stage, with its way back. */
function page(
  name: 'settings' | 'devices' | 'security',
  title: string,
  content: SchemaNode[],
  /** Says that changes are made in Settings once connected: for the read-only pages. */
  readOnly = true,
): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `weApp.start.page == '${name}'` },
      then: {
        id: `base__${name}`,
        type: 'Column',
        props: {
          position: 'fixed',
          top: '0',
          left: '0',
          width: '100vw',
          height: '100dvh',
          bg: 'page',
          overflowY: 'auto',
          zIndex: 'modal',
          gap: '600',
          pb: '800',
        },
        children: [
          {
            type: 'Row',
            props: { minHeight: COLLAPSED, ay: 'center', px: '400' },
            children: [
              {
                type: 'we-button',
                props: { variant: 'ghost', onClick: { $invoke: 'weApp.start.closePage' } },
                children: [{ type: 'we-icon', props: { name: 'arrow-left', slot: 'start' } }, 'Back'],
              },
            ],
          },
          {
            type: 'Column',
            props: { width: '100%', maxWidth: '720px', mx: 'auto', px: '600', gap: '500' },
            children: [
              { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: [title] },
              ...content,
              ...(readOnly
                ? [
                    {
                      type: 'we-text',
                      props: { variant: 'footnote', color: 'text-muted' },
                      children: ['To make changes, open Settings after you connect.'],
                    } satisfies SchemaNode,
                  ]
                : []),
            ],
          },
        ],
      },
    },
  };
}

/** The Settings that need a host stay in the list, drawn but not pressable, with the reason. */
const NEEDS_HOST = 'Connect to a host first.';

const settingsPage = page(
  'settings',
  'Settings',
  [
    card([
      row({
        icon: 'devices',
        title: 'Devices',
        detail: 'Your hosts and linked devices.',
        onClick: { $invoke: 'weApp.start.openPage', args: ['devices'] },
      }),
      row({
        icon: 'shield-check',
        title: 'Security',
        detail: { $: "weApp.start.did != '' ? 'Where your master key is kept.' : 'Set up your identity first.'" },
        off: "weApp.start.did == ''",
        onClick: { $invoke: 'weApp.start.openPage', args: ['security'] },
      }),
      // These live in a session: the person's profile and spaces, and how the app looks, are read from
      // the host they connect to.
      row({
        icon: 'user',
        title: 'Profile',
        detail: NEEDS_HOST,
        off: 'true',
        onClick: { $invoke: 'weApp.start.closePage' },
      }),
      row({
        icon: 'planet',
        title: 'Spaces',
        detail: NEEDS_HOST,
        off: 'true',
        onClick: { $invoke: 'weApp.start.closePage' },
      }),
      row({
        icon: 'palette',
        title: 'Appearance',
        detail: NEEDS_HOST,
        off: 'true',
        onClick: { $invoke: 'weApp.start.closePage' },
      }),
      row({
        icon: 'squares-four',
        title: 'Apps and templates',
        detail: NEEDS_HOST,
        off: 'true',
        onClick: { $invoke: 'weApp.start.closePage' },
      }),
    ]),
  ],
  false,
);

/** The hosts this device signs in to, with a way to add and remove them: on Devices, where hosts can be added (the phone). */
const hostsSection: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.start.canAddHosts' },
    then: {
      type: 'Column',
      props: { gap: '400' },
      children: [
        { type: 'we-text', props: { variant: 'heading-md', tag: 'h2' }, children: ['Hosts'] },
        {
          type: 'we-text',
          props: { color: 'text-muted' },
          children: ['A host keeps your spaces and is always available. Add your own, or one you trust.'],
        },
        card([
          {
            type: '$each',
            props: { items: { $: 'weApp.start.hosts' }, as: 'entry' },
            children: [
              {
                type: 'Row',
                props: { gap: '400', px: '400', py: '300', ay: 'center', borderBottom: '1px solid border' },
                children: [
                  { type: 'we-icon', props: { name: 'hard-drives', color: 'accent-text' } },
                  {
                    type: 'Column',
                    props: { gap: '100', flex: '1', minWidth: '0' },
                    children: [
                      { type: 'we-text', children: [{ $: 'entry.name' }] },
                      {
                        type: 'we-text',
                        props: { variant: 'footnote', color: 'text-muted' },
                        children: [{ $: 'entry.address' }],
                      },
                    ],
                  },
                  {
                    type: 'we-button',
                    props: {
                      variant: 'ghost',
                      size: 'sm',
                      onClick: { $invoke: 'weApp.start.removeHost', args: [{ $: 'entry.address' }] },
                    },
                    children: ['Remove'],
                  },
                ],
              },
            ],
          },
          {
            type: '$if',
            props: {
              condition: { $: 'weApp.start.hosts.length == 0' },
              then: {
                type: 'we-text',
                props: { color: 'text-muted', px: '400', py: '400' },
                children: ['No hosts yet.'],
              },
            },
          },
        ]),
        {
          type: 'Column',
          props: { gap: '200' },
          children: [
            {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                {
                  type: 'we-input',
                  props: {
                    flex: '1',
                    minWidth: '0',
                    label: 'Host address',
                    placeholder: 'https://host.example:12000',
                    value: { $: 'weApp.start.hostAddress' },
                    onInput: { $invoke: 'weApp.start.setHostAddress', args: [{ $: 'event.detail' }] },
                  },
                },
                {
                  type: 'we-button',
                  props: {
                    variant: 'solid',
                    loading: { $: 'weApp.start.hostBusy' },
                    disabled: { $: "weApp.start.hostBusy || weApp.start.hostAddress == ''" },
                    onClick: { $invoke: 'weApp.start.addHost' },
                  },
                  children: ['Add host'],
                },
              ],
            },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted' },
              children: ['Use an https:// address.'],
            },
            failedAlert("weApp.start.hostError != ''", 'weApp.start.hostError'),
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.start.hosts.length > 0' },
            then: {
              type: 'Row',
              children: [
                {
                  type: 'we-button',
                  props: { variant: 'solid', onClick: { $invoke: 'weApp.start.showConnections' } },
                  children: ['Choose a host to connect to'],
                },
              ],
            },
          },
        },
      ],
    },
  },
};

const devicesPage = page(
  'devices',
  'Devices',
  [
    hostsSection,
    { type: 'we-text', props: { variant: 'heading-md', tag: 'h2' }, children: ['Linked devices'] },
    card([
      {
        type: '$each',
        props: { items: { $: 'weApp.start.devices' }, as: 'device' },
        children: [
          {
            type: 'Row',
            props: { gap: '400', px: '400', py: '400', ay: 'center', borderBottom: '1px solid border' },
            children: [
              { type: 'we-icon', props: { name: { $: 'device.icon' }, color: 'accent-text' } },
              {
                type: 'Column',
                props: { gap: '100', flex: '1', minWidth: '0' },
                children: [
                  { type: 'we-text', children: [{ $: 'device.label' }] },
                  {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-muted' },
                    children: [{ $: 'device.subtitle' }],
                  },
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: "device.master != ''" },
                  then: { type: 'we-tag', props: { tone: 'accent' }, children: [{ $: 'device.master' }] },
                },
              },
            ],
          },
        ],
      },
      {
        type: '$if',
        props: {
          condition: { $: 'weApp.start.devices.length == 0' },
          then: {
            type: 'we-text',
            props: { color: 'text-muted', px: '400', py: '400' },
            children: ['No devices yet.'],
          },
        },
      },
    ]),
    {
      type: 'we-text',
      props: { variant: 'footnote', color: 'text-muted' },
      children: ['To change linked devices, open Settings after you connect.'],
    },
  ],
  false,
);

const securityPage = page('security', 'Security', [
  card([
    // Whether there is one, never its identifier: that is for Settings' advanced places.
    fact('Identity', { $: "weApp.start.did != '' ? 'Set up' : 'Not set up'" }),
    fact('Master key', { $: 'weApp.start.keepsLine' }),
    {
      type: '$if',
      props: {
        condition: { $: "weApp.start.blocked != ''" },
        then: fact('Changes', { $: 'weApp.start.blocked' }),
      },
    },
  ]),
]);

/** Signing in to a host by its address: the address checked, the email, then the password. */
const signInStep = (condition: string, children: SchemaNode[]): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: condition },
    then: { type: 'Column', props: { gap: '400' }, children },
  },
});

const signInHost: SchemaNode = {
  type: 'we-text',
  props: { color: 'text-muted' },
  children: [{ $: 'weApp.start.hostedSignIn.host' }],
};

const signInBack: SchemaNode = {
  type: 'we-button',
  props: { variant: 'ghost', onClick: { $invoke: 'weApp.start.signInBack' } },
  children: ['Back'],
};

const signInProblem = failedAlert("weApp.start.hostedSignIn.problem != ''", 'weApp.start.hostedSignIn.problem');

const passwordStep = (create: boolean): SchemaNode =>
  signInStep(`weApp.start.hostedSignIn.step == '${create ? 'create' : 'password'}'`, [
    {
      type: 'we-text',
      props: { variant: 'heading-xl', tag: 'h1' },
      children: [create ? 'Create an account' : 'Sign in'],
    },
    signInHost,
    { type: 'we-text', props: { color: 'text-muted' }, children: [{ $: 'weApp.start.hostedSignIn.email' }] },
    // The host's field: what is typed here is never template state (`CredentialField`).
    {
      type: 'CredentialField',
      props: create
        ? { purpose: 'new', label: 'Password', confirmLabel: 'Confirm password' }
        : {
            purpose: 'unlock',
            placeholder: 'Password',
            onSubmit: { $invoke: 'weApp.start.submitPassword' },
          },
    },
    signInProblem,
    {
      type: 'Row',
      props: { gap: '200' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            disabled: { $: '!weApp.start.passwordReady' },
            onClick: { $invoke: 'weApp.start.submitPassword' },
          },
          children: [create ? 'Create account' : 'Sign in'],
        },
        signInBack,
      ],
    },
  ]);

const signIn = screen('base__sign-in', [
  signInStep("weApp.start.hostedSignIn.step == 'checking'", [
    { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Reaching the host…'] },
    signInHost,
    { type: 'we-animated-icon', props: { name: 'spinner', size: 'md' } },
  ]),
  signInStep("weApp.start.hostedSignIn.step == 'working'", [
    { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Signing in…'] },
    signInHost,
    { type: 'we-animated-icon', props: { name: 'spinner', size: 'md' } },
  ]),
  signInStep("weApp.start.hostedSignIn.step == 'address' || weApp.start.hostedSignIn.step == 'signed-in'", [
    { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Sign in'] },
    signInHost,
    signInProblem,
    { type: 'Row', children: [signInBack] },
  ]),
  signInStep("weApp.start.hostedSignIn.step == 'email'", [
    { type: 'we-text', props: { variant: 'heading-xl', tag: 'h1' }, children: ['Sign in'] },
    signInHost,
    {
      type: 'we-input',
      props: {
        label: 'Email',
        type: 'email',
        autocomplete: 'email',
        placeholder: 'you@example.com',
        value: { $: 'weApp.start.signInEmail' },
        onInput: { $invoke: 'weApp.start.setSignInEmail', args: [{ $: 'event.detail' }] },
        onKeyDown: {
          $if: {
            condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing" },
            then: [{ $invoke: 'weApp.start.submitEmail' }],
          },
        },
      },
    },
    signInProblem,
    {
      type: 'Row',
      props: { gap: '200' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            disabled: { $: "weApp.start.signInEmail == ''" },
            onClick: { $invoke: 'weApp.start.submitEmail' },
          },
          children: ['Sign in'],
        },
        {
          type: 'we-button',
          props: {
            variant: 'secondary',
            disabled: { $: "weApp.start.signInEmail == ''" },
            onClick: { $invoke: 'weApp.start.submitEmail', args: [true] },
          },
          children: ['Create account'],
        },
        signInBack,
      ],
    },
  ]),
  passwordStep(false),
  passwordStep(true),
]);

/** Each stage's screen, drawn while it is the one due. */
const stage = (condition: string, then: SchemaNode): SchemaNode => ({
  type: '$if',
  props: { condition: { $: condition }, then },
});

export const coasysBase: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-base',
  type: 'Column',
  meta: {
    name: 'Before sign-in',
    description: 'Setup, sign-in and connection screens.',
    icon: 'hexagon',
    role: 'base',
  },
  props: { display: 'contents' },
  children: [
    stage("weApp.start.stage == 'starting'", waiting('base__starting', 'Starting Coasys…')),
    stage("weApp.start.stage == 'failed'", failed),
    stage(
      "weApp.start.stage == 'loading' || weApp.start.stage == 'handing-off'",
      waiting('base__connecting', {
        $: "weApp.start.stage == 'loading' ? 'Loading…' : 'Opening your spaces…'",
      }),
    ),
    stage("weApp.start.stage == 'first-run'", firstRun),
    stage("weApp.start.stage == 'connect'", connect),
    stage("weApp.start.stage == 'sign-in' && weApp.start.hostedSignIn != null", signIn),
    stage("weApp.start.stage == 'offline'", offline),
    settingsPage,
    devicesPage,
    securityPage,
  ],
};
