import type { RouteSchema, SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  callSummaryCard,
  callSummaryLine,
  composerCard,
  composerTool,
  glanceCard,
  glanceRow,
  heldRecordForm,
  openRecordForm,
  PAINT_ROOM,
  PAINT_ROOM_OUTSET,
  recordFormLocals,
  RECORDS_WORD,
  signalDisplay,
  startCard,
} from '@we/template-kit';

import { viewBar } from '../../coasys/space/bar.ts';
import { callPath } from '../../coasys/space/paths.ts';

/**
 * The space's Feed, as the redesign draws it: what was said and decided here, newest first, under a
 * box to write in, with what needs you, the open topics and who is here beside it.
 *
 * A call is one card in it once it has ended — what it was read into, a line each, and the ways on to
 * its transcript and its page — rather than every line said in it, which would bury the messages
 * between calls. A message is a person's line with its reactions and replies. Where a day begins, the
 * day is named.
 *
 * Read with the page's own queries rather than through the Feed module's window: the cards need what
 * a call was read into, which the window does not carry.
 *
 * A space nobody has said anything in yet opens on Start here instead: what the space is for, three
 * ways to begin, and the box.
 *
 * What it cannot draw yet, because the space does not hold it: decisions (there is no decision record
 * yet, so a call's Decision lines and the Decisions filter are empty), a flow's moves as rows in the
 * stream (the host reads one record's moves at a time, not the space's latest), and a suggestion found
 * in one message (a pass records the conversation it read, not the line).
 */

/** The space's own collection: what its messages and calls are children of. */
const ROOT = 'spaceSettings.currentSpace.root';
const IN_ROOT = { anchor: 'CollectionBlock', via: 'children', anchorId: { $: ROOT } };

/** A person by DID, as the host knows them. */
const PERSON = (did: string) => `find(identity.profiles, { did: ${did} })`;
/** Whether a DID is one this agent speaks as. */
const IS_ME = (did: string) => `(${did}) in identity.ownDids`;

/**
 * Who the stream is narrowed to, from the chips: '' is everything. Kept in the address, as `?show=`,
 * so a link elsewhere (the sidebar's Show all under its calls) opens the Feed on one of them.
 */
const SHOW = "(navigation.params.show ?? '')";
/**
 * Which way round the stream is drawn: as a chat reads, newest at the bottom beside the box you write
 * in, or newest at the top (`?order=recent`), the way back through the calls.
 */
const RECENT_TOP = "navigation.params.order == 'recent'";

/*
  The stream: the messages and the calls, oldest first so the newest lands at the bottom, one list so
  the day dividers fall where they should. A call is drawn once it has said something; a message by
  its own record.
*/
const LINES = `local.feedLines.map(l, put(l, 'feedKind', 'line'))`;
const CALLS = `local.feedCalls.map(c, put(c, 'feedKind', 'call'))`;
const STREAM = `sortBy(${SHOW} == 'messages' ? ${LINES} : (${SHOW} == '' ? concat(${LINES}, ${CALLS}) : ${CALLS}), 'createdAt', ${RECENT_TOP} ? 'desc' : 'asc')`;

/** The records a call was read into, of one kind. */
const FOUND = (list: string, call: string) => `${list}.filter(r, r.extractedFrom == ${call}.id)`;
const TOPICS_OF = (call: string) => FOUND('local.feedTopics', call);
const ACTIONS_OF = (call: string) => FOUND('local.feedActions', call);

/** Where a record stands in a flow, and how that is drawn. */
const STATE = (flow: string, record: string) => `find(workflows.runs['${flow}'] ?? [], { record: ${record}.id }).state`;
const STEP_LABEL = (flow: string, state: string) =>
  `find(find(workflows.list, { name: '${flow}' }).steps ?? [], { name: ${state} }).label ?? ${state}`;
/** A topic's state as a colour: agreed is the success family, under way and parked the palette's. */
const TOPIC_TONE = (state: string) =>
  `${state} == 'resonant' ? 'green' : (${state} == 'discussing' ? 'cyan' : (${state} == 'parked' ? 'orange' : 'neutral'))`;

