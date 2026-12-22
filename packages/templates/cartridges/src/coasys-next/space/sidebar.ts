import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  addViewSheet,
  COVER_CARD_COMPACT_PICTURE,
  COVER_CARD_COMPACT_RING,
  coverCard,
  flowBoardArgs,
  KIND_STYLES_QUERY,
  landmarkNamed,
  LANDMARKS_LOADED,
  landmarksQuery,
  TREE_LEAD,
  treeRow,
} from '@we/template-kit';

import { countPill, liveDot } from '../../coasys/space/marks.ts';
import { ROW_ID, SELECTED_EXPR } from '../../coasys/space/paths.ts';
import {
  callPeople,
  feedRow,
  LATEST_CALLS,
  LIVE,
  onRowDrag,
  onSelect,
  placedViewList,
} from '../../coasys/space/tree.ts';

/**
 * The Coasys space's sidebar, as the redesign has it: the space's card, one field to find or ask,
 * the three places every space has (the Feed, its calls, its canvas), the work moving through the
 * space's flows, the latest calls, and the call at the foot.
 *
 * What the old tree also held has moved out. The space's Social DNA and its look are configuration,
 * and live in WE's space panel, which the gear opens; the people are a line on the card; a call's
 * transcript and canvas are switches in the call's own bar; the canvas's cards are the canvas's.
 *
 * Every row is the old tree's kind of row, so pressing one, dragging one out into a panel and the row
 * the address lights all work as they did (`onSelect`, `onRowDrag`, `SELECTED_EXPR`): a flow is a
 * `workflow|<name>` row, and this template's flow page draws its board.
 */

/** How far the lane's blocks sit in from its edges, as the old tree's did. */
const INSET = '300';

/** The space on screen. */
const SPACE = 'spaceSettings.currentSpace';

/** A square button on the card's cover, in the variant for a button over a picture. */
const coverTool = (label: string, icon: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label, placement: 'bottom' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'scrim', size: 'sm', square: true, label, onClick },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/** Who is here now, counted as WE's space panel counts them, so the card and the panel agree. */
const HERE = 'count(presence.online ?? [])';
const MEMBERS = 'count(identity.memberDids)';

/** The small dot before "here now": somebody is, without the live mark's motion. */
const hereDot: SchemaNode = {
  type: 'Row',
  props: { width: '7px', height: '7px', r: 'full', bg: 'success', flexShrink: '0' },
};

/**
 * Who is here and how many belong: "3 here now · 8 members", or "Just you so far" in a space nobody
 * else has joined.
 */
const standing: SchemaNode = {
  type: 'Row',
  props: { gap: '150', ay: 'center', minWidth: '0' },
  children: [
    {
      type: '$if',
      props: { condition: { $: `${HERE} > 0` }, then: hereDot },
    },
    {
      type: 'we-text',
      props: { fontSize: '100', color: 'text-muted', truncate: true },
      children: [
        {
          $: `${MEMBERS} <= 1 ? 'Just you so far' : (${HERE} > 0 ? ${HERE} + ' here now · ' : '') + ${MEMBERS} + ' members'`,
        },
      ],
    },
  ],
};

/**
 * The space's card: the card WE's space panel opens on (`coverCard`), so the two read as one thing
 * when the panel opens beside the sidebar, with the way to that panel and the way to fold the sidebar on its cover.
 */
