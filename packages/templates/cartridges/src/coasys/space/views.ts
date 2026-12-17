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
import { callCanvasPane, canvasPane } from './canvas.ts';
import { groupRoutes } from './groups.ts';
import { exportTranscriptButton, liveDot } from './marks.ts';
import {
  CALL_VIEW,
  type CallPane,
  canvasShown,
  CHANNEL,
  CHANNEL_EXPR,
  CHAT_COVERS,
  groupPath,
  IN_ROOT_EXPR,
  panesOn,
  panesToggled,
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
 * The side panes of a call's page that are on, as the page's `panes` local says (`panesOn`): the address's
 * `?panes=`, else this device's last choice, else the call's default — the interpretation, and the transcript
 * too while the call is live.
 */
export const PANES_ON = panesOn('local.panes', `find(modules.call.liveCalls, { recordId: ${CALL_ID} })`);

/** Whether this agent is in the call `callId` (an expression). */
const inCall = (callId: string): string => `modules.call.callRecordId == ${callId}`;

/** Whether the main view is the canvas of the call `callId`, not its media: always for a call this agent is not in. */
const canvasOn = (callId: string): string => canvasShown(inCall(callId), 'local.view');

/** The same for the call the page is about. */
export const CANVAS_SHOWN = canvasOn(CALL_ID);

/** Whether `pane` is on. */
const paneOn = (pane: CallPane): string => `'${pane}' in (${PANES_ON})`;

/** Flip `pane` on the page: the one written to the address and kept on this device. */
const togglePane = (pane: CallPane): SchemaProp => ({
  $setLocal: 'panes',
  value: { $: panesToggled(PANES_ON, `'${pane}'`) },
});

/**
 * One of the bar's switches for a side pane: a ghost icon button that is pressed (`aria-pressed`, and drawn as
 * a lit button) while its pane is on. `badge` is what to draw after the glyph.
 */
const paneSwitch = (
  pane: CallPane,
  label: SchemaProp,
  icon: SchemaNode,
  options: { tip: string; square?: SchemaProp; after?: SchemaNode[] },
): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: options.tip, placement: 'bottom' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'md',
        square: options.square ?? true,
        label,
        pressed: { $: paneOn(pane) },
        onClick: togglePane(pane),
      },
      children: [icon, ...(options.after ?? [])],
    },
  ],
});

/** What the main view's switch says it does: the view it goes to. */
const viewTip = (callId: string): string => `${canvasOn(callId)} ? 'Show call' : 'Show canvas'`;

/**
 * The switch between the page's two main views, the call's media and its canvas: pressed while the canvas
 * shows, and saying where pressing it goes. Only for a call this agent is in, the one that has media.
 * The address's `?view=` is the truth, as `panes` is for the side panes.
 */
const viewSwitch = (callId: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: inCall(callId) },
    then: {
      type: 'we-tooltip',
      props: { content: { $: viewTip(callId) }, placement: 'bottom' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'md',
            square: true,
            label: { $: viewTip(callId) },
            pressed: { $: canvasOn(callId) },
            onClick: {
              $setLocal: 'view',
              value: { $: `${canvasOn(callId)} ? '${CALL_VIEW.media}' : '${CALL_VIEW.canvas}'` },
            },
          },
          children: [{ type: 'we-icon', props: { name: 'squares-four' } }],
        },
      ],
    },
  },
});

/**
 * The call's controls while the canvas fills the page and the stage with its own controls is not drawn:
 * mute and leave, beside the bar's switches. The rest (camera, sharing) are one press of the view switch away.
 */