/** One chip of the filter row: the button variant the theme draws as a chip, pressed while it is the one on. */
const chip = (value: string, label: string): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'outline',
    label,
    pressed: { $: `${SHOW} == '${value}'` },
    onClick: { $invoke: 'navigation.setParam', args: ['show', value] },
  },
  children: [label],
});

const chips: SchemaNode = {
  type: 'Row',
  props: { /* pinned: the chips' own spacing, closer than a row of controls */ gap: '200', wrap: true },
  children: [
    chip('', 'Everything'),
    chip('messages', 'Messages'),
    chip('calls', 'Calls'),
    chip('decisions', 'Decisions'),
    chip('actions', 'Action items'),
    // The calls read back over time as often as forward, so they can be turned around.
    {
      type: '$if',
      props: {
        condition: { $: `${SHOW} == 'calls'` },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            ml: 'auto',
            label: 'Order',
            onClick: { $invoke: 'navigation.setParam', args: ['order', { $: `${RECENT_TOP} ? '' : 'recent'` }] },
          },
          children: [
            { type: 'we-icon', props: { name: { $: `${RECENT_TOP} ? 'sort-descending' : 'sort-ascending'` } } },
            { $: `${RECENT_TOP} ? 'Recent first' : 'Oldest first'` },
          ],
        },
      },
    },
  ],
};

/** The writer's own face. */
const myFace = (size: string): SchemaNode => ({
  type: 'we-avatar',
  props: {
    size,
    image: { $: 'identity.ownProfile.avatar' },
    initials: { $: 'identity.ownProfile.name' },
    hash: { $: 'identity.ownDid' },
    fill: 'vivid',
  },
});

/** Sends a line into the space, outside any call: the Feed module's write. */
const send: SchemaProp = { $invoke: 'modules.feed.sendToFeed', args: [{ $: 'event.text' }, { $: 'event.marks' }] };

const composer = (placeholder: SchemaProp, withMaking: boolean): SchemaNode =>
  composerCard({
    face: myFace('700'),
    placeholder,
    onSubmit: send,
    tools: [
      composerTool('paperclip', 'Attach a file'),
      composerTool('image', 'Add a picture'),
      ...(withMaking
        ? [
            composerTool('chats-circle', 'Raise a topic', openRecordForm({ entity: 'DiscussionTopic' })),
            composerTool('list-checks', 'Add an action item', openRecordForm({ entity: 'ActionItem' })),
          ]
        : []),
    ],
  });

/*
  ## A call, ended

  Its summary line: when it was and who was there, "you" last as a sentence says it.
*/
const PEOPLE_OF = (call: string) =>
  `${call}.participants.filter(d, !(${IS_ME('d')})).map(d, ${PERSON('d')}.name ?? 'Somebody')`;
const NAMES_OF = (call: string) => {
  const others = PEOPLE_OF(call);
  const all = `concat(${others}, count(${call}.participants.filter(d, ${IS_ME('d')})) ? ['you'] : [])`;
  return `count(${all}) > 1 ? join(slice(${all}, 0, -1), ', ') + ' and ' + last(${all}) : join(${all}, '')`;
};