const spaceCard: SchemaNode = {
  type: 'Column',
  children: [
    coverCard({
      compact: true,
      cover: {
        $: `${SPACE}.coverImage ? ${SPACE}.coverImage : seededCover(${SPACE}.id, ${SPACE}.hue)`,
      },
      picture: {
        type: 'we-avatar',
        props: {
          image: { $: `${SPACE}.avatar` },
          initials: { $: `${SPACE}.name` },
          // Coloured by its uuid, as everywhere a space template draws the space (`spaceFace`).
          hash: { $: `${SPACE}.uuid` },
          hue: { $: `${SPACE}.hue` },
          size: COVER_CARD_COMPACT_PICTURE,
          shape: 'tile',
          fill: 'vivid',
          ring: COVER_CARD_COMPACT_RING,
        },
      },
      tools: [
        coverTool('Space settings', 'gear-six', {
          $if: {
            condition: { $: 'shell.spaceSettingsOpen' },
            then: { $invoke: 'shell.closeSpaceSettings' },
            else: { $invoke: 'shell.openSpaceSettings' },
          },
        }),
        coverTool('Hide the sidebar', 'sidebar-simple', { $invoke: 'layout.setLaneCollapsed', args: ['tree', true] }),
      ],
      body: [
        {
          type: 'Column',
          props: { gap: 'lines', minWidth: '0', width: '100%' },
          children: [
            {
              type: 'we-text',
              props: { tag: 'h2', variant: 'heading', fontSize: '400', truncate: true },
              children: [{ $: `${SPACE}.name` }],
            },
            standing,
          ],
        },
      ],
    }),
  ],
};

/**
 * One field for finding something and asking the assistant. Typing only holds the words; Enter opens
 * WE's assistant with them in its field, not sent, so the person reads what they asked before it goes.
 */
const findOrAsk: SchemaNode = {
  type: 'Column',
  props: { px: INSET, pt: '250', pb: '100' },
  $localState: { findQuery: { type: 'string', initial: '' } },
  children: [
    {
      type: 'we-input',
      props: {
        placeholder: 'Find or ask',
        value: { $: 'local.findQuery' },
        onInput: { $setLocal: 'findQuery', value: { $: 'event.detail' } },
        onKeyDown: {
          $if: {
            // An Enter still in an IME composition is the IME's, not an ask.
            condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing && trim(local.findQuery)" },
            then: [
              { $invoke: 'shell.openAssistantWith', args: [{ $: 'trim(local.findQuery)' }] },
              { $setLocal: 'findQuery', value: '' },
            ],
          },
        },
      },
      children: [
        { type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-faint', mr: '200' } },
        { type: 'we-icon', slot: 'end', props: { name: 'sparkle', color: 'text-faint', ml: '200' } },
      ],
    },
  ],
};

/** The Live tag a row carries while a call is running. */
const liveTag: SchemaNode = { type: 'we-badge', props: { tone: 'success', size: 'xs' }, children: [liveDot, 'Live'] };

/** The calls page, tagged Live while one is running. */
const callsRow = treeRow({
  value: 'group|calls',
  label: 'Calls',
  icon: 'phone',
  badge: { type: '$if', props: { condition: { $: 'count(modules.call.liveCalls)' }, then: liveTag } },
});

/** The space's canvas: lit on the canvas page whatever is chosen on it, a card or another canvas. */
const canvasRow = treeRow({ value: 'knowledge|root', label: 'Canvas', icon: 'graph' });

/**
 * The row the address lights. The old tree's answer, except that a card or a canvas chosen on the
 * canvas lights the Canvas row: this sidebar does not list them.
 */
const SELECTED = `[${SELECTED_EXPR}].map(s, startsWith(s, 'item|') || startsWith(s, 'canvas|') ? 'knowledge|root' : s)[0]`;

/**
 * The flows Work lists: every flow the space runs but the one its task states keep, which is the
 * space's own task board's. A member sees one once something is going through it; whoever runs the
 * space sees them all, so a new flow can be found before anything has moved.
 */
const WORK_FLOWS =
  'workflows.list.filter(f, !f.archived && f.name != vocabulary.taskFlow && (f.records > 0 || spaceSettings.canAdministerCurrentSpace))';

/** A flow's glyph: the kind of record it moves, as that kind is drawn everywhere else. */
const FLOW_ICON =
  "count(flow.entities) == 1 ? (recordTypes.displays[flow.entities[0]].icon ?? 'flow-arrow') : 'flow-arrow'";

const flowRows: SchemaNode = {
  type: '$each',
  props: { items: { $: WORK_FLOWS }, as: 'flow' },
  children: [
    treeRow({
      value: { $: "'workflow|' + flow.name" },
      label: { $: 'flow.label' },
      icon: { $: FLOW_ICON },
      // What is still going through it; nothing once everything has reached the end.
      badge: {
        type: '$if',
        props: { condition: { $: 'flow.running > 0' }, then: countPill('flow.running') },
      },
    }),
  ],
};

/**
 * Pressing a flow makes its board where the space has none: a press, never a mount, since it writes
 * into a space everybody shares, and only once the landmarks are read, so a board already there is
 * never made twice. Then the row goes to the flow's page as every row does.
 */
const FLOW_PRESSED = "startsWith(event.detail.value, 'workflow|')";
const PRESSED_FLOW = `find(workflows.list, { name: ${ROW_ID} })`;
const makeFlowBoard: SchemaProp = {
  $if: {
    condition: {
      $: `${FLOW_PRESSED} && ${LANDMARKS_LOADED} && !(${landmarkNamed(`'flow:' + ${ROW_ID}`)}) && count(${PRESSED_FLOW}.steps ?? []) > 0`,
    },
    then: { $invoke: 'ops.core.makeSpaceBoard', args: [{ $: flowBoardArgs(PRESSED_FLOW) }] },
  },
};

/** Work's +: the Add a view sheet, for whoever runs the space and where the template has places for views. */
const ADD_VIEW = 'spaceSettings.canAdministerCurrentSpace && count(spaceSettings.viewSlots) > 0';
const addView: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: ADD_VIEW },
    then: {
      type: 'we-tooltip',
      props: { content: 'Add a view', placement: 'top' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'xs',
            variant: 'ghost',
            square: true,
            label: 'Add a view',
            onClick: { $setLocal: 'addingView', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'plus' } }],
        },
      ],
    },
  },
};

