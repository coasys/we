import type { SchemaNode, TemplatePanel, TemplateSchema } from '@we/schema-shared';
import {
  closeWhenCompact,
  GUEST_LOGOUT_FLAG,
  hostRailFooter,
  hostRailPages,
  railAccount,
  railAddSpace,
  railGroup,
  railItem,
  railShell,
  unlessHosting,
} from '@we/template-kit';

import { coasysFirstRun } from './firstRun.ts';
import { COLLAPSED, lockup } from './lockup.ts';

/**
 * The Coasys app: the chrome around every space.
 *
 * One rail down the left, as Josh's design draws it: the Coasys mark, the spaces this device holds
 * with a row beneath them to create or join one, Settings, and at its foot the person — a menu for their profile,
 * About Coasys and logging out. Settings is on the rail rather than in the menu, being one click
 * either way and always in sight there. Collapsed it is icons only at 72px, and it opens over the
 * page while the pointer is on it, so nothing beside it reflows.
 *
 * No module rail on the right. What WE puts there — the call, the transcript, the feed — a Coasys
 * space draws in its own tree and views, so a second way to reach them would be two ways to the same
 * place. The frame says so, which is what moves docked panels over.
 */

/** Lit while one of the host's own pages is open. */
const viewing = (view: string) => ({ $: `shell.activeView == '${view}'` });

/*
  A phone's window: the rail and the page take turns. Shut, the rail is a bar across the top holding
  the mark, which opens it over the whole window; every row that goes somewhere shuts it again, so
  what was chosen is what shows. See `railShell`'s `compact`.
*/
const narrow = { $: 'weApp.layout.narrowWindow' };
const shutOnPhone = closeWhenCompact(narrow);
/** The bar's height, and so the band the app's narrow frame declares. */
const BAR = 56;

/**
 * The mark as the switch between the rail and the page, with the app's name beside it.
 *
 * The button is the mark and a menu glyph, and is called "Menu": the name beside it is not part of
 * it, so what a screen reader announces is what the button does rather than whose it is.
 */
const menuToggle: SchemaNode = {
  type: 'Row',
  props: { height: `${BAR}px`, width: '100%', flex: '0 0 auto', ay: 'center', gap: '200', px: '300' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        label: 'Menu',
        expanded: { $: 'local.expanded' },
        gap: '200',
        px: '200',
        onClick: { $toggleLocal: 'expanded' },
      },
      children: [
        {
          type: 'we-image',
          props: { src: { $: 'appearance.brand.mark' }, alt: '', width: '28px', height: '28px', flexShrink: 0 },
        },
        { type: 'we-icon', props: { name: { $: "local.expanded ? 'x' : 'list'" } } },
      ],
    },
    {
      type: 'we-text',
      props: { variant: 'body', fontWeight: 'semibold', letterSpacing: 'tight', truncate: true },
      children: [{ $: 'appearance.brand.name' }],
    },
  ],
};