const callCard = (call: string): SchemaNode => {
  const topics = TOPICS_OF(call);
  const actions = ACTIONS_OF(call);
  const showTopics = `${SHOW} == '' || ${SHOW} == 'calls'`;
  const showActions = `${SHOW} == '' || ${SHOW} == 'calls' || ${SHOW} == 'actions'`;
  return callSummaryCard({
    title: { $: `${call}.title ? ${call}.title : 'Call'` },
    detail: {
      type: 'we-text',
      props: { inline: true, fontSize: '100', color: 'text-faint' },
      children: [
        {
          type: 'we-timestamp',
          props: { value: { $: `${call}.createdAt` }, relative: true, relativeStyle: 'narrow' },
        },
        { $: `count(${call}.participants) ? ' · ' + (${NAMES_OF(call)}) : ''` },
      ],
    },
    faces: {
      $: `${call}.participants.map(d, { image: ${PERSON('d')}.avatar, hash: d, initials: ${PERSON('d')}.name })`,
    },
    hasLines: { $: `count(${topics}) + count(${actions}) > 0` },
    lines: [
      {
        type: '$if',
        props: {
          condition: { $: showTopics },
          then: {
            type: '$each',
            props: { items: { $: topics }, as: 'topic' },
            children: callSummaryLine({
              tag: 'Topic',
              tone: 'cyan',
              text: { $: 'topic.title' },
              end: {
                type: '$if',
                props: {
                  condition: { $: STATE('ConversationTopic', 'topic') },
                  then: {
                    type: 'we-badge',
                    props: {
                      size: 'sm',
                      variant: 'soft',
                      tone: { $: TOPIC_TONE(STATE('ConversationTopic', 'topic')) },
                    },
                    children: [{ $: STEP_LABEL('ConversationTopic', STATE('ConversationTopic', 'topic')) }],
                  },
                },
              },
            }),
          },
        },
      },
      {
        type: '$if',
        props: {
          condition: { $: showActions },
          then: {
            type: '$each',
            props: { items: { $: actions }, as: 'action' },
            children: callSummaryLine({
              tag: 'Action',
              tone: 'orange',
              lead: { $: "action.owner ? (action.owner == identity.ownProfile.name ? 'You' : action.owner) : ''" },
              text: { $: 'action.title' },
            }),
          },
        },
      },
    ],
    actions: [
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'outline',
          label: 'Transcript',
          onClick: {
            $invoke: 'navigation.navigate',
            args: [{ $: `${callPath(`${call}.id`)} + '&panes=transcript'` }],
          },
        },
        children: [{ type: 'we-icon', props: { name: 'file-text' } }, 'Transcript'],
      },
      {
        type: 'we-button',
        props: {
          size: 'sm',
          variant: 'outline',
          label: 'Open call',
          onClick: { $invoke: 'navigation.navigate', args: [{ $: callPath(`${call}.id`) }] },
        },
        children: [{ type: 'we-icon', props: { name: 'arrow-square-out' } }, 'Open call'],
      },
    ],
    // What a pass read out of it that nobody has kept yet: the transcribe module's, by call.
    end: {
      type: '$if',
      props: {
        condition: { $: `count(modules.transcribe.proposalsFor[${call}.id] ?? [])` },
        then: {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'soft',
            label: 'Review suggestions',
            onClick: {
              $invoke: 'navigation.navigate',
              args: [{ $: `${callPath(`${call}.id`)} + '&panes=interpretation'` }],
            },
          },
          children: [
            { type: 'we-icon', props: { name: 'sparkle' } },
            {
              $: `count(modules.transcribe.proposalsFor[${call}.id]) + ' ' + plural(count(modules.transcribe.proposalsFor[${call}.id]), 'suggestion', 'suggestions') + ' to review'`,
            },
          ],
        },
      },
    },
  });
};

/*
  ## A message

  The person, when they wrote it — how long ago today, the day and the time before — what they said,
  and under it the reactions and how many have answered.
*/
const REPLIES = (line: string) => `(${line}.thread ?? []).filter(r, r.mode != 'feed')`;

