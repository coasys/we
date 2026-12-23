import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  addViewSheet,
  contentLevels,
  contentQueries,
  contentRoots,
  type ContentTreeOptions,
  COVER_CARD_COMPACT_PICTURE,
  COVER_CARD_COMPACT_RING,
  coverCard,
  KIND_STYLES_QUERY,
  peopleTooltip,
  TREE_LEAD,
  treeRow,
} from '@we/template-kit';

import { inspect, SELECTED_EXPR } from '../../coasys/space/paths.ts';
import {
  LATEST_CALLS,
  LIVE,
  onRowDrag,
  onSelect,
  PLACED_VIEWS,
  PLACED_ZONE,
  placeDropped,
  VIEW_GROUP,
  viewPair,
} from '../../coasys/space/tree.ts';

/**
 * The Coasys space's sidebar, as the redesign has it: the space's card, one field to find or ask,
 * the places every space has (the Feed, its canvas, its content as a tree), the latest calls with
 * Start a call under them, the views the space has placed (a kit places its own as it is set up; +
 * adds more), and at the foot a call that is on. Flows and kits are configuration, found in WE's space panel.
 *
 * What the old tree also held has moved out. The space's Social DNA and its look are configuration,
 * and live in WE's space panel, which the DNA button on the card opens; the people are a line on the card; a call's
 * transcript and canvas are switches in the call's own bar; the canvas's cards are the canvas's.
 *
 * Every row is the old tree's kind of row, so pressing one, dragging one out into a panel and the row
 * the address lights all work as they did (`onSelect`, `onRowDrag`, `SELECTED_EXPR`): a placed view
 * is a `placed|<slot>|<view>` row.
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

/**
 * Who else is here now. Presence may list the viewer among the peers, and "3 here now" is said to
 * them, about the others, as the space's other strips of faces count (`peopleAtPath`).
 */