const callControls = (callId: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `(${inCall(callId)}) && ${canvasOn(callId)}` },
    then: {
      type: 'Row',
      props: { gap: '100', ay: 'center' },
      children: [
        {
          type: 'we-tooltip',
          props: { content: { $: "modules.call.media.audioEnabled ? 'Mute' : 'Unmute'" }, placement: 'bottom' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'md',
                square: true,
                label: { $: "modules.call.media.audioEnabled ? 'Mute' : 'Unmute'" },
                pressed: { $: '!modules.call.media.audioEnabled' },
                onClick: { $invoke: 'modules.call.toggleAudio' },
              },
              children: [
                {
                  type: 'we-icon',
                  props: { name: { $: "modules.call.media.audioEnabled ? 'microphone' : 'microphone-slash'" } },
                },
              ],
            },
          ],
        },
        {
          type: 'we-tooltip',
          props: { content: 'Leave the call', placement: 'bottom' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                tone: 'danger',
                size: 'md',
                square: true,
                label: 'Leave the call',
                onClick: { $invoke: 'modules.call.leave' },
              },
              children: [{ type: 'we-icon', props: { name: 'phone-x' } }],
            },
          ],
        },
      ],
    },
  },
});

/**
 * The end of a call's bar: the way into the call, Live while it runs, mute and leave while the canvas
 * covers the stage, and the switches — Transcript, the main view (media or canvas), Interpretation, in the
 * order the page draws them (`callPage`).
 *
 * The way in is for somebody not in the call: Join while it runs, Pick it back up once it has ended.
 * Somebody in it has the call's own controls instead. The button and the badge are `sm` so they
 * stand the height of the bar's other buttons beside them rather than over them. The transcript to
 * take away is in the transcript pane's own header.
 *
 * The switches turn the side panes on and off and swap the main view on this page and navigate nowhere
 * (`togglePane`, `viewSwitch`); the tree's rows under the call are the same switches. The main view's is
 * for somebody in the call, the only one with media; the stage with its controls is gone while the canvas
 * shows, so mute and leave are in the bar then (`callControls`). The Interpretation switch says what its pane holds: a badge
 * counting the suggestions waiting on somebody, and none at zero, and a spinner in place of its glyph
 * while a pass runs, as the rail's button has. The badge sits beside the glyph rather than over it, so
 * the button gives up being square while it has one rather than covering its own icon.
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
    callControls(callId),
    paneSwitch('transcript', 'Transcript', { type: 'we-icon', props: { name: 'waveform' } }, { tip: 'Transcript' }),
    viewSwitch(callId),
    {
      type: '$if',
      props: {
        condition: { $: TRANSCRIBE_ON },
        then: paneSwitch(
          'interpretation',
          {
            $: `${WAITING} ? \`Interpretation, \${${WAITING}} \${plural(${WAITING}, 'suggestion', 'suggestions')} to review\` : 'Interpretation'`,
          },
          {
            type: '$if',
            props: {
              condition: { $: 'modules.transcribe.passRunning' },
              then: { type: 'we-animated-icon', props: { name: 'spinner' } },
              else: { type: 'we-icon', props: { name: 'sparkle' } },
            },
          },
          {
            tip: 'Interpretation',
            square: { $: `!${WAITING}` },
            after: [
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
        ),
      },
    },
  ];
};

/** The widths of a side pane: where it starts, the narrowest and widest a drag or a key leaves it, and the share of the page it may take. */
export const PANE = { width: 360, min: 280, max: 720, step: 16, share: 0.4 };

/**
 * What the call page keeps: which side panes are on, as the comma-separated text the address holds
 * (`?panes=transcript,interpretation`), which main view shows (`?view=canvas`), and how wide a side pane is.
 * Both are in the address, so the call's tree rows can open the page with one chosen and a reload keeps it;
 * the panes are also kept on this device, for a call opened with no `panes` in its address. The view is not:
 * which of the two a call opens on follows whether you are in it. The width is the person's, kept on this
 * device; `paneFrom` is the width a drag started from, since the handle reports how far it has moved.
 */
export const PANES_STATE = {
  panes: { type: 'string', initial: '', syncParam: 'panes', persist: 'coasys.call.panes' },
  view: { type: 'string', initial: '', syncParam: 'view' },
  paneWidth: { type: 'number', initial: PANE.width, persist: 'coasys.call.paneWidth' },
  paneFrom: { type: 'number', initial: PANE.width },
} as const;

