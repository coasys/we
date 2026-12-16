import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  ADDRESS_FLOW,
  emptyNote,
  FLOWS_LOCALS,
  lineComposer,
  NEW_FLOW_TITLE,
  panelHeader,
  WORKFLOW,
  workflowModals,
  workflowPane,
} from '@we/template-kit';

import { viewBar } from './bar.ts';
import { canvasPane } from './canvas.ts';
import { groupRoutes } from './groups.ts';
import { exportTranscriptButton, liveDot } from './marks.ts';
import {
  CALL_CANVAS_PATH,
  callCanvasQuery,
  CHANNEL,
  CHANNEL_EXPR,
  CHAT_COVERS,
  groupPath,
  IN_ROOT_EXPR,
  ROOT_KNOWN_EXPR,
  slotTitle,
  SPACE_SUBJECT,
  viewSlot,
} from './paths.ts';
import { personRoute } from './person.ts';
import { dnaRoute } from './socialDna.ts';
import { LATEST_CALLS } from './tree.ts';

/**
 * The pages beside the tree: the Feed, the space's flows, the canvas (`canvas.ts`), and — as its
 * own page — a call. Each is what a row of the tree shows, in the main view or docked.
 */

/** The channel record, for its title. The root channel is the space's own collection: the Feed. */
const CHANNEL_TITLE = slotTitle(
  'channel',
  `(${IN_ROOT_EXPR} ? 'Feed' : (first(local.channelRecord).title ? first(local.channelRecord).title : 'Channel'))`,
);

/** Go to an address, an expression. */
export const navigateTo = (path: string): SchemaProp => ({ $invoke: 'navigation.navigate', args: [{ $: path }] });

const channelQueries = {
  channelRecord: {
    entity: 'CollectionBlock',
    where: { id: CHANNEL },
    limit: 1,
    // Only a channel that is not the root — which cannot be told until the root is known.
    when: { $: `${ROOT_KNOWN_EXPR} && !(${IN_ROOT_EXPR})` },
  },
};

/**
 * Where to start, in a space with nothing in it yet: a card for each first thing worth doing, which
 * does it when pressed. Shown above the Feed until the space has held a call.
 *
 * Each card is a bare button around the card itself, so it is reachable from the keyboard and
 * announced as what it does. It lights under the pointer — an accent border and a glow, as a
 * highlighted card is in Nico's design; how bright the glow is, is the theme's.
 */
const hint = (icon: string, title: string, body: string, onClick?: SchemaProp): SchemaNode => {
  const card: SchemaNode = {
    type: 'Card',
    props: {
      bg: 'surface',
      gap: '200',
      width: '100%',
      height: '100%',
      border: '1px solid transparent',
      ...(onClick ? { hoverProps: { border: '1px solid accent-border', shadow: 'glow' } } : {}),
    },
    children: [
      { type: 'we-icon', props: { name: icon, color: 'accent-text', size: 'md' } },
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: [title] },
      { type: 'we-text', props: { variant: 'footnote', color: 'text-muted' }, children: [body] },
    ],
  };
  // Without something to do it is a card to read, not a button: nothing lights that does nothing.
  if (!onClick) return { type: 'Column', props: { flex: '1 1 200px' }, children: [card] };
  return {
    type: 'we-button',
    props: { variant: 'bare', label: title, flex: '1 1 200px', onClick },
    children: [card],
  };
};