const HERE = 'count((presence.online ?? []).filter(p, !(p.did in identity.ownDids)))';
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
      // Somebody is here: another member, or the viewer in a space only they have joined.
      props: { condition: { $: `${HERE} > 0 || ${MEMBERS} <= 1` }, then: hereDot },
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
        coverTool('Space settings', 'dna', {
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

/**
 * A count at a row's end: how many there are, quiet, or in the accent where they wait on the viewer
 * (`accent`, always or while an expression holds). Nothing while there is nothing to count. A quiet
 * count is a step up from the row it ends, whichever row that is: the raised surface.
 */
const rowCount = (expr: string, accent: boolean | string = false): SchemaNode => {
  const count = (lit: boolean): SchemaNode => ({
    type: 'we-badge',
    props: { variant: 'soft', size: 'xs', ...(lit ? { tone: 'accent' } : { bg: 'surface-raised' }) },
    children: [{ $: expr }],
  });
  return {
    type: '$if',
    props: {
      condition: { $: `(${expr}) > 0` },
      then:
        typeof accent === 'boolean'
          ? count(accent)
          : { type: '$if', props: { condition: { $: accent }, then: count(true), else: count(false) } },
    },
  };
};

/** The space's own collection, which the Feed draws. */
const ROOT = `${SPACE}.root`;

/**
 * What came to the Feed since the viewer last looked: the space collection's own things (a message,
 * a post, a call) that somebody else put there after the viewer's marker on it. Never opened, all of
 * them. Its replies are a thread's, and not counted here.
 */
const FEED_ITEMS = {
  entity: 'CollectionBlock',
  scope: { anchor: 'CollectionBlock', via: 'children', anchorId: { $: ROOT } },
  order: { createdAt: 'desc' },
  limit: 50,
  select: ['createdAt'],
  when: { $: `weApp.spaces.firstScreenOpen && ${ROOT}` },
};
const FEED_MARK = `find(identity.readMarkers, { nodeId: ${ROOT} }).lastReadAt`;
const FEED_UNREAD = `count(local.feedItems.filter(i, !(i.author in identity.ownDids) && (!${FEED_MARK} || i.createdAt > ${FEED_MARK})))`;

/** The Feed, with how much is new in it. */
const feedRow = treeRow({
  value: { $: `'channel|' + ${ROOT}` },
  label: 'Feed',
  icon: 'chat-circle-dots',
  badge: rowCount(FEED_UNREAD, true),
});

/** Pressing the Feed is reading it: its count goes, as a channel's dot does when it is opened. */
const FEED_PRESSED = `event.detail.value == 'channel|' + ${ROOT}`;
const markFeedRead: SchemaProp = {
  $if: { condition: { $: FEED_PRESSED }, then: { $invoke: 'identity.markRead', args: [{ $: ROOT }] } },
};

/** The faces of who is in a call, lettered and overlapping, the chrome between them. */
const faces = (list: string): SchemaNode => ({
  type: 'AvatarStack',
  props: {
    avatars: { $: `${list}.map(f, { image: f.image, hash: f.hash, initials: f.initials })` },
    max: 3,
    size: 'xs',
    edge: 'var(--we-role-chrome)',
  },
});

/** The space's canvas: lit on the canvas page whatever is chosen on it, a card or another canvas. */
const canvasRow = treeRow({ value: 'knowledge|root', label: 'Canvas', icon: 'graph' });

/**
 * The space's content, nested as it hangs together (the space panel's Content tree, kept in reach): a
 * row opens the record in the inspector, beside whatever page is on screen; the canvas, when it is that
 * page, picks its card out too, as it does for any record the address names. It has no page of its own, so a
 * press folds it open and shut (`group|`, which `onSelect` toggles and, for a group with no page, goes
 * nowhere). The roots come a few at a time, so a busy space does not push Work out of sight.
 */
const CONTENT: ContentTreeOptions = {
  space: SPACE,
  open: 'openRows',
  meta: false,
  value: (r) => `'content|' + ${r}.__subjectClass + '|' + ${r}.id`,
};
const CONTENT_ROW = 'group|content';
/** The row under the content that brings ten more of it. */
const CONTENT_MORE = 'more|content';
const CONTENT_PRESSED = "startsWith(event.detail.value, 'content|')";
const CONTENT_PART = (i: number) => `split(event.detail.value, '|')[${i}]`;
const openContent: SchemaProp = {
  $if: { condition: { $: CONTENT_PRESSED }, then: inspect(CONTENT_PART(2), { $: CONTENT_PART(1) }) },
};
const showMoreContent: SchemaProp = {
  $if: {
    condition: { $: `event.detail.value == '${CONTENT_MORE}'` },
    then: { $setLocal: 'contentShown', value: { $: 'local.contentShown + 10' } },
  },
};
const CONTENT_ROOTS = contentRoots(CONTENT);
const contentRow = treeRow({
  value: CONTENT_ROW,
  label: 'Content',
  icon: 'tree-structure',
  open: { $: `'${CONTENT_ROW}' in local.openRows` },
  // Opens on a space with nothing in it yet too, to say so: a row that did nothing read as broken.
  expandable: true,
  onOpenChange: { $toggleLocalIn: 'openRows', value: CONTENT_ROW },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `count(${CONTENT_ROOTS}) == 0` },
        then: treeRow({
          nested: true,
          heading: true,
          value: 'empty|content',
          label: 'Nothing made here yet.',
        }),
      },
    },
    {
      type: '$each',
      props: { items: { $: `slice(${CONTENT_ROOTS}, 0, local.contentShown)` }, as: 'r' },
      children: [contentLevels(CONTENT, 'r', true)],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${CONTENT_ROOTS}) > local.contentShown` },
        then: treeRow({
          nested: true,
          value: CONTENT_MORE,
          label: { $: `'Show ' + min(count(${CONTENT_ROOTS}) - local.contentShown, 10) + ' more'` },
          icon: 'dots-three',
        }),
      },
    },
  ],
});

/**
 * The row the address lights. The old tree's answer, except that a card or a canvas chosen on the
 * canvas lights the Canvas row: this sidebar does not list them.
 */
const SELECTED = `[${SELECTED_EXPR}].map(s, startsWith(s, 'item|') || startsWith(s, 'canvas|') ? 'knowledge|root' : s)[0]`;

/**
 * A flow's row is named for what moves through it, as many of them ("Topics", "Action items"): the
 * flow is how they move, and the row opens on them. A flow any record may go through keeps its name.
 * The flow's page is headed the same way, so the row and the page it opens say the same thing.
 */
export const flowLabel = (flow: string): string =>
  `count(${flow}.entities) == 1 && recordTypes.displays[${flow}.entities[0]] ? recordTypes.displays[${flow}.entities[0]].plural : ${flow}.label`;
/** Views' +: the Add a view sheet, for whoever runs the space and where the template has places for views. */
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
            width: 'var(--we-size-550)',
            height: 'var(--we-size-550)',
            label: 'Add a view',
            onClick: { $setLocal: 'addingView', value: true },
          },
          children: [{ type: 'we-icon', props: { name: 'plus' } }],
        },
      ],
    },
  },
};

/**
 * The views the space placed, in its order: the first few, then the rest on asking. Whoever runs the
 * space drags a row to move it, so the first few are the ones it chose, and takes one out from its
 * menu. Nothing is pinned: every placed view is in the list, the order says which come first.
 */
const VIEWS_FIRST = 5;
const VIEWS_MORE = 'more|views';
const SHOWN_VIEWS = `slice(${PLACED_VIEWS}, 0, local.viewsShown)`;
const PAIR = viewPair('entry');
const viewMenu: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'spaceSettings.canAdministerCurrentSpace' },
    then: {
      type: 'DropdownMenu',
      props: {
        triggerIcon: 'dots-three',
        triggerTitle: 'More',
        triggerVariant: 'ghost',
        size: 'xs',
        itemSize: 'sm',
        placement: 'bottom-end',
        items: { $: "[{ id: 'remove', label: 'Remove from Views', icon: 'minus-circle' }]" },
        onSelect: {
          $invoke: 'ops.core.removePlacedView',
          args: [{ $: `{ space: spaceSettings.currentSpace.id, view: ${PAIR} }` }],
        },
      },
    },
  },
};
const placedRow = (grab: boolean): SchemaNode =>
  treeRow({
    value: { $: `'placed|' + ${PAIR}` },
    label: { $: 'entry.option.name' },
    icon: { $: 'entry.option.icon' },
    ...(grab ? { grab: true } : {}),
    badge: viewMenu,
  });
const viewRows = (drag: boolean): SchemaNode => ({
  type: '$each',
  props: { items: { $: SHOWN_VIEWS }, as: 'entry' },
  children: [
    drag
      ? {
          type: 'div',
          // A native box: `we-sortable` reads `data-we-id` from the DOM. Not a tab stop of its own: the tree's rows are.
          props: { 'data-we-id': { $: PAIR }, tabindex: -1, style: { width: '100%' } },
          children: [placedRow(true)],
        }
      : placedRow(false),
  ],
});
const viewList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'spaceSettings.canAdministerCurrentSpace' },
    then: {
      type: 'we-sortable',
      // The hidden ones come after the shown, so a drop among the shown lands at the same index in the whole list.
      props: { zone: PLACED_ZONE, group: VIEW_GROUP, minHeight: '1.5rem', onMoved: placeDropped },
      children: [viewRows(true)],
    },
    else: viewRows(false),
  },
};
const moreViews: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${PLACED_VIEWS}) > local.viewsShown` },
    then: treeRow({
      value: VIEWS_MORE,
      label: { $: `'Show ' + (count(${PLACED_VIEWS}) - local.viewsShown) + ' more'` },
      icon: 'dots-three',
      dim: true,
    }),
  },
};
const showMoreViews: SchemaProp = {
  $if: {
    condition: { $: `event.detail.value == '${VIEWS_MORE}'` },
    then: { $setLocal: 'viewsShown', value: { $: `count(${PLACED_VIEWS})` } },
  },
};