/** The latest calls, a row each: who is in a running one, or when an ended one was. */
const RECENT_CALLS = 'slice(local.calls, 0, 3)';
const recentCallRows: SchemaNode = {
  type: '$each',
  props: { items: { $: RECENT_CALLS }, as: 'call' },
  children: [
    treeRow({
      value: { $: "'call|' + call.id" },
      label: { $: `call.title ? call.title : (${LIVE} ? ${LIVE}.label : 'Call')` },
      icon: { $: `${LIVE} ? 'phone-call' : 'phone'` },
      badge: {
        type: '$if',
        props: {
          condition: { $: LIVE },
          then: callPeople,
          else: {
            type: 'we-timestamp',
            props: {
              value: { $: 'call.createdAt' },
              relative: true,
              relativeStyle: 'narrow',
              color: 'text-faint',
              fontSize: '100',
            },
          },
        },
      },
    }),
  ],
};

/**
 * One section: a quiet heading, an action at its end where it has one, over a tree of its rows.
 * Every section shares the one choice and the one way of pressing and dragging a row.
 */
const section = (rows: SchemaNode[], heading?: { title: string; action?: SchemaNode }): SchemaNode => ({
  type: 'Column',
  props: { gap: '0' },
  children: [
    ...(heading
      ? [
          {
            type: 'Row',
            props: { gap: 'tight', ay: 'center', pt: '100', pb: '150', px: '250' },
            children: [
              { type: 'we-text', props: { variant: 'overline', flex: '1' }, children: [heading.title] },
              ...(heading.action ? [heading.action] : []),
            ],
          } as SchemaNode,
        ]
      : []),
    {
      type: 'we-tree',
      props: {
        label: heading?.title ?? 'This space',
        selected: { $: SELECTED },
        presence: { $: 'modules.live.peopleAt' },
        onSelectedChange: { $invoke: 'modules.live.setWhere', args: [{ $: 'event.detail.value' }] },
        onSelect: [makeFlowBoard, ...(onSelect as SchemaProp[])],
        onRowDrag,
        caret: 'end',
        lead: TREE_LEAD,
      },
      children: rows,
    },
  ],
});