const firstSteps: SchemaNode = {
  type: '$if',
  props: {
    condition: {
      $: `(${IN_ROOT_EXPR}) && answered(local.anyCallStatus) && !count(local.anyCall)`,
    },
    then: {
      type: 'Column',
      props: { gap: '300', px: '500', pt: '500' },
      children: [
        { type: 'we-text', props: { variant: 'overline' }, children: ['Start here'] },
        /*
          The statement, then its payoff in the accent: Nico's weight contrast inside one line. The
          payoff is a span with no size of its own, so it takes the heading's; the statement takes
          the theme's heading weight.
        */
        {
          type: 'we-text',
          props: { variant: 'heading-md' },
          children: [
            'A space starts with ',
            {
              type: 'we-text',
              props: { inline: true, fontWeight: 'semibold', color: 'accent-text' },
              children: ['a conversation'],
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: '300', wrap: true },
          children: [
            // Only once a call can start here: a card for something not yet possible is not offered,
            // not shown dimmed. A new shared space gains it when its publish lands.
            {
              type: '$if',
              props: {
                condition: { $: 'modules.call.canCall' },
                then: hint(
                  'phone',
                  'Start a call',
                  'Everyone here can join. What is said is written down, and what is decided becomes work you can see.',
                  { $invoke: 'modules.call.goToCall' },
                ),
              },
            },
            hint('chat-circle', 'Say hello', 'Write in the box below. Everyone in the space reads the Feed.'),
          ],
        },
      ],
    },
  },
};

const sendLine: SchemaProp = {
  $if: {
    condition: { $: '!local.sending' },
    then: [
      { $setLocal: 'sending', value: true },
      {
        $if: {
          condition: { $: "modules.transcribe.replyingTo.surface == 'transcript'" },
          then: {
            $invoke: 'modules.transcribe.reply',
            args: [{ $: 'modules.transcribe.replyingTo.id' }, { $: 'event.text' }, { $: 'event.marks' }],
            onFinally: [{ $setLocal: 'sending', value: false }],
          },
          else: {
            $invoke: 'modules.transcribe.addMessage',
            args: [CHANNEL, { $: 'event.text' }, { $: 'event.marks' }],
            onFinally: [{ $setLocal: 'sending', value: false }],
          },
        },
      },
    ],
  },
};

/**
 * A channel as chat: its lines, newest at the foot, and a box to write into it.
 *
 * The lines are the transcribe module's own, pointed at the channel — the same rows a call's
 * transcript draws, with replies inline and a typed line marked as typed. Written lines go in through
 * `addMessage`, as a line typed into a transcript does. So a call and a channel read alike, which is
 * what lets a call held in a channel sit among its messages later.
 */
/**
 * The root channel is the space's Feed: everything said and written here and what was found in it,
 * the Feed module's own view, with its own box to write in. The first steps sit above it until the
 * space has held a call.
 */
const rootFeed: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minHeight: '0', width: '100%' },
  children: [
    firstSteps,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', px: '500', pt: '300', pb: '500' },
      children: [{ type: '$part', props: { id: 'feed.feedView' } }],
    },
  ],
};

/**
 * A sub-channel, as chat: its lines and a box to write into it. No sub-channel is made while a space is
 * one integrated conversation, but one that exists still opens here by its address.
 */
const subChannelChat: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minHeight: '0', width: '100%' },
  children: [
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', px: '500', py: '300' },
      children: [{ type: '$part', props: { id: 'transcribe.transcriptFeed', subject: CHANNEL } }],
    },
    {
      type: 'Column',
      props: { px: '500', pb: '500', pt: '200', gap: '100' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: "modules.transcribe.replyingTo.surface == 'transcript'" },
            then: {
              type: 'Row',
              props: { gap: '200', ay: 'center' },
              children: [
                {
                  type: 'we-text',
                  props: { variant: 'footnote', color: 'text-muted', flex: '1', minWidth: '0', truncate: true },
                  children: [{ $: "'Replying to: ' + modules.transcribe.replyingTo.text" }],
                },
                {
                  type: 'we-button',
                  props: { size: 'xs', variant: 'ghost', onClick: { $invoke: 'modules.transcribe.cancelReply' } },
                  children: ['Cancel'],
                },
              ],
            },
          },
        },
        lineComposer({
          placeholder: 'Write a message…',
          sendLabel: 'Send',
          sending: { $: 'local.sending' },
          onSubmit: sendLine,
          focusLocal: 'focusLine',
        }),
      ],
    },
  ],
};