const rail: SchemaNode = railShell({
  collapsedWidth: COLLAPSED,
  expandedWidth: '256px',
  position: 'fixed',
  zIndex: 'chrome',
  bg: 'chrome',
  border: '1px solid border',
  compact: narrow,
  compactHeight: `${BAR}px`,
  /*
    Nor is the bar drawn while a page asks for the whole window — a phone's thread, marked
    `data-we-covers-window="window"`. The frame's bands go the same moment (`meta.frame` is declared
    no bands while one holds), so the thread's own bar — leading with Back — is the only bar there
    is, and its way back is what gives the window up.
  */
  barHidden: { $: 'weApp.layout.chromeCovered' },
  localState: { [GUEST_LOGOUT_FLAG]: { type: 'boolean', initial: false } },
  // The mark where the sign-in screen draws it, and the name beside it while the rail is open.
  header: {
    type: 'Column',
    props: { width: '100%' },
    children: [
      {
        type: '$if',
        props: {
          condition: narrow,
          then: menuToggle,
          else: lockup({
            alt: 'Coasys',
            name: { while: { $: 'local.expanded' } },
            props: {
              width: '100%',
              // While hosting, About does not exist — host mode replaces it with the host view —
              // so the mark is the name alone and nothing opens.
              cursor: { $: "weApp.runtime.hostMode ? 'default' : 'pointer'" },
              onClick: {
                $if: {
                  condition: { $: '!weApp.runtime.hostMode' },
                  then: [{ $invoke: 'shell.openView', args: ['about'] }],
                },
              },
            },
          }),
        },
      },
      /*
        The global chat: a sparkle at the top of the rail opens the one chat that reaches every
        space — a session with no capabilities listed, so it holds everything the app's token does.

        A `railItem` measures its `railInset` against the edge padding the rail gives its items and
        footer columns; the header is placed without it, so the row must carry the edge itself or
        its glyph sits one inset left of every row below.
      */
      // Not in a phone's bar, which holds the switch alone; there it is the first row once open.
      {
        type: '$if',
        props: {
          condition: { $: '!weApp.runtime.hostMode && (!weApp.layout.narrowWindow || local.expanded)' },
          then: {
            type: 'Column',
            props: { px: '200', width: '100%' },
            children: [
              railItem({
                icon: 'sparkle',
                label: 'AI chat',
                onClick: [shutOnPhone, { $invoke: 'shell.openChat' }],
              }),
            ],
          },
        },
      },
    ],
  },
  footer: unlessHosting(
    {
      type: 'Column',
      props: { width: '100%', gap: '200' },
      children: [
        /*
        The spec family, as a map: a page for the people working on the specs, so in the rail only
        while developer tools are on (Settings), as the shell's own developer pages are. `$if` rather
        than a hidden row, so a hidden entry is not reachable by keyboard either.
      */
        {
          type: '$if',
          props: {
            condition: { $: 'weApp.session.devTools' },
            then: railItem({
              icon: 'graph',
              label: 'Spec family',
              active: viewing('specs'),
              onClick: [
                shutOnPhone,
                { $invoke: 'weApp.apps.deactivateApp' },
                { $invoke: 'shell.openView', args: ['specs'] },
              ],
            }),
          },
        },
        railItem({
          icon: 'gear-six',
          label: 'Settings',
          active: viewing('settings'),
          onClick: [
            shutOnPhone,
            { $invoke: 'weApp.apps.deactivateApp' },
            { $invoke: 'shell.openView', args: ['settings'] },
          ],
        }),
        // The person, a menu behind their own face; and a guest's question before logging out.
        ...railAccount({
          about: 'About Coasys',
          onChoose: shutOnPhone,
          // Above the person on a phone, where the rail is the window's width and there is no right of it.
          placement: { $: "weApp.layout.narrowWindow ? 'top-start' : 'right-end'" },
        }),
      ],
    },
    hostRailFooter({ onChoose: shutOnPhone }),
  ),
  children: [
    // While this computer hosts, the rail holds the host's pages instead: see `hostRailPages`.
    unlessHosting(
      {
        type: 'Column',
        props: { styles: { display: 'contents' } },
        children: [
          railGroup({
            id: 'spaces',
            label: 'Spaces',
            // The rail's only group: folded, it would leave the rail empty. See `railGroup`'s `foldable`.
            foldable: false,
            reorderable: true,
            onReorder: { $invoke: 'shell.reorderSpaces', args: [{ $: 'arg.detail' }] },
            // The ways to a new space, under the spaces — WE's sidebar draws the same rows.
            after: railAddSpace({ onChoose: shutOnPhone }),
            children: [
              {
                type: '$each',
                props: { items: { $: 'shell.spaces' }, as: 'space' },
                children: [
                  railItem({
                    id: { $: 'space.id' },
                    avatar: { src: { $: 'space.avatar' }, name: { $: 'space.name' }, hash: { $: 'space.id' } },
                    label: { $: 'space.name' },
                    active: { $: 'space.spaceId == navigation.segments[1] && !shell.activeView' },
                    /*
                Only the navigation: it closes whatever overlay is up itself, once the space has
                switched under it. Closing it first exposed the page behind the landing overlay — the
                spaces, as cards — for as long as the switch took, which on the first space after a
                boot is long enough to see.
              */
                    onClick: [shutOnPhone, { $invoke: 'navigation.navigateToSpace', args: [{ $: 'space.spaceId' }] }],
                    // The space a call is running in, so the way back to it is on the rail.
                    live: {
                      when: {
                        $: 'modules.call.active && `neighbourhood://${space.spaceId}` == modules.call.callSpace.uri',
                      },
                      icon: 'phone-call',
                    },
                  }),
                ],
              },
            ],
          }),
        ],
      },
      hostRailPages({ onChoose: shutOnPhone }),
    ),
  ],
});