const messageRow = (line: string): SchemaNode => ({
  type: '$agent',
  props: { did: { $: `${line}.author` }, as: 'writer' },
  children: [
    {
      type: 'Row',
      props: { /* pinned: face to words */ gap: '300', px: '100', py: '100' },
      children: [
        {
          type: 'we-avatar',
          props: {
            size: '900',
            image: { $: 'writer.avatar' },
            initials: { $: 'writer.name' },
            hash: { $: 'writer.did' },
            fill: 'vivid',
          },
        },
        {
          type: 'Column',
          props: { flex: '1', minWidth: '0' },
          children: [
            {
              type: 'Row',
              props: { /* pinned: name to time */ gap: '200', ay: 'baseline' },
              children: [
                {
                  type: 'we-text',
                  props: { fontWeight: 'semibold', truncate: true },
                  children: [{ $: 'writer.name' }],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: `dayOf({ at: ${line}.createdAt }) == today()` },
                    then: {
                      type: 'we-timestamp',
                      props: {
                        value: { $: `${line}.createdAt` },
                        relative: true,
                        relativeStyle: 'narrow',
                        fontSize: '100',
                        color: 'text-faint',
                      },
                    },
                    else: {
                      type: 'we-text',
                      props: { fontSize: '100', color: 'text-faint' },
                      children: [
                        {
                          type: 'we-timestamp',
                          props: { value: { $: `${line}.createdAt` }, dayLabel: true },
                        },
                        ' ',
                        {
                          type: 'we-timestamp',
                          props: { value: { $: `${line}.createdAt` }, hour: '2-digit', minute: '2-digit' },
                        },
                      ],
                    },
                  },
                },
              ],
            },
            { type: 'we-text', props: { mt: '50' }, children: [{ $: `${line}.text` }] },
            {
              type: 'Row',
              props: { gap: '150', ay: 'center', mt: '200', wrap: true },
              children: [
                signalDisplay({ record: line, mode: 'compact', size: 'sm', inline: true }),
                {
                  type: '$if',
                  props: {
                    condition: { $: `count(${REPLIES(line)})` },
                    then: {
                      type: 'we-button',
                      props: { size: 'xs', variant: 'outline', label: 'Replies' },
                      children: [
                        { type: 'we-icon', props: { name: 'chat-circle' } },
                        {
                          $: `count(${REPLIES(line)}) + ' ' + plural(count(${REPLIES(line)}), 'reply', 'replies')`,
                        },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
});

/**
 * Where a day begins, named — "Yesterday", "Today" — across a rule: wherever the day changes from the
 * row above, and above the first row unless it is today's.
 */
const dayDivider = (row: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: {
      $: `dayOf({ at: ${row}.createdAt }) != (prev ? dayOf({ at: prev.createdAt }) : today())`,
    },
    then: {
      type: 'Row',
      props: { /* pinned: the day's name off its rules */ gap: '300', ay: 'center' },
      children: [
        { type: 'Row', props: { flex: '1', borderTop: '1px solid border' } },
        {
          type: 'we-timestamp',
          props: { value: { $: `${row}.createdAt` }, dayLabel: true, fontSize: '100', color: 'text-faint' },
        },
        { type: 'Row', props: { flex: '1', borderTop: '1px solid border' } },
      ],
    },
  },
});

const streamRows: SchemaNode = {
  type: 'Column',
  props: { gap: '350', minWidth: '0' },
  children: [
    {
      type: '$each',
      props: { items: { $: STREAM }, as: 'row' },
      children: [
        dayDivider('row'),
        {
          type: '$if',
          props: { condition: { $: "row.feedKind == 'call'" }, then: callCard('row'), else: messageRow('row') },
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `${SHOW} == 'decisions'` },
        then: {
          type: 'we-text',
          props: { color: 'text-faint', fontSize: '150' },
          children: [{ $: `'Decisions are not kept as ' + lower(${RECORDS_WORD}) + ' yet, so none are listed here.'` }],
        },
      },
    },
  ],
};

/*
  The stream reads as a chat: the chips stay at the top, the box to write in at the bottom, and the
  rows scroll between them, held at the newest end so what arrives comes in above the box and pushes
  the older rows up. Turned round (newest at the top) it holds still instead.
*/
const stream: SchemaNode = {
  type: 'Column',
  props: { gap: '350', minWidth: '0', minHeight: '0', height: '100%' },
  children: [
    chips,
    {
      type: 'we-scroll-area',
      props: {
        flex: '1',
        minHeight: '0',
        // Its rows line up with the chips and the box: the paint room is handed back into the gutters
        // either side, which are empty. Not up or down, where the chips and the box are.
        mx: PAINT_ROOM_OUTSET,
        pin: { $: `${RECENT_TOP} ? '' : 'end'` },
        // A quiet stream rests on the box, not at the top with a gap beneath it.
        settle: 'end',
        jump: { $: `${RECENT_TOP} ? 'start' : 'end'` },
      },
      children: [streamRows],
    },
    composer({ $: "'Write to ' + spaceSettings.currentSpace.name + '…'" }, true),
  ],
};

/*
  ## Beside it

  What needs you: the suggestions waiting on somebody, and the action items that are yours and not
  done. The open topics: the ones not yet agreed, under way first. Who is here now, and the call each
  is in.
*/
const MINE = `local.feedAssigned.filter(i, ${IS_ME('i.agent')}).map(i, find(local.feedActions, { id: i.node })).filter(a, a && ${STATE('Delivery', 'a')} != 'done')`;
const WAITING = 'count(modules.transcribe.pendingIds ?? [])';
const NEEDS = `${WAITING} + count(${MINE})`;
const LATEST_CALL = 'first(local.feedCalls)';

const countBadge = (expr: string, tone?: string): SchemaNode => ({
  type: 'we-badge',
  props: { size: 'xs', variant: 'soft', ...(tone ? { tone } : {}) },
  children: [{ $: expr }],
});

const needsYou = glanceCard({
  title: 'Needs you',
  lit: `${NEEDS} > 0`,
  end: countBadge(NEEDS, 'accent'),
  rows: [
    {
      type: '$if',
      props: {
        condition: { $: WAITING },
        then: glanceRow({
          lead: { type: 'we-icon-tile', props: { name: 'sparkle', tone: 'accent', size: 'md' } },
          title: { $: `${WAITING} + ' ' + plural(${WAITING}, 'suggestion', 'suggestions')` },
          detail: { $: `${LATEST_CALL} ? 'from ' + ${LATEST_CALL}.title : ''` },
          end: {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'outline',
              label: 'Review',
              onClick: {
                $invoke: 'navigation.navigate',
                args: [{ $: `${callPath(`${LATEST_CALL}.id`)} + '&panes=interpretation'` }],
              },
            },
            children: ['Review'],
          },
        }),
      },
    },
    {
      type: '$each',
      props: { items: { $: MINE }, as: 'mine' },
      children: [
        glanceRow({
          lead: { type: 'we-icon-tile', props: { name: 'list-checks', tone: 'orange', size: 'md' } },
          title: { $: 'mine.title' },
          detail: 'Yours',
        }),
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `${NEEDS} == 0` },
        then: glanceRow({ title: 'Nothing waiting on you' }),
      },
    },
  ],
});

/** The topics not yet agreed: under way first, then raised, then parked; the newest first within each. */
const OPEN_TOPICS = (state: string) => `local.feedTopics.filter(t, ${STATE('ConversationTopic', 't')} == '${state}')`;
const openTopicList = `slice(concat(${OPEN_TOPICS('discussing')}, ${OPEN_TOPICS('raised')}, ${OPEN_TOPICS('parked')}), 0, 3)`;

const openTopics = glanceCard({
  title: 'Open topics',
  end: {
    type: 'we-button',
    props: {
      variant: 'bare',
      size: 'xs',
      color: 'accent-text',
      fontWeight: 'semibold',
      label: 'All topics',
      onClick: {
        $invoke: 'navigation.navigate',
        args: [{ $: "navigation.spacePath + '/workflows'" }, { $: "{ query: { flow: 'ConversationTopic' } }" }],
      },
    },
    children: ['All topics'],
  },
  rows: [
    {
      type: '$each',
      props: { items: { $: openTopicList }, as: 'topic' },
      children: [
        glanceRow({
          title: { $: 'topic.title' },
          end: {
            type: 'we-badge',
            props: {
              size: 'sm',
              variant: 'soft',
              tone: { $: TOPIC_TONE(STATE('ConversationTopic', 'topic')) },
            },
            children: [{ $: STEP_LABEL('ConversationTopic', STATE('ConversationTopic', 'topic')) }],
          },
        }),
      ],
    },
    {
      type: '$if',
      props: { condition: { $: `!count(${openTopicList})` }, then: glanceRow({ title: 'Every topic is agreed' }) },
    },
  ],
});

/**
 * The call a person is in, among the calls running here. Its `label` is who is in it; what it is called
 * is on its record, among the Feed's calls.
 */
const CALL_OF = (did: string) => `first((modules.call.liveCalls ?? []).filter(c, ${did} in c.peers))`;

/** The people here now but this one. */
const OTHERS_HERE = `(presence.online ?? []).filter(p, !(${IS_ME('p.did')}))`;

/** A face with the dot that says they are here, on its corner, ringed in the card's colour. */
const hereFace: SchemaNode = {
  type: 'Row',
  props: { position: 'relative', flexShrink: '0' },
  children: [
    {
      type: 'we-avatar',
      props: {
        size: '700',
        image: { $: 'here.avatar' },
        initials: { $: 'here.name' },
        hash: { $: 'here.did' },
        fill: 'vivid',
      },
    },
    {
      type: 'Column',
      props: {
        position: 'absolute',
        right: '0',
        bottom: '0',
        width: '9px',
        height: '9px',
        r: 'pill',
        bg: 'success',
        ring: '0 0 0 2px var(--we-role-surface)',
        pointerEvents: 'none',
      },
    },
  ],
};

const hereNow = glanceCard({
  title: 'Here now',
  end: { type: 'we-text', props: { fontSize: '100', color: 'text-faint' }, children: [{ $: `count(${OTHERS_HERE})` }] },
  rows: [
    {
      type: '$each',
      props: { items: { $: OTHERS_HERE }, as: 'here' },
      children: [
        glanceRow({
          lead: hereFace,
          title: { $: 'here.name' },
          end: {
            type: '$if',
            props: {
              condition: { $: CALL_OF('here.did') },
              then: {
                type: 'we-text',
                props: { fontSize: '100', color: 'text-faint', truncate: true },
                children: [
                  {
                    $: `'In ' + (find(local.feedCalls, { id: ${CALL_OF('here.did')}.recordId }).title ?? ${CALL_OF('here.did')}.label)`,
                  },
                ],
              },
            },
          },
        }),
      ],
    },
    {
      type: '$if',
      props: { condition: { $: `!count(${OTHERS_HERE})` }, then: glanceRow({ title: 'Just you' }) },
    },
  ],
});

// Its own scroll beside the stream's, so a long list of topics never moves the box to write in.
const aside: SchemaNode = {
  type: 'we-scroll-area',
  // The room handed back on every side, so its cards line up with the stream's: the gutters beside it
  // and the page's margin above and below are empty (see the grid's padding).
  props: { height: '100%', minHeight: '0', m: PAINT_ROOM_OUTSET },
  children: [{ type: 'Column', props: { gap: '350', minWidth: '0' }, children: [needsYou, openTopics, hereNow] }],
};

/*
  ## Start here

  A space with nothing said in it and no call held: what it is for, three ways to begin, and the box.
*/
const startHere: SchemaNode = {
  type: 'Column',
  props: { gap: '350', minWidth: '0' },
  children: [
    { type: 'we-text', props: { variant: 'overline' }, children: ['Start here'] },
    {
      type: 'we-text',
      props: { tag: 'h1', variant: 'heading', fontSize: '700' },
      children: [{ $: "'Welcome to ' + spaceSettings.currentSpace.name" }],
    },
    {
      type: 'we-text',
      props: { fontSize: '300', color: 'text-muted', maxWidth: '560px' },
      children: [
        'Talk here and on calls. What you decide and who does what is picked out for you, and lands in Topics and Action items.',
      ],
    },
    {
      type: 'Grid',
      props: { columns: 3, /* pinned: between the three ways to begin */ gap: '300', mt: '200' },
      children: [
        startCard({
          icon: 'phone-call',
          title: 'Start a call',
          body: 'It’s transcribed, and read into topics, decisions and actions.',
          onClick: { $invoke: 'modules.call.goToCall' },
          lit: true,
        }),
        startCard({
          icon: 'user-circle',
          title: 'Invite people',
          body: 'Send a link — anyone with it can ask to join.',
          onClick: { $invoke: 'shell.openSpaceSettings' },
        }),
        startCard({
          icon: 'graph',
          title: 'Open the canvas',
          body: 'Lay out ideas; anything said in a call can be dropped on it.',
          onClick: { $invoke: 'navigation.navigate', args: [{ $: "navigation.spacePath + '/canvas'" }] },
        }),
      ],
    },
    { type: 'Column', props: { mt: '350' }, children: [composer('Say what this space is for…', false)] },
  ],
};

/**
 * Nothing said and no call held: once both have answered, so a space with talk never flashes Start here.
 * A space with no root yet has nowhere to say anything, so it starts here too.
 */
const EMPTY = `!${ROOT} || (answered(local.feedLinesStatus) && answered(local.feedCallsStatus) && !count(local.feedLines) && !count(local.feedCalls))`;

/** Whether this space knows a kind of record, so a space without the Coasys kinds asks for none of them. */
const knows = (entity: string) => ({ $: `!!find(recordTypes.declared, { name: '${entity}' })` });

export const feedRoute: RouteSchema = {
  path: '/',
  type: 'Column',
  props: { width: '100%', height: '100%' },
  $localState: {
    ...recordFormLocals(),
  },
  $queries: {
    feedLines: {
      entity: 'TextBlock',
      scope: IN_ROOT,
      order: { createdAt: 'desc' },
      limit: 50,
      include: { thread: true, signals: true },
      subscribe: true,
      when: { $: ROOT },
    },
    feedCalls: {
      entity: 'CollectionBlock',
      where: { kind: 'call' },
      scope: IN_ROOT,
      order: { createdAt: 'desc' },
      limit: 20,
      select: ['title', 'createdAt', 'participants'],
      subscribe: true,
      when: { $: ROOT },
    },
    feedTopics: {
      entity: 'DiscussionTopic',
      order: { createdAt: 'desc' },
      limit: 200,
      select: ['title', 'createdAt', 'extractedFrom'],
      subscribe: true,
      when: knows('DiscussionTopic'),
    },
    feedActions: {
      entity: 'ActionItem',
      order: { createdAt: 'desc' },
      limit: 200,
      select: ['title', 'owner', 'createdAt', 'extractedFrom'],
      subscribe: true,
      when: knows('ActionItem'),
    },
    feedAssigned: { entity: 'Involvement', where: { kind: 'assignee' }, limit: 500, subscribe: true },
    signalTypes: { entity: 'SignalType', subscribe: true },
  },
  children: [
    viewBar([{ label: 'Feed' }], 'chat-circle-dots'),
    {
      type: 'Column',
      props: { flex: '1', minHeight: '0', overflowY: 'auto' },
      children: [
        {
          type: '$if',
          props: {
            condition: { $: EMPTY },
            then: {
              type: 'Grid',
              props: {
                template: 'minmax(0, 760px)',
                ax: 'center',
                px: 'gutter',
                /* pinned: the mock's room under the bar */ pt: '450',
                pb: '700',
              },
              children: [startHere],
            },
            else: {
              type: 'Grid',
              props: {
                template: 'minmax(0, 660px) 300px',
                columnGap: '550',
                ax: 'center',
                // The page holds still: the stream and the column beside it each scroll inside it.
                height: '100%',
                minHeight: '0',
                px: 'gutter',
                // At least the paint room above and below, which the column beside the stream reaches into.
                /* pinned: the mock's room under the bar */ pt: `max(var(--we-space-450), ${PAINT_ROOM})`,
                pb: `max(var(--we-space-450), ${PAINT_ROOM})`,
              },
              children: [stream, aside],
            },
          },
        },
      ],
    },
    heldRecordForm(),
  ],
};