const chatRoute: RouteSchema = {
  path: '/',
  type: 'Column',
  props: {
    width: '100%',
    height: '100%',
    /*
      A phone's thread is the whole window once the tree is folded — the app's bar included, so the
      conversation has the whole screen. Marked `"window"` rather than `"true"`: that asks for the
      chrome with the page, and the host answers by taking its own furniture away — the frame holds
      no bands and the app's bar is not drawn — so the cover fills the window from inside the
      surface that holds it. The rest of the cover's work is the host's either way: everything else
      inert, Tab inside, focus back to the row that opened it. `position`/`zIndex` do the covering
      and are dead properties while the column is static; the lane's fold, not this, says when — so
      Back unfolding it is also what uncovers the window.
    */
    position: { $: `${CHAT_COVERS} ? 'fixed' : 'static'` },
    top: '0',
    left: '0',
    right: '0',
    bottom: '0',
    zIndex: 'modal',
    bg: 'page',
    'data-we-covers-window': { $: `${CHAT_COVERS} ? 'window' : 'false'` },
  },
  $queries: {
    ...channelQueries,
    // Whether the space has a call yet: the sidebar's question, so one subscription answers both.
    anyCall: LATEST_CALLS,
  },
  $localState: {
    sending: { type: 'boolean', initial: false },
    focusLine: { type: 'function', initial: null },
  },
  children: [
    viewBar(
      [
        // The Feed is the space's own; a channel under it is one of the Channels. Like the view below,
        // neither the crumb nor the glyph is chosen before the root is known (`ROOT_KNOWN_EXPR`): until
        // then General's own address reads as a sub-channel's, and the bar drew one, then swapped it.
        {
          label: 'Channels',
          onClick: navigateTo(groupPath('channels')),
          when: `(${ROOT_KNOWN_EXPR}) && !(${IN_ROOT_EXPR})`,
        },
        { label: { $: CHANNEL_TITLE } },
      ],
      { $: `!(${ROOT_KNOWN_EXPR}) ? '' : (${IN_ROOT_EXPR}) ? 'chats-circle' : 'hash'` },
      [],
      [],
      { $: CHAT_COVERS },
    ),
    viewSlot(
      'channel',
      'Channel',
      { subject: 'record', entity: 'CollectionBlock', kind: 'channel' },
      `{ type: 'record', entity: 'CollectionBlock', kind: 'channel', id: ${CHANNEL_EXPR} }`,
      {
        // One mount: which of the two this channel is, is decided once the root is known — see
        // `ROOT_KNOWN_EXPR`.
        type: '$if',
        props: {
          condition: { $: ROOT_KNOWN_EXPR },
          then: {
            type: '$if',
            props: {
              condition: { $: IN_ROOT_EXPR },
              then: rootFeed,
              else: subChannelChat,
            },
          },
        },
      },
    ),
  ],
};

/**
 * One of the space's flows: the flow chosen in the address at the full width, with the records going
 * through it, or one of those records alone (`card`), and the editor for a new or changed one. There is
 * no list of flows: the sidebar lists them, under Social DNA. The flow's name in the bar goes back from
 * a record to the flow. `?new=1` opens the new-flow dialog, which is what the + on the sidebar's Flows
 * heading goes to.
 */
/** The flow the address names. */
const OPEN_FLOW = WORKFLOW('navigation.params.flow');
/** The record of the open flow that the address names (`card`): the page shows it alone. */
const OPEN_RUN = `find(${OPEN_FLOW}.records ?? [], { record: navigation.params.card })`;

const workflowsRoute: RouteSchema = {
  path: '/workflows',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: { ...FLOWS_LOCALS },
  children: [
    viewBar(
      [
        {
          // A new flow being made is named, not the flow it was started from or the page's own name.
          label: { $: `(${NEW_FLOW_TITLE}) ? (${NEW_FLOW_TITLE}) : ${OPEN_FLOW} ? ${OPEN_FLOW}.label : 'Flows'` },
          onClick: { $invoke: 'navigation.setParam', args: ['card', ''] },
        },
        { label: { $: `${OPEN_RUN}.title` }, when: OPEN_RUN },
      ],
      'flow-arrow',
      [],
    ),
    viewSlot('flows', 'Flows', { subject: 'space' }, SPACE_SUBJECT, {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', ax: 'center', px: '400' },
      children: [
        {
          type: 'Column',
          props: { width: '100%', maxWidth: 'var(--we-layout-lg)', gap: '400', pt: '500', pb: '600' },
          children: [workflowPane(ADDRESS_FLOW, emptyNote('Choose a flow in the sidebar.'))],
        },
        ...workflowModals,
      ],
    }),
  ],
};

/** The space's canvas, a page like the others: the tree's Canvas row goes to it, and a dock can hold it. */
const canvasRoute: RouteSchema = { ...canvasPane, path: '/canvas' };