/** The most of the surface a side pane may take, so the main view beside it keeps room. Unmeasured (0) is no cap. */
const PANE_FIT = `(surface.width > 0 ? surface.width * ${PANE.share} : ${PANE.max})`;

/** The width as drawn: what was kept, between the narrowest and widest, within what the surface can give. */
const PANE_WIDTH = `min(${PANE_FIT}, max(${PANE.min}, min(${PANE.max}, local.paneWidth)))`;

/**
 * The least each column of the row is given: the main view (the stage's tile and controls, a bar of about
 * 260px that is cut off in anything narrower, or the canvas, room to work in) and a side pane (its header and
 * controls). The row is only drawn where all the columns that are open get at least this much.
 */
export const COLUMN_MIN = { main: 340, side: PANE.min };

/** The width the open columns need side by side: the one rule that decides row or stack. */
export const ROW_NEEDS = [
  `${COLUMN_MIN.main}`,
  `(${paneOn('transcript')} ? ${COLUMN_MIN.side} : 0)`,
  `((${TRANSCRIBE_ON} && ${paneOn('interpretation')}) ? ${COLUMN_MIN.side} : 0)`,
].join(' + ');

/**
 * Narrow screens, and pages too narrow for their columns: the main view with each side pane under it, the
 * page scrolling. The page stacks wherever the columns that are open (`ROW_NEEDS`) do not fit side by side,
 * rather than squeeze one to a sliver; the surface is the page's own box, so a docked inspector narrows it.
 * Unmeasured (0) is not narrow.
 */
const STACKED = `surface.tier == 'base' || (surface.width > 0 && surface.width < ${ROW_NEEDS})`;

/**
 * A side pane's inner edge, which a drag or the arrow keys move: `we-resize-handle`, a separator the dock's
 * edges use too. The transcript's is on its right edge (dragging right widens it), the interpretation's on
 * its left (dragging left widens it).
 */
const paneEdge = (side: 'transcript' | 'interpretation'): SchemaNode => ({
  type: 'we-resize-handle',
  props: {
    orientation: 'vertical',
    align: side === 'transcript' ? 'end' : 'start',
    step: PANE.step,
    styles: { '--we-resize-handle-thickness': '3px' },
    position: 'absolute',
    top: '0',
    bottom: '0',
    ...(side === 'transcript' ? { right: '0' } : { left: '0' }),
    width: '8px',
    zIndex: 'sticky',
    'aria-label': side === 'transcript' ? 'Resize the transcript' : 'Resize the interpretation',
    'aria-valuenow': { $: PANE_WIDTH },
    'aria-valuemin': { $: `min(${PANE_FIT}, ${PANE.min})` },
    'aria-valuemax': { $: `min(${PANE_FIT}, ${PANE.max})` },
    onResizestart: { $setLocal: 'paneFrom', value: { $: PANE_WIDTH } },
    onResize: {
      $setLocal: 'paneWidth',
      value: {
        $: `max(${PANE.min}, min(${PANE.max}, local.paneFrom ${side === 'transcript' ? '+' : '-'} event.detail.delta))`,
      },
      // The kept width is the person's wish; what is drawn is held to the surface above (`PANE_WIDTH`).
    },
  },
});

/**
 * A side pane of the call page: a column of a width of its own beside the main view (or, on a narrow screen,
 * a block in the stack under it), with a handle on its inner edge to resize it. The main view takes what is
 * left, and a side pane gives way before that is squeezed, but never below its floor.
 */
const pane = (which: CallPane, body: SchemaNode[], stacked: boolean): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: paneOn(which) },
    then: stacked
      ? {
          type: 'Column',
          props: {
            flexShrink: '0',
            height: '480px',
            minHeight: '0',
            position: 'relative',
            borderTop: '1px solid border',
          },
          children: body,
        }
      : {
          type: 'Column',
          props: {
            flex: '0 1 auto',
            width: { $: `${PANE_WIDTH} + 'px'` },
            minWidth: `${COLUMN_MIN.side}px`,
            minHeight: '0',
            position: 'relative',
            ...(which === 'transcript' ? { borderRight: '1px solid border' } : { borderLeft: '1px solid border' }),
          },
          children: [...body, paneEdge(which)],
        },
  },
});