/** The call this agent is in, a call running without it, or none. */
const MINE = 'find(modules.call.liveCalls, { mine: true })';
const RUNNING = 'first(modules.call.liveCalls)';

/**
 * The foot: the one thing the sidebar invites. In a call, where you are and Leave; with a call
 * running, a card for it with who is there and Join; otherwise Start a call.
 */
const callFoot: SchemaNode = {
  type: 'Column',
  props: { pt: '250', px: INSET, pb: INSET, borderTop: '1px solid border' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: MINE },
        then: {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            liveDot,
            {
              type: 'we-text',
              props: { fontSize: '200', flex: '1', truncate: true },
              children: [{ $: `'You’re in ' + ${MINE}.label` }],
            },
            {
              type: 'we-button',
              props: { size: 'sm', variant: 'soft', tone: 'danger', onClick: { $invoke: 'modules.call.leave' } },
              children: [{ type: 'we-icon', props: { name: 'sign-out' } }, 'Leave'],
            },
          ],
        },
        else: {
          type: '$if',
          props: {
            condition: { $: RUNNING },
            then: {
              type: 'Column',
              props: {
                gap: 'related',
                p: '300',
                r: 'surface',
                bg: 'surface',
                border: '1px solid success',
                shadow: 'glow',
              },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center' },
                  children: [
                    liveDot,
                    {
                      type: 'we-text',
                      props: { fontSize: '200', fontWeight: 'semibold', flex: '1', truncate: true },
                      children: ['A call is on'],
                    },
                  ],
                },
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center' },
                  children: [
                    {
                      type: 'AvatarStack',
                      props: {
                        avatars: { $: `${RUNNING}.faces.map(f, { image: f.image, hash: f.hash })` },
                        max: 3,
                        size: 'xs',
                      },
                    },
                    {
                      type: 'we-text',
                      props: { fontSize: '100', color: 'text-muted', flex: '1', truncate: true },
                      children: [{ $: `${RUNNING}.label` }],
                    },
                    {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'solid',
                        onClick: { $invoke: 'modules.call.joinCall', args: [{ $: `${RUNNING}.id` }] },
                      },
                      children: ['Join'],
                    },
                  ],
                },
              ],
            },
            else: {
              type: '$if',
              props: {
                condition: { $: 'modules.call.canCall' },
                then: {
                  type: 'we-button',
                  props: { variant: 'solid', width: '100%', onClick: { $invoke: 'modules.call.startCall' } },
                  children: [{ type: 'we-icon', props: { name: 'phone' } }, 'Start a call'],
                },
              },
            },
          },
        },
      },
    },
  ],
};

/** The sidebar, as the space template's left lane holds it: the lane paints the chrome behind it. */
export const sidebar: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    // The rows the old tree folded are kept under its key, so a call row opened there stays open here.
    openRows: { type: 'array', initial: [], persist: 'coasys.tree.open' },
    addingView: { type: 'boolean', initial: false },
  },
  $queries: { calls: LATEST_CALLS, typeStyles: KIND_STYLES_QUERY, ...landmarksQuery() },
  children: [
    { type: 'Column', props: { px: INSET, pt: INSET }, children: [spaceCard] },
    findOrAsk,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', pt: '150', px: '200', pb: 'item', gap: '350' },
      children: [
        section([feedRow, callsRow, canvasRow]),
        section([flowRows, placedViewList], { title: 'Work', action: addView }),
        {
          type: '$if',
          props: { condition: { $: 'count(local.calls)' }, then: section([recentCallRows], { title: 'Recent calls' }) },
        },
      ],
    },
    callFoot,
    addViewSheet({ open: 'addingView', to: 'Work' }),
  ],
};