export const spaceRoutes: RouteSchema[] = [
  chatRoute,
  workflowsRoute,
  canvasRoute,
  ...groupRoutes,
  dnaRoute,
  personRoute,
  { path: '*', redirect: './' },
];

/** The call on its own page is the record the address names. */
const CALL_ID = 'navigation.params.id';

/** Whether this agent is in the call the page is about: then the page holds the call itself. */
const IN_THIS_CALL = `modules.call.callRecordId == ${CALL_ID}`;

/**
 * The conversation the interpretation panel shows — its own subject, written out as the panel writes
 * it (`INTERPRETATION_SUBJECT_EXPR` in `@we/module-transcribe`), so the count on the button is what
 * opening the panel will list. Copied rather than imported, because a cartridge is data and depends
 * on no module package — so a change to the panel's subject has to be made here as well.
 */
const INTERPRETATION_SUBJECT =
  'navigation.params.call ? navigation.params.call : (modules.transcribe.callId ? modules.transcribe.callId : ' +
  'spaceSettings.currentSpace.root)';

/**
 * Whether the host has transcription. The panel the button opens belongs to the transcribe module,
 * which this template requires, so a space showing it has the module on; the button is still gated on
 * it, so a host that draws the template without it offers nothing that opens nothing.
 */
const TRANSCRIBE_ON = '!!modules.transcribe';

/** How many suggestions on it nobody has kept or dropped yet. */
const WAITING = `count(modules.transcribe.proposalsFor[${INTERPRETATION_SUBJECT}])`;

/**
 * The end of a call's bar: the way into the call, Live while it runs, and the way to the interpretation
 * panel.
 *
 * The way in is for somebody not in the call: Join while it runs, Pick it back up once it has ended.
 * Somebody in it has the call's own controls instead. The button and the badge are `sm` so they
 * stand the height of the bar's other buttons beside them rather than over them. The transcript to
 * take away is in the transcript drawer's own header — see `callDrawer`.
 *
 * The Transcript and Interpretation buttons open the call page's own side drawer (`toggleDrawer`),
 * not a docked panel: the call is one page, and what is said and what was made of it sit beside it.
 * The Canvas button minimises the call — the canvas with this call's graph open, the call itself
 * shrunk to the small floating stage.
 *
 * So the button says what the panel holds: a badge counting the suggestions waiting on somebody, and
 * none at zero, and a spinner in place of its glyph while a pass runs, as the rail's button has. The
 * badge sits beside the glyph rather than over it, so the button gives up being square while it has
 * one rather than covering its own icon.
 */
export const callBarAside = (callId: string): SchemaNode[] => {
  const live = `find(modules.call.liveCalls, { recordId: ${callId} })`;
  return [
    {
      type: '$if',
      props: {
        condition: { $: `modules.call.callRecordId != ${callId}` },
        then: {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            onClick: { $invoke: 'modules.call.continueCall', args: [{ $: callId }] },
          },
          children: [{ type: 'we-icon', props: { name: 'phone' } }, { $: `${live} ? 'Join' : 'Pick it back up'` }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: live },
        then: { type: 'we-badge', props: { tone: 'success', size: 'sm' }, children: [liveDot, 'Live'] },
      },
    },
    {
      // Not in the call: the page's middle is the transcript, with no drawer to carry the export.
      type: '$if',
      props: {
        condition: { $: `modules.call.callRecordId != ${callId}` },
        then: exportTranscriptButton(callId),
      },
    },
    {
      // In the call only: for everybody else the page's middle already is the transcript.
      type: '$if',
      props: {
        condition: { $: `modules.call.callRecordId == ${callId}` },
        then: {
          type: 'we-tooltip',
          props: { content: 'Transcript', placement: 'bottom' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'md',
                square: true,
                label: 'Transcript',
                expanded: { $: `local.drawer == 'transcript'` },
                onClick: toggleDrawer('transcript'),
              },
              children: [{ type: 'we-icon', props: { name: 'waveform' } }],
            },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: TRANSCRIBE_ON },
        then: {
          type: 'we-tooltip',
          props: { content: 'Interpretation', placement: 'bottom' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'md',
                square: { $: `!${WAITING}` },
                label: {
                  $: `${WAITING} ? \`Interpretation, \${${WAITING}} \${plural(${WAITING}, 'suggestion', 'suggestions')} to review\` : 'Interpretation'`,
                },
                expanded: { $: `local.drawer == 'interpretation'` },
                onClick: toggleDrawer('interpretation'),
              },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: 'modules.transcribe.passRunning' },
                    then: { type: 'we-animated-icon', props: { name: 'spinner' } },
                    else: { type: 'we-icon', props: { name: 'sparkle' } },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: WAITING },
                    then: {
                      type: 'we-badge',
                      props: { size: 'xs', variant: 'solid', tone: 'accent' },
                      children: [{ $: WAITING }],
                    },
                  },
                },
              ],
            },
          ],
        },
      },
    },
    /*
      The call's canvas, by the call's id: for a call that has ended as well as one running (the tree's
      Canvas row under the call opens the same address). For somebody in the call it is also the way to
      minimise it: the call shrinks to its small floating stage, and that stage's own "go to the call" is the way back.
    */
    {
      type: 'we-tooltip',
      props: { content: "This call's canvas", placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            size: 'sm',
            onClick: {
              $invoke: 'navigation.navigate',
              args: [{ $: CALL_CANVAS_PATH }, { $: callCanvasQuery(callId) }],
            },
          },
          children: [{ type: 'we-icon', props: { name: 'squares-four' } }, 'Canvas'],
        },
      ],
    },
  ];
};