/**
 * The page's columns: the transcript, the main view, the interpretation, left to right. The main view is the
 * call's media, the stage — everyone's video and the controls, the one copy of them on screen — or its canvas,
 * whichever `CANVAS_SHOWN` says; the side panes are beside it, each on or off. Stacked, the main view is first
 * and the side panes follow under it.
 */
const pageBody = (stacked: boolean): SchemaNode[] => {
  const transcript = pane('transcript', transcriptBody, stacked);
  const main: SchemaNode = {
    type: 'Column',
    props: stacked
      ? { flexShrink: '0', height: '480px', minHeight: '0' }
      : { flex: '1 1 0%', minHeight: '0', minWidth: `${COLUMN_MIN.main}px` },
    children: [
      {
        type: '$if',
        props: {
          condition: { $: CANVAS_SHOWN },
          then: callCanvasPane,
          else: {
            type: 'Column',
            props: { flex: '1', minHeight: '0', px: '500', pb: '500' },
            children: [{ type: '$part', props: { id: 'call.stage' } }],
          },
        },
      },
    ],
  };
  const interpretation: SchemaNode = {
    type: '$if',
    props: {
      condition: { $: TRANSCRIBE_ON },
      then: pane('interpretation', [{ type: '$part', props: { id: 'transcribe.interpretation' } }], stacked),
    },
  };
  return stacked ? [main, transcript, interpretation] : [transcript, main, interpretation];
};

/** The transcript pane: its name and the way to take it away in its own header, and the call's Feed under it, which scrolls by itself. */
const transcriptBody: SchemaNode[] = [
  {
    type: 'Column',
    props: { flex: '1', minHeight: '0', p: '300', gap: '300' },
    children: [
      panelHeader({ title: 'Transcript', aside: exportTranscriptButton(CALL_ID) }),
      {
        type: 'Column',
        props: { flex: '1', minHeight: '0' },
        children: [{ type: '$part', props: { id: 'feed.callFeed', subject: { $: CALL_ID } } }],
      },
    ],
  },
];

/**
 * A call, as its own page: one main view, the call's media or its canvas, with the transcript on its left and
 * the interpretation on its right.
 *
 * The space template's page for a call's record (`meta.recordViews`), so wherever a call is linked —
 * the tree, a message, a search — it opens here rather than as a generic record. Starting or joining
 * a call lands here, full page. Somebody in the call has its media first — everyone's video and the
 * controls, the one copy on screen (the floating stage steps aside while this page shows it) — and a switch
 * (the bar's button, the tree's Canvas row under the call) to the canvas in its place; the canvas covers
 * the stage then, so mute and leave are in the bar. A call nobody here is in, live or ended, has no media
 * and shows its canvas, with no switch.
 *
 * The transcript and the interpretation are switches too (the bar's buttons, the tree's rows): on to begin
 * with, the interpretation always and the transcript while the call is live, beside whichever main view
 * shows, so what the pass finds is accepted or turned down with the cards in view. On a narrow screen the
 * side panes stack under the main view rather than squeeze it.
 */
export const callPage: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%', bg: 'page' },
  $localState: PANES_STATE,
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
    // The panes measure the page's own box, not the window's: a docked inspector takes room from it.
    {
      type: '$surface',
      props: { styles: { flex: '1', height: 'auto' } },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: STACKED },
            then: {
              type: 'Column',
              props: { flex: '1', minHeight: '0', minWidth: '0', overflowY: 'auto' },
              children: pageBody(true),
            },
            else: {
              type: 'Row',
              props: { flex: '1', minHeight: '0', minWidth: '0' },
              children: pageBody(false),
            },
          },
        },
      ],
    },
  ],
};