/**
 * Who is in a running call, on its row: their faces, lettered, and on hover everyone in it with a
 * name. Whether or not the viewer is in it: it answers "who is there", which matters most before joining.
 */
const livePeople: SchemaNode = peopleTooltip({
  items: { $: `${LIVE}.faces` },
  as: 'person',
  image: { $: 'person.image' },
  hash: { $: 'person.hash' },
  name: { $: 'person.initials' },
  placement: 'right',
  children: [faces(`${LIVE}.faces`)],
});

/** The latest calls, a row each: who is in a running one, or when an ended one was. */
const RECENT_CALLS = 'slice(local.calls, 0, 5)';

/** Every call, in the Feed with only its calls showing, where they can be read back either way round. */
const allCalls: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(local.calls) > 5' },
    then: {
      type: 'we-button',
      props: {
        variant: 'ghost',
        size: 'sm',
        ml: '250',
        onClick: {
          $invoke: 'navigation.navigate',
          args: [{ $: 'navigation.spacePath' }, { query: { show: 'calls' } }],
        },
      },
      children: ['Show all'],
    },
  },
};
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
          then: livePeople,
          else: {
            type: 'we-timestamp',
            props: { value: { $: 'call.createdAt' }, glance: true, color: 'text-faint', fontSize: '100' },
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
            // A head with an action keeps the action's room (its 22px and the head's 4px and 6px), so the
            // rows under it hold still as it comes and goes.
            props: {
              gap: 'tight',
              ay: 'center',
              pt: '100',
              pb: '150',
              px: '250',
              ...(heading.action ? { minHeight: 'var(--we-size-800)' } : {}),
            },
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
        onSelect: [markFeedRead, showMoreContent, showMoreViews, openContent, ...(onSelect as SchemaProp[])],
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
/** The running call's record, among the latest calls: what it is called and when it began. */
const RUNNING_RECORD = `find(local.calls, { id: ${RUNNING}.recordId })`;

/** A call that is on, as a still mark: the success dot, haloed. Beside words, where motion would pull the eye. */
const onDot: SchemaNode = {
  type: 'Row',
  props: {
    width: '7px',
    height: '7px',
    r: 'full',
    bg: 'success',
    flexShrink: '0',
    ring: '0 0 0 3px success-soft, 0 0 10px success',
  },
};

/** The card for a call running without the viewer: what it is, how long it has gone on, who is in it, Join. */
const runningCard: SchemaNode = {
  type: 'Column',
  props: { gap: 'related', py: '250', px: 'item', r: 'surface', bg: 'surface', shadow: 'glow' },
  children: [
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', minWidth: '0' },
      children: [
        onDot,
        {
          type: 'we-text',
          props: { fontWeight: 'semibold', flex: '1', truncate: true },
          children: [{ $: `${RUNNING_RECORD}.title ? ${RUNNING_RECORD}.title : 'A call'` }],
        },
        {
          type: '$if',
          props: {
            condition: { $: `${RUNNING_RECORD}.createdAt` },
            then: {
              type: 'we-timestamp',
              props: {
                value: { $: `${RUNNING_RECORD}.createdAt` },
                elapsed: true,
                color: 'text-faint',
                fontSize: '100',
              },
            },
          },
        },
      ],
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center', minWidth: '0' },
      children: [
        faces(`${RUNNING}.faces`),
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
};

/** Whether a call can be started from here: one can be held, and none is on. */
const CAN_START = `modules.call.canCall && !${MINE} && !${RUNNING}`;

/** Calls' +, as Views has its own: starts a call. */
const addCall: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: CAN_START },
    then: {
      type: 'we-tooltip',
      props: { content: 'Start a call', placement: 'top' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'xs',
            variant: 'ghost',
            square: true,
            width: 'var(--we-size-550)',
            height: 'var(--we-size-550)',
            label: 'Start a call',
            onClick: { $invoke: 'modules.call.startCall' },
          },
          children: [{ type: 'we-icon', props: { name: 'plus' } }],
        },
      ],
    },
  },
};