/**
 * Open the call page's side drawer on `which`, or shut it if it is the one already open. One drawer
 * at a time, held in the page's own `drawer` local; the empty string is shut.
 */
const toggleDrawer = (which: 'transcript' | 'interpretation'): SchemaProp => ({
  $setLocal: 'drawer',
  value: { $: `local.drawer == '${which}' ? '' : '${which}'` },
});

/** The drawer's width when it first opens, and the narrowest and widest a drag or a key leaves it. */
const DRAWER = { width: 400, min: 320, max: 800, step: 16, share: 0.6 };

/**
 * What the call page's drawer keeps: which one is open — 'transcript', 'interpretation', or '' for
 * none — and how wide it is. Which one is open is in the address (`?drawer=`), so the call's tree rows
 * can open the page with one open, and a reload keeps it. The width is the person's, kept on this
 * device across reloads; `drawerFrom` is the width a drag started from, since the handle reports how
 * far it has moved.
 */
export const DRAWER_STATE = {
  drawer: { type: 'string', initial: '', syncParam: 'drawer' },
  drawerWidth: { type: 'number', initial: DRAWER.width, persist: 'coasys.call.drawer' },
  drawerFrom: { type: 'number', initial: DRAWER.width },
} as const;

/**
 * The most of the surface the drawer may take, so the stage beside it keeps room: a width kept on a wide
 * window is still drawn whole on a narrow one rather than clipped by the page. Unmeasured (0) is no cap.
 */
const DRAWER_FIT = `(surface.width > 0 ? surface.width * ${DRAWER.share} : ${DRAWER.max})`;

/**
 * The width as drawn: whatever was kept, held between the narrowest and widest, and within what the
 * surface can give. The kept width itself is not changed — it comes back when there is room.
 */
const DRAWER_WIDTH = `min(${DRAWER_FIT}, max(${DRAWER.min}, min(${DRAWER.max}, local.drawerWidth)))`;

/**
 * The drawer's inner edge, which a drag or the arrow keys move: `we-resize-handle`, a separator the
 * dock's edges and the spec map's panel use too. Dragging left, or pressing the left arrow, widens it.
 */
const drawerEdge: SchemaNode = {
  type: 'we-resize-handle',
  props: {
    orientation: 'vertical',
    align: 'start',
    step: DRAWER.step,
    styles: { '--we-resize-handle-thickness': '3px' },
    position: 'absolute',
    top: '0',
    bottom: '0',
    left: '0',
    width: '8px',
    zIndex: 'sticky',
    'aria-label': { $: "local.drawer == 'interpretation' ? 'Resize the interpretation' : 'Resize the transcript'" },
    'aria-valuenow': { $: DRAWER_WIDTH },
    'aria-valuemin': { $: `min(${DRAWER_FIT}, ${DRAWER.min})` },
    'aria-valuemax': { $: `min(${DRAWER_FIT}, ${DRAWER.max})` },
    onResizestart: { $setLocal: 'drawerFrom', value: { $: DRAWER_WIDTH } },
    onResize: {
      $setLocal: 'drawerWidth',
      value: { $: `max(${DRAWER.min}, min(${DRAWER.max}, local.drawerFrom - event.detail.delta))` },
      // The kept width is the person's wish; what is drawn is held to the surface above (`DRAWER_WIDTH`).
    },
  },
};