/*
  The two chats, as panels the app supplies — their content is one body (`AgentChat`), told what
  it was opened for through the instance's inputs.

  `chat-global` floats at the right; `chat-space` floats on the same edge — sharing the lane means
  they tile beside each other rather than stacking with one peeking out. Both can be moved,
  resized, docked to the right or shrunk the way every window can. Both start closed: the rail's
  sparkle opens the first, a space's "Find or ask" the second, and on a phone both arrive as the
  sheet instead (`AgentChatSheet`).
*/
const chatPanels: TemplatePanel[] = [
  {
    id: 'chat-global',
    node: { type: 'AgentChat', props: { inputs: { $: 'panel.inputs' } } },
    title: 'AI chat',
    snap: 'right',
    // A chat is tall: header, a scroll of turns and a composer. Width alone seeds a 16:9 card —
    // 248px at 440 wide — and the list between the fixed rows came out two lines high.
    box: { width: 440, height: 540 },
    min: { width: 320 },
    open: false,
  },
  {
    id: 'chat-space',
    node: { type: 'AgentChat', props: { inputs: { $: 'panel.inputs' } } },
    title: 'AI chat',
    /*
      The same edge as the global chat, not a corner of its own: floats on one edge share the
      floating lane, whose seats tile rather than stack — so a space chat opened while the global
      one is up sits beside it instead of over it, and neither peeks out from under the other.
    */
    snap: 'right',
    box: { width: 440, height: 540 },
    min: { width: 320, height: 360 },
    open: false,
  },
];

/*
  The call's floating stage, placed: it is up wherever the call's own page is not drawing the video
  (off the page, and over the call page's canvas view), so where it opens is where people are seen
  while somebody works. The module's own bid is the middle of the right edge, which on the call page
  is the Interpretation pane's controls. The bottom-left corner, small, is the foot of the space's
  sidebar: nothing there is a control a canvas or a side pane needs, and the box is the sidebar's
  width (280px less its margin) so it stays off the Transcript's composer. A suggestion: wherever it is
  dragged or docked is remembered and wins. `open: false` places it without opening it, which the
  module decides (`stageOpen`).
*/
const callPanel: TemplatePanel = {
  id: 'call',
  module: 'call',
  snap: 'bottom-left',
  box: { width: 264 },
  open: false,
};

export const coasysApp: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'coasys-app',
  type: 'Column',
  meta: {
    name: 'Coasys',
    description: 'Your spaces down the left, the space you are in beside them.',
    icon: 'hexagon',
    role: 'app',
    // On a phone the rail is the bar across the top (`menuToggle`), and the page sits below it.
    frame: { left: 72, narrow: { top: BAR } },
    panels: [...chatPanels, callPanel],
    // What the Coasys team has not taken on yet, kept as it was in whichever deployment draws this
    // app: the space's assistant, cursors that start on arrival, and the trails behind them.
    offersAssistant: false,
    settings: { live: { cursorsOnArrival: false, trails: false } },
  },
  props: { styles: { display: 'contents' } },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: "weApp.session.bootState == 'ready'" },
        then: {
          type: 'Column',
          props: { display: 'contents' },
          children: [
            // Out of the way while a panel covers the window, without forgetting what it held.
            {
              type: 'Column',
              props: { display: { $: "weApp.layout.panelMaximised ? 'none' : 'flex'" } },
              children: [rail],
            },
            // Not inside the rail's column: the first run covers the whole window, a maximised panel
            // included, so hiding the rail must not hide the question.
            coasysFirstRun,
            // The chats on a phone — draws nothing while nothing asks, or while there is room for a panel.
            { type: 'AgentChatSheet' },
          ],
        },
      },
    },
  ],
};