/** A Calls section with no calls yet: Start a call, the one thing to do there, in the accent. */
const startCall: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(local.calls) == 0 && ${CAN_START}` },
    then: {
      type: 'Row',
      props: { px: '250', pt: '100' },
      children: [
        {
          type: 'we-button',
          props: { variant: 'solid', size: 'sm', onClick: { $invoke: 'modules.call.startCall' } },
          children: [{ type: 'we-icon', props: { name: 'phone' } }, 'Start a call'],
        },
      ],
    },
  },
};

/**
 * The foot, while a call is on: in it, where you are and Leave; with one running without you, a card
 * for it with who is there and Join. Nothing otherwise: a call is started from the Calls section.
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
            onDot,
            {
              type: 'we-text',
              props: { fontSize: '150', flex: '1', truncate: true },
              children: [
                'You’re in ',
                {
                  type: 'we-text',
                  props: { inline: true, fontWeight: 'semibold' },
                  children: [{ $: `find(local.calls, { id: ${MINE}.recordId }).title ?? ${MINE}.label` }],
                },
              ],
            },
            {
              type: 'we-button',
              props: { size: 'sm', variant: 'solid', tone: 'danger', onClick: { $invoke: 'modules.call.leave' } },
              children: [{ type: 'we-icon', props: { name: 'sign-out' } }, 'Leave'],
            },
          ],
        },
        else: {
          type: '$if',
          props: { condition: { $: RUNNING }, then: runningCard },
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
    contentShown: { type: 'number', initial: 8 },
    viewsShown: { type: 'number', initial: VIEWS_FIRST },
  },
  $queries: {
    calls: LATEST_CALLS,
    ...contentQueries(CONTENT),
    typeStyles: KIND_STYLES_QUERY,
    feedItems: FEED_ITEMS,
  },
  children: [
    { type: 'Column', props: { px: INSET, pt: INSET }, children: [spaceCard] },
    findOrAsk,
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto', pt: '150', px: '200', pb: 'item', gap: '350' },
      children: [
        section([feedRow, canvasRow, contentRow]),
        {
          type: '$if',
          // Always there where a call can be held, with Start a call for an empty one; a space with nobody
          // to call (a personal one) shows its calls only if it has any.
          props: {
            condition: { $: 'count(local.calls) > 0 || modules.call.canCall' },
            then: {
              type: 'Column',
              children: [section([recentCallRows], { title: 'Calls', action: addCall }), allCalls, startCall],
            },
          },
        },
        section([viewList, moreViews], { title: 'Views', action: addView }),
      ],
    },
    { type: '$if', props: { condition: { $: `${MINE} || ${RUNNING}` }, then: callFoot } },
    addViewSheet({ open: 'addingView', to: 'Views' }),
  ],
};