/**
 * The call page's side drawer, shut until a bar button opens it: the transcript, with its name and
 * the way to take it away in its own header, and the call's Feed under it, which scrolls by itself so
 * the header and the stage beside it never move; or the interpretation panel's own body. The
 * transcript only beside the stage: without it the page's middle is that same Feed.
 */
export const callDrawer = (callId: string, inThisCall: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `local.drawer == 'interpretation' || (local.drawer == 'transcript' && ${inThisCall})` },
    then: {
      type: 'Row',
      props: { height: '100%', minHeight: '0', flexShrink: '0', position: 'relative' },
      children: [
        drawerEdge,
        {
          type: 'Column',
          props: {
            width: { $: `${DRAWER_WIDTH} + 'px'` },
            minHeight: '0',
            overflow: 'hidden',
            borderLeft: '1px solid border',
          },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: `local.drawer == 'interpretation'` },
                then: { type: '$part', props: { id: 'transcribe.interpretation' } },
                else: {
                  type: 'Column',
                  props: { flex: '1', minHeight: '0', p: '300', gap: '300' },
                  children: [
                    panelHeader({ title: 'Transcript', aside: exportTranscriptButton(callId, 'sm') }),
                    {
                      type: 'Column',
                      props: { flex: '1', minHeight: '0' },
                      children: [{ type: '$part', props: { id: 'feed.callFeed', subject: { $: callId } } }],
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
});

/**
 * A call, as its own page: what is being said and written in it.
 *
 * The space template's page for a call's record (`meta.recordViews`), so wherever a call is linked —
 * the tree, a message, a search — it opens here rather than as a generic record. Starting or joining
 * a call lands here, full page. For somebody in the call its centre is the call module's stage —
 * everyone's video and the controls — and the transcript (the Feed pointed at this call) and the
 * interpretation open as a side drawer from the bar. For anybody else it is the Feed itself, with the
 * space Feed's own Everything / Messages / Bots and its box, which writes into the call, and the
 * way into the call in its bar. While this page shows the stage, the floating stage steps aside.
 */
export const callPage: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%', bg: 'page' },
  $localState: DRAWER_STATE,
  $queries: {
    callRecord: { entity: 'CollectionBlock', where: { id: { $: CALL_ID } }, limit: 1, when: { $: CALL_ID } },
  },
  children: [
    viewBar(
      [
        { label: 'Calls', onClick: navigateTo(groupPath('calls')) },
        { label: { $: "first(local.callRecord).title ? first(local.callRecord).title : 'Call'" } },
      ],
      'phone',
      callBarAside(CALL_ID),
      [
        // Renaming is the call module's, so it is the same here as anywhere a call's name is drawn.
        { type: '$part', props: { id: 'call.renameCallButton', subject: { $: CALL_ID } } },
      ],
    ),
    {
      type: 'Row',
      props: { flex: '1', minHeight: '0', minWidth: '0' },
      children: [
        /*
          The middle. In this call: the stage — everyone's video and the controls, the one copy of
          them on screen (the floating stage steps aside while this page is up). Otherwise the call's
          Feed pointed at the call the address names — somebody outside it, or reading it after it
          ended: anybody here can write into it. One column, so a phone holds it as a desk does.
        */
        {
          type: 'Column',
          props: { flex: '1', minHeight: '0', minWidth: '0', px: '500', pb: '500' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: IN_THIS_CALL },
                then: { type: '$part', props: { id: 'call.stage' } },
                else: { type: '$part', props: { id: 'feed.callFeed', subject: { $: CALL_ID } } },
              },
            },
          ],
        },
        callDrawer(CALL_ID, IN_THIS_CALL),
      ],
    },
  ],
};
