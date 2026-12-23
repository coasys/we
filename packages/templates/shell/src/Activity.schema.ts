import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { badgedAvatar, stepPath, toggleChip } from '@we/template-kit';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** Room for the list and, beside it, the row opened. */
const WIDE = 'surface.width >= 900';

/** Each filter, and the kinds it keeps. */
const FILTERS: { key: string; label: string; kinds: string[] }[] = [
  { key: 'mentions', label: 'Mentions', kinds: ['mention'] },
  { key: 'replies', label: 'Replies', kinds: ['reply'] },
];
/** The kinds the chosen filter keeps, as an expression; every kind for "All". */
const KEPT = `(${FILTERS.reduce(
  (rest, f) => `local.filter == '${f.key}' ? [${f.kinds.map((k) => `'${k}'`).join(', ')}] : ${rest}`,
  'null',
)})`;
/** The rows the filters keep; none while only what waits on the person is asked for. */
const SHOWN = `weApp.activity.items.filter(i, local.filter != 'needs' && (local.space == '' || i.spaceId == local.space) && (${KEPT} == null || indexOf(${KEPT}, i.kind) >= 0))`;
/** What is waiting on the person, in the space chosen, under All and Needs you. */
const NEEDS = `weApp.activity.needs.filter(n, (local.filter == 'all' || local.filter == 'needs') && (local.space == '' || n.spaceId == local.space))`;
/** Whether the row opened is one of what waits, rather than something that happened. */
const NEED_OPEN = 'count(filter(weApp.activity.needs, { id: local.selected })) > 0';

const DID = {
  reply: "'replied to your post'",
  mention: "'mentioned you'",
  going: "'is going to'",
  maybe: "'might come to'",
  reaction: "'reacted to'",
};
/** What a kind of row is called, on its badge in the pane. */
const KIND_NAME =
  "{ reply: 'Reply', mention: 'Mention', going: 'Event', maybe: 'Event', reaction: 'Reaction' }[item.kind]";
/** The glyph a kind of row is marked with, on the corner of whoever did it. */
const KIND_ICON =
  "{ reply: 'arrow-bend-up-left', mention: 'at', going: 'calendar-check', maybe: 'calendar-blank', reaction: 'heart' }[item.kind]";

/** A space's mark, small: its picture, or its letters on its own colour. */
const spaceTile = (size: string, of = 'item'): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: `${of}.spaceAvatar` },
    initials: { $: `${of}.spaceName` },
    hash: { $: `${of}.spaceId` },
    // The row carries no hue; the space's own row on the list does.
    hue: { $: `find(shell.spaces, { id: ${of}.spaceId }).hue` },
    shape: 'tile',
    fill: 'vivid',
    size,
    flexShrink: '0',
  },
});

/** Who did what to what, in one sentence: "Ade mentioned you", "Tomás and 2 others reacted to …". */
const sentence: SchemaNode = text(
  [
    text([{ $: 'person.name' }], { inline: true, fontWeight: 'medium' }),
    // Reactions are one row per thing however many reacted: the latest is named, and the rest counted.
    {
      type: '$if',
      props: {
        condition: { $: 'item.others > 0' },
        then: text([{ $: "' and ' + item.others + ' ' + plural(item.others, 'other', 'others')" }], {
          inline: true,
          fontWeight: 'medium',
        }),
      },
    },
    ' ',
    text(
      [
        {
          $: `{ reply: ${DID.reply}, mention: ${DID.mention}, going: ${DID.going}, maybe: ${DID.maybe}, reaction: ${DID.reaction} }[item.kind]`,
        },
      ],
      { inline: true, color: 'text-muted' },
    ),
    ' ',
    text([{ $: 'item.about' }], { inline: true, fontWeight: 'medium' }),
  ],
  { fontSize: '200', lineHeight: 'snug' },
);

/** One thing that happened: who, what they did, what they said, and in which space and when. */
export function activityRow(beside: boolean): SchemaNode {
  return {
    type: '$agent',
    props: { did: { $: 'item.author' }, as: 'person' },
    children: [
      leaving(
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: '100%',
            // Beside the list where there is room for it; where there is not, straight to it in its space.
            onClick: pressRow(beside, 'item'),
          },
          children: [
            {
              type: 'Row',
              props: {
                width: '100%',
                gap: 'peers',
                px: '250',
                /* pinned: no family: list row taller than item */ py: '300',
                ay: 'start',
                textAlign: 'left',
                r: '500',
                bg: {
                  $: beside
                    ? `${WIDE} && local.selected == item.id ? 'surface-raised' : 'transparent'`
                    : "'transparent'",
                },
                hoverProps: {
                  bg: {
                    $: beside
                      ? `${WIDE} && local.selected == item.id ? 'surface-raised' : 'surface-hover'`
                      : "'surface-hover'",
                  },
                },
              },
              children: [
                badgedAvatar({
                  avatar: { src: { $: 'person.avatar' }, name: { $: 'person.name' }, hash: { $: 'person.did' } },
                  size: '850',
                  badge: { icon: { $: KIND_ICON }, tone: 'neutral' },
                }),
                {
                  type: 'Column',
                  props: { flex: '1', minWidth: '0', gap: 'related' },
                  children: [
                    sentence,
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'item.text' },
                        then: {
                          type: 'Row',
                          props: {
                            borderLeft: '200 solid border-strong',
                            /* pinned: no family: quote indent beside its rule */ pl: '300',
                          },
                          children: [
                            text([{ $: 'item.text' }], {
                              fontSize: '200',
                              color: 'text-muted',
                              truncate: true,
                              minWidth: '0',
                            }),
                          ],
                        },
                      },
                    },
                    {
                      type: 'Row',
                      props: { gap: 'related', ay: 'center' },
                      children: [
                        spaceTile('400'),
                        text([{ $: 'item.spaceName' }], { fontSize: '100', color: 'text-muted', truncate: true }),
                        text(['·'], { fontSize: '100', color: 'text-faint' }),
                        {
                          type: 'we-timestamp',
                          props: { value: { $: 'item.at' }, glance: true, fontSize: '100', color: 'text-faint' },
                        },
                      ],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'item.isNew' },
                    then: {
                      type: 'Column',
                      props: { width: '7px', height: '7px', r: 'pill', bg: 'accent', mt: '150', flexShrink: '0' },
                    },
                  },
                },
              ],
            },
          ],
        },
        beside,
      ),
    ],
  };
}

/** Where a row goes when pressed: beside the list where there is room on this page, else to it in its space. */
function pressRow(beside: boolean, of: string): SchemaProp {
  return beside
    ? {
        $if: {
          condition: { $: WIDE },
          then: { $setLocal: 'selected', value: { $: `${of}.id` } },
          else: { $invoke: 'weApp.activity.openItem', args: [{ $: `${of}.id` }] },
        },
      }
    : { $invoke: 'weApp.activity.openItem', args: [{ $: `${of}.id` }] };
}

/**
 * A press that goes somewhere, in a quick look: it takes the popover with it (`we-popover`'s
 * `data-popover-dismiss`). On the page it is the press alone.
 */
function leaving(node: SchemaNode, beside: boolean): SchemaNode {
  return beside
    ? node
    : { type: 'div', props: { 'data-popover-dismiss': 'true', style: { display: 'contents' } }, children: [node] };
}

/** A small button on a row, answering it where it is. */
function rowButton(label: string, onClick: SchemaProp, solid = false): SchemaNode {
  return { type: 'we-button', props: { size: 'sm', variant: solid ? 'solid' : 'outline', onClick }, children: [label] };
}

/** What a row waiting on the person says: whose answer is asked on what, or who gave them what. */
const needSentence: SchemaNode = text(
  [
    {
      type: '$if',
      props: {
        condition: { $: "need.kind == 'step'" },
        then: text(['Your answer is asked on '], { inline: true }),
        else: text([{ $: 'person.name' }], { inline: true, fontWeight: 'medium' }),
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: "need.kind == 'assigned'" },
        then: text([{ $: "need.partName == 'Assigned' ? ' assigned you ' : ' put you on '" }], {
          inline: true,
          color: 'text-muted',
        }),
      },
    },
    text([{ $: "need.about != '' ? need.about : 'something'" }], { inline: true, fontWeight: 'medium' }),
    {
      type: '$if',
      props: {
        condition: { $: "need.kind == 'assigned' && need.partName != 'Assigned'" },
        then: text([{ $: "' as ' + need.partName" }], { inline: true, color: 'text-muted' }),
      },
    },
  ],
  { fontSize: '200', lineHeight: 'snug' },
);

/**
 * One thing waiting on the person, with the answer to it on the row: a step asks for their say, and is
 * put aside for later; a part somebody gave them is taken on, or turned down.
 *
 * `beside`: pressing it opens it beside the list where there is room — on the Activity page; in a
 * quick look, it goes straight to it in its space.
 */
export function needRow(beside: boolean): SchemaNode {
  const selected = beside ? `${WIDE} && local.selected == need.id` : 'false';
  return {
    type: '$agent',
    props: { did: { $: 'need.author' }, as: 'person' },
    children: [
      {
        type: 'Row',
        props: {
          width: '100%',
          gap: 'peers',
          px: '250',
          /* pinned: no family: list row taller than item */ py: '300',
          ay: 'start',
          r: '500',
          bg: { $: `${selected} ? 'surface-raised' : 'transparent'` },
        },
        children: [
          {
            type: '$if',
            props: {
              condition: { $: "need.kind == 'step'" },
              // A step is the flow's, not a person's: its mark is a hand raised, on the colour of something asked.
              then: {
                type: 'Column',
                props: {
                  width: '34px',
                  height: '34px',
                  r: '400',
                  bg: 'orange-soft',
                  ax: 'center',
                  ay: 'center',
                  flexShrink: '0',
                },
                children: [{ type: 'we-icon', props: { name: 'hand-pointing', size: '450', color: 'orange-text' } }],
              },
              else: badgedAvatar({
                avatar: { src: { $: 'person.avatar' }, name: { $: 'person.name' }, hash: { $: 'person.did' } },
                size: '850',
                badge: { icon: 'user-plus', tone: 'neutral' },
              }),
            },
          },
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0', gap: 'related' },
            children: [
              leaving(
                {
                  type: 'we-button',
                  props: { variant: 'bare', width: '100%', onClick: pressRow(beside, 'need') },
                  children: [
                    {
                      type: 'Column',
                      props: { width: '100%', gap: 'related', textAlign: 'left' },
                      children: [
                        needSentence,
                        {
                          type: '$if',
                          props: {
                            condition: { $: "need.note != ''" },
                            then: {
                              type: 'Row',
                              props: {
                                borderLeft: '200 solid border-strong',
                                /* pinned: no family: quote indent beside its rule */ pl: '300',
                              },
                              children: [
                                text([{ $: 'need.note' }], {
                                  fontSize: '200',
                                  color: 'text-muted',
                                  truncate: true,
                                  minWidth: '0',
                                }),
                              ],
                            },
                          },
                        },
                        {
                          type: 'Row',
                          props: { gap: 'related', ay: 'center' },
                          children: [
                            spaceTile('400', 'need'),
                            text([{ $: 'need.spaceName' }], { fontSize: '100', color: 'text-muted', truncate: true }),
                            {
                              type: '$if',
                              props: {
                                condition: { $: "need.at != ''" },
                                then: {
                                  type: 'Row',
                                  props: { gap: 'related', ay: 'center' },
                                  children: [
                                    text(['·'], { fontSize: '100', color: 'text-faint' }),
                                    {
                                      type: 'we-timestamp',
                                      props: {
                                        value: { $: 'need.at' },
                                        glance: true,
                                        fontSize: '100',
                                        color: 'text-faint',
                                      },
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
                beside,
              ),
              {
                type: '$if',
                props: {
                  condition: { $: "need.kind == 'step'" },
                  then: {
                    type: 'Row',
                    props: { gap: 'related', pt: '100' },
                    children: [
                      leaving(rowButton('Have your say', pressRow(beside, 'need'), true), beside),
                      rowButton('Later', { $invoke: 'weApp.activity.later', args: [{ $: 'need.id' }] }),
                    ],
                  },
                  else: {
                    type: 'Row',
                    props: { gap: 'related', pt: '100' },
                    children: [
                      rowButton('Accept', { $invoke: 'weApp.activity.accept', args: [{ $: 'need.id' }] }),
                      rowButton('Can’t', { $invoke: 'weApp.activity.decline', args: [{ $: 'need.id' }] }),
                    ],
                  },
                },
              },
            ],
          },
          {
            type: '$if',
            props: {
              condition: { $: 'need.isNew' },
              then: {
                type: 'Column',
                props: { width: '7px', height: '7px', r: 'pill', bg: 'accent', mt: '150', flexShrink: '0' },
              },
            },
          },
        ],
      },
    ],
  };
}

/** A group's heading: small capitals, with how many where that is worth saying. */
const groupHeading = (label: string, count?: string): SchemaNode => ({
  type: 'Row',
  props: {
    gap: 'related',
    ay: 'baseline',
    px: '250',
    pt: '400',
    /* pinned: no family: group heading inset */ pb: '200',
  },
  children: [
    text([label], {
      color: 'text-faint',
      textTransform: 'uppercase',
      letterSpacing: 'wide',
      fontWeight: 'medium',
      fontSize: '50',
    }),
    ...(count ? [text([{ $: count }], { color: 'orange-text', fontWeight: 'medium', fontSize: '50' })] : []),
  ],
});

/** What is waiting on the person, first in the list, under its own heading. */
export function needsGroup(items: string, beside: boolean, heading = true): SchemaNode {
  return {
    type: '$if',
    props: {
      condition: { $: `count(${items}) > 0` },
      then: {
        type: 'Column',
        props: { gap: 'lines' },
        children: [
          ...(heading ? [groupHeading('Needs you', `count(${items})`)] : []),
          { type: '$each', props: { items: { $: items }, as: 'need' }, children: [needRow(beside)] },
        ],
      },
    },
  };
}

const nothing: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', gap: 'related', /* pinned: no family: empty-state box */ px: '500', py: '900' },
  children: [
    { type: 'we-icon', props: { name: 'bell', size: 'xl', color: 'text-faint' } },
    text(['Nothing yet'], { fontSize: '400', fontWeight: 'medium' }),
    text(
      ['Replies, mentions, reactions and who is coming to your events, from every space you are in, show up here.'],
      {
        fontSize: '200',
        color: 'text-muted',
        textAlign: 'center',
      },
    ),
  ],
};

/** A filter's chip: chosen, or a press away. */
const chip = (key: string, label: string): SchemaNode =>
  toggleChip({ label, on: { $: `local.filter == '${key}'` }, onClick: { $setLocal: 'filter', value: key } });

/** The spaces the rows come from, for narrowing to one. */
const SPACES = 'distinct(weApp.activity.items.map(i, { id: i.spaceId, name: i.spaceName }))';
/** The name of the space the list is narrowed to, or "All spaces". */
const SPACE_CHOSEN = `local.space == '' ? 'All spaces' : find(${SPACES}, { id: local.space }).name`;

/** Narrowing the list to one space: a dashed chip that opens the choice, while the rows span spaces. */
const spaceFilter: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${SPACES}) > 1` },
    then: {
      type: 'we-popover',
      props: { placement: 'bottom-end', ml: 'auto' },
      children: [
        {
          type: 'we-button',
          slot: 'trigger',
          props: {
            variant: 'bare',
            height: '1.875rem',
            px: '0.6875rem',
            gap: 'tight',
            r: 'pill',
            fontSize: '100',
            ay: 'center',
            color: { $: "local.space == '' ? 'text-muted' : 'on-selected'" },
            bg: { $: "local.space == '' ? 'transparent' : 'selected'" },
            border: { $: "local.space == '' ? '1px dashed border-strong' : '1px solid accent-border'" },
          },
          children: [{ type: 'we-icon', props: { name: 'funnel-simple', size: 'xs' } }, { $: SPACE_CHOSEN }],
        },
        {
          type: 'div',
          slot: 'content',
          children: [
            {
              type: 'we-menu',
              children: [
                {
                  type: 'we-menu-item',
                  props: { onClick: { $setLocal: 'space', value: '' } },
                  children: ['All spaces'],
                },
                {
                  type: '$each',
                  props: { items: { $: SPACES }, as: 's' },
                  children: [
                    {
                      type: 'we-menu-item',
                      props: { onClick: { $setLocal: 'space', value: { $: 's.id' } } },
                      children: [{ $: 's.name' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

const filters: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', px: '100', overflowX: 'auto', flexShrink: '0' },
  children: [chip('all', 'All'), chip('needs', 'Needs you'), ...FILTERS.map((f) => chip(f.key, f.label)), spaceFilter],
};

/** One group of rows under a heading, drawn only when it has any. */
const group = (label: string, which: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${SHOWN}.filter(i, ${which})) > 0` },
    then: {
      type: 'Column',
      props: { gap: 'lines' },
      children: [
        groupHeading(label),
        {
          type: '$each',
          props: { items: { $: `${SHOWN}.filter(i, ${which})` }, as: 'item' },
          children: [activityRow(true)],
        },
      ],
    },
  },
});

const list: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${SHOWN}) + count(${NEEDS}) > 0` },
    // What is waiting on the person, then what happened today, then the rest.
    then: {
      type: 'Column',
      children: [needsGroup(NEEDS, true), group('Today', 'i.today'), group('Earlier', '!i.today')],
    },
    else: {
      type: '$if',
      props: {
        condition: { $: '!answered(weApp.activity.itemsStatus)' },
        then: {
          type: 'Column',
          props: { ax: 'center', py: '900' },
          children: [{ type: 'we-animated-icon', props: { name: 'spinner' } }],
        },
        else: {
          type: '$if',
          props: {
            condition: {
              $: "count(weApp.activity.items) + count(weApp.activity.needs) > 0 || local.filter == 'needs'",
            },
            then: {
              type: 'Column',
              props: { ax: 'center', /* pinned: no family: empty-state box */ px: '500', py: '800' },
              children: [
                text(
                  [
                    {
                      $: "local.filter == 'needs' ? 'Nothing is waiting on you.' : 'Nothing here with these filters.'",
                    },
                  ],
                  { fontSize: '200', color: 'text-muted' },
                ),
              ],
            },
            else: nothing,
          },
        },
      },
    },
  },
};

/** One thing said under a record: who, when, and what, as a line of a conversation. */
const replyLine: SchemaNode = {
  type: '$agent',
  props: { did: { $: 'reply.author' }, as: 'person' },
  children: [
    {
      type: 'Column',
      props: { gap: 'tight' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'baseline', pl: '750' },
          children: [
            text([{ $: 'person.name' }], { fontSize: '50', fontWeight: 'medium', color: 'text-muted' }),
            {
              type: 'we-timestamp',
              props: { value: { $: 'reply.at' }, glance: true, fontSize: '50', color: 'text-faint' },
            },
          ],
        },
        {
          type: 'Row',
          props: { gap: 'peers', ay: 'end' },
          children: [
            {
              type: 'we-avatar',
              props: {
                image: { $: 'person.avatar' },
                initials: { $: 'person.name' },
                hash: { $: 'person.did' },
                shape: 'circle',
                size: 'sm',
                flexShrink: '0',
              },
            },
            {
              type: 'Column',
              props: {
                /* pinned: no family: message bubble inset */ px: '300',
                /* pinned: no family: message bubble inset */ py: '200',
                r: '500',
                bg: 'surface-raised',
                maxWidth: '560px',
              },
              children: [text([{ $: 'reply.text' }], { fontSize: '200', whiteSpace: 'pre-wrap' })],
            },
          ],
        },
      ],
    },
  ],
};

/** The answer to a step, in the pane: a word under the record, and the vote itself. */
const answerBox: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', p: '400', r: '600', bg: 'surface', border: '1px solid accent-border' },
  children: [
    text(['Your answer'], { fontSize: '200', fontWeight: 'medium' }),
    {
      type: 'we-input',
      props: {
        label: 'Your answer',
        placeholder: 'What would you weigh up?',
        value: { $: 'local.answer' },
        onInput: { $setLocal: 'answer', value: { $: 'event.detail' } },
      },
    },
    {
      type: 'Row',
      props: { gap: 'related', ay: 'center' },
      children: [
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'outline',
            disabled: { $: "trim(local.answer) == ''" },
            onClick: [
              { $invoke: 'weApp.activity.reply', args: [{ $: 'need.id' }, { $: 'local.answer' }] },
              { $setLocal: 'answer', value: '' },
            ],
          },
          children: ['Reply'],
        },
        { type: 'Column', props: { flex: '1' } },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'outline',
            onClick: { $invoke: 'weApp.activity.against', args: [{ $: 'need.id' }] },
          },
          children: ['Against'],
        },
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'solid',
            onClick: [
              { $invoke: 'weApp.activity.agree', args: [{ $: 'need.id' }, { $: 'trim(local.answer)' }] },
              { $setLocal: 'answer', value: '' },
            ],
          },
          children: [{ $: 'need.agree' }],
        },
      ],
    },
  ],
};

/**
 * What waits on the person, opened beside the list: the record itself — where it is, what it says, the
 * flow it is going through as a line of steps, what was said under it — and the answer, there.
 */
const needPane: SchemaNode = {
  type: '$each',
  props: { items: { $: 'filter(weApp.activity.needs, { id: local.selected }, 1)' }, as: 'need' },
  children: [
    {
      type: 'Column',
      $localState: { answer: { type: 'string', initial: '' } },
      children: [
        {
          type: 'Row',
          props: {
            gap: 'related',
            ay: 'center',
            /* pinned: no family: header inset wider than bar */ px: '500',
            py: 'bar',
            minHeight: '60px',
            borderBottom: '1px solid border',
          },
          children: [
            spaceTile('450', 'need'),
            text([{ $: 'need.spaceName' }], { fontSize: '200', color: 'text-muted', truncate: true }),
            {
              type: '$if',
              props: {
                condition: { $: "need.kind == 'step'" },
                then: {
                  type: 'Row',
                  props: { gap: 'related', ay: 'center', minWidth: '0' },
                  children: [
                    { type: 'we-icon', props: { name: 'caret-right', size: 'xs', color: 'text-faint' } },
                    text([{ $: 'need.workflowLabel' }], { fontSize: '200', color: 'text-muted', truncate: true }),
                  ],
                },
              },
            },
            { type: 'Column', props: { flex: '1' } },
            {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'outline',
                text: 'Open in space',
                onClick: { $invoke: 'weApp.activity.openItem', args: [{ $: 'need.id' }] },
              },
              children: [{ type: 'we-icon', slot: 'start', props: { name: 'arrow-square-out' } }],
            },
          ],
        },
        {
          type: 'Column',
          props: { gap: 'group', px: '600', py: '600', maxWidth: '760px' },
          children: [
            {
              type: 'Row',
              children: [
                {
                  type: 'we-tag',
                  props: { bg: 'selected', color: 'on-selected' },
                  children: [
                    {
                      type: 'we-icon',
                      props: { name: { $: "need.kind == 'step' ? 'flow-arrow' : 'user-plus'" }, size: 'xs' },
                    },
                    { $: "need.kind == 'step' ? need.workflowLabel + ' · ' + need.stateLabel : need.partName" },
                  ],
                },
              ],
            },
            text([{ $: "need.about != '' ? need.about : 'Something waiting on you'" }], {
              tag: 'h2',
              fontSize: '28px',
              fontWeight: 'regular',
            }),
            {
              type: '$if',
              props: {
                condition: { $: "need.text != ''" },
                then: text([{ $: 'need.text' }], { fontSize: '200', color: 'text-muted', lineHeight: 'relaxed' }),
              },
            },
            {
              type: '$if',
              props: {
                condition: { $: "need.kind == 'step'" },
                // The step it stands at is the one asking, with how far the asking has come.
                then: stepPath({
                  items: { $: 'need.steps' },
                  label: {
                    $: "step.stage == 'current' ? step.label + ' · ' + need.soFar + ' of ' + need.needed : step.label",
                  },
                  tone: { $: "step.stage == 'current' ? 'orange' : ''" },
                }),
              },
            },
            {
              type: 'Column',
              props: { gap: 'group', pt: '400', borderTop: '1px solid border' },
              children: [
                { type: '$each', props: { items: { $: 'need.replies ?? []' }, as: 'reply' }, children: [replyLine] },
                {
                  type: '$if',
                  props: {
                    condition: { $: "need.kind == 'step'" },
                    then: answerBox,
                    else: {
                      type: '$agent',
                      props: { did: { $: 'need.author' }, as: 'person' },
                      children: [
                        {
                          type: 'Column',
                          props: { gap: 'peers' },
                          children: [
                            text(
                              [
                                {
                                  $: "person.name + (need.partName == 'Assigned' ? ' assigned this to you.' : ' put you on this as ' + need.partName + '.')",
                                },
                              ],
                              { fontSize: '200', color: 'text-muted' },
                            ),
                            {
                              type: 'Row',
                              props: { gap: 'related' },
                              children: [
                                rowButton(
                                  'Accept',
                                  { $invoke: 'weApp.activity.accept', args: [{ $: 'need.id' }] },
                                  true,
                                ),
                                rowButton('Can’t', { $invoke: 'weApp.activity.decline', args: [{ $: 'need.id' }] }),
                              ],
                            },
                          ],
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
};

/** The row opened, beside the list: where it is, what it is about, who said what, and the way to it. */
const preview: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minWidth: '0', height: '100%', overflowY: 'auto', borderLeft: '1px solid border', bg: 'page' },
  children: [
    needPane,
    {
      type: '$each',
      props: { items: { $: 'filter(weApp.activity.items, { id: local.selected }, 1)' }, as: 'item' },
      children: [
        {
          type: '$agent',
          props: { did: { $: 'item.author' }, as: 'person' },
          children: [
            {
              type: 'Row',
              props: {
                gap: 'related',
                ay: 'center',
                /* pinned: no family: header inset wider than bar */ px: '500',
                py: 'bar',
                minHeight: '60px',
                borderBottom: '1px solid border',
              },
              children: [
                spaceTile('450'),
                text([{ $: 'item.spaceName' }], { fontSize: '200', color: 'text-muted', flex: '1', truncate: true }),
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'outline',
                    text: 'Open in space',
                    onClick: { $invoke: 'weApp.activity.openItem', args: [{ $: 'item.id' }] },
                  },
                  children: [{ type: 'we-icon', slot: 'start', props: { name: 'arrow-square-out' } }],
                },
              ],
            },
            {
              type: 'Column',
              props: { gap: 'group', px: '600', py: '600', maxWidth: '760px' },
              children: [
                {
                  type: 'Row',
                  children: [
                    {
                      type: 'we-tag',
                      props: { bg: 'selected', color: 'on-selected' },
                      children: [{ type: 'we-icon', props: { name: { $: KIND_ICON }, size: 'xs' } }, { $: KIND_NAME }],
                    },
                  ],
                },
                // What it is about; a mention is about the person, and says so.
                text([{ $: "item.about != '' ? item.about : person.name + ' mentioned you'" }], {
                  tag: 'h2',
                  fontSize: '28px',
                  fontWeight: 'regular',
                }),
                {
                  type: 'Column',
                  props: { gap: 'related', pt: '400', borderTop: '1px solid border' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: 'related', ay: 'baseline', pl: '750' },
                      children: [
                        text([{ $: 'person.name' }], { fontSize: '50', fontWeight: 'medium', color: 'text-muted' }),
                        {
                          type: 'we-timestamp',
                          props: { value: { $: 'item.at' }, glance: true, fontSize: '50', color: 'text-faint' },
                        },
                      ],
                    },
                    {
                      type: 'Row',
                      props: { gap: 'peers', ay: 'start' },
                      children: [
                        {
                          type: 'we-avatar',
                          props: {
                            image: { $: 'person.avatar' },
                            initials: { $: 'person.name' },
                            hash: { $: 'person.did' },
                            shape: 'circle',
                            size: 'sm',
                            flexShrink: '0',
                          },
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'item.text' },
                            then: {
                              type: 'Column',
                              props: {
                                /* pinned: no family: message bubble inset */ px: '300',
                                /* pinned: no family: message bubble inset */ py: '200',
                                r: '500',
                                bg: 'surface-raised',
                                maxWidth: '560px',
                              },
                              children: [text([{ $: 'item.text' }], { fontSize: '200', whiteSpace: 'pre-wrap' })],
                            },
                            else: text(
                              [
                                {
                                  $: "item.kind == 'reaction' ? (item.others > 0 ? person.name + ' and ' + item.others + ' ' + plural(item.others, 'other person', 'other people') + ' reacted to this.' : person.name + ' reacted to this.') : person.name + ' ' + (item.kind == 'going' ? 'is going.' : 'might come.')",
                                },
                              ],
                              { fontSize: '200', color: 'text-muted', pt: '100' },
                            ),
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(filter(weApp.activity.items, { id: local.selected })) == 0 && !(${NEED_OPEN})` },
        then: {
          type: 'Column',
          props: { flex: '1', ax: 'center', ay: 'center', gap: 'related', p: '600' },
          children: [
            { type: 'we-icon', props: { name: 'cursor-click', size: 'xl', color: 'text-faint' } },
            text(['Choose something to see it here.'], { fontSize: '200', color: 'text-muted' }),
          ],
        },
      },
    },
  ],
};

/** The page's name, and the way to say everything in it has been seen. */
const heading: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', px: '100' },
  children: [
    text(['Activity'], { tag: 'h1', flex: '1', fontSize: { $: `${WIDE} ? '500' : '28px'` }, fontWeight: 'medium' }),
    {
      type: '$if',
      props: {
        condition: { $: 'count(weApp.activity.items.filter(i, i.isNew)) > 0 || weApp.activity.unread > 0' },
        // Worded where there is room; a phone has the glyph alone, beside the page's title.
        then: {
          type: '$if',
          props: {
            condition: { $: WIDE },
            then: {
              type: 'we-button',
              props: {
                size: 'sm',
                variant: 'outline',
                text: 'Mark all read',
                onClick: { $invoke: 'weApp.activity.markSeen' },
              },
              children: [{ type: 'we-icon', slot: 'start', props: { name: 'checks' } }],
            },
            else: {
              type: 'we-button',
              props: {
                variant: 'ghost',
                label: 'Mark all read',
                color: 'text-muted',
                onClick: { $invoke: 'weApp.activity.markSeen' },
              },
              children: [{ type: 'we-icon', props: { name: 'checks' } }],
            },
          },
        },
      },
    },
    // What the person hears about, and from where: their Notifications settings. A phone has the
    // glyph for marking read alone beside the title, as the designs do; Settings is a tab away.
    {
      type: '$if',
      props: {
        condition: { $: WIDE },
        then: {
          type: 'we-button',
          props: {
            variant: 'ghost',
            size: 'sm',
            label: 'Notification settings',
            color: 'text-muted',
            onClick: { $invoke: 'shell.openView', args: ['settings', '/notifications'] },
          },
          children: [{ type: 'we-icon', props: { name: 'gear-six' } }],
        },
      },
    },
  ],
};

/**
 * Activity: what happened to the person across every space they are in, newest first, filtered by
 * kind or space, today's apart from the rest. Where there is room the row pressed opens beside the
 * list, with the way to it in its space; where there is not, pressing a row goes straight there.
 * Opened from the rail, which says it has all been seen; the rows that were new when it opened keep
 * their dot until Mark all read.
 */
export const activityTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Activity', description: 'What happened across your spaces', icon: 'bell' },
  type: '$surface',
  props: { width: '100%', height: '100%' },
  $localState: {
    filter: { type: 'string', initial: 'all' },
    space: { type: 'string', initial: '' },
    selected: { type: 'string', initial: '' },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: WIDE },
        then: {
          type: 'Row',
          props: { width: '100%', height: '100%', bg: 'page' },
          children: [
            {
              type: 'Column',
              props: {
                width: '460px',
                flexShrink: '0',
                height: '100%',
                overflowY: 'auto',
                gap: 'peers',
                /* pinned: no family: page body */ px: '300',
                py: '400',
              },
              children: [heading, filters, list],
            },
            preview,
          ],
        },
        else: {
          type: 'Column',
          props: {
            width: '100%',
            minHeight: '100%',
            bg: 'page',
            gap: 'peers',
            /* pinned: no family: page body */ px: '300',
            py: '400',
          },
          children: [heading, filters, list],
        },
      },
    },
  ],
};

/** How many of what happened a quick look shows, under what is waiting. */
const QUICK = 4;

/**
 * Activity at a glance, in a popover from the rail's bell: what is waiting on the person, with its
 * answers on the rows, then the newest of what happened — and the way to all of it. The space the
 * person is in stays where it is behind it; a row pressed goes to its record and takes the popover
 * with it. `after` is what the rail does behind a press that goes somewhere (closing itself on a phone).
 */
export function activityQuickLook(after: SchemaProp[] = []): SchemaNode {
  return {
    type: 'Column',
    props: {
      width: '420px',
      maxHeight: '70vh',
      bg: 'surface',
      border: '1px solid border',
      r: '600',
      shadow: 'xl',
      overflow: 'hidden',
    },
    children: [
      {
        type: 'Row',
        props: {
          gap: 'related',
          ay: 'center',
          px: 'bar',
          py: 'bar',
          borderBottom: '1px solid border',
          flexShrink: '0',
        },
        children: [
          text(['Activity'], { flex: '1', fontSize: '300', fontWeight: 'medium' }),
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'outline',
              text: 'Mark read',
              disabled: { $: 'weApp.activity.unread == 0' },
              onClick: { $invoke: 'weApp.activity.markSeen' },
            },
            children: [{ type: 'we-icon', slot: 'start', props: { name: 'checks' } }],
          },
        ],
      },
      {
        type: 'Column',
        props: {
          flex: '1',
          minHeight: '0',
          overflowY: 'auto',
          px: '200',
          /* pinned: no family: list well inset */ py: '200',
          gap: 'lines',
        },
        children: [
          needsGroup('weApp.activity.needs', false, false),
          {
            type: '$each',
            props: { items: { $: `slice(weApp.activity.items, 0, ${QUICK})` }, as: 'item' },
            children: [activityRow(false)],
          },
          {
            type: '$if',
            props: {
              condition: { $: 'count(weApp.activity.items) + count(weApp.activity.needs) == 0' },
              then: {
                type: 'Column',
                props: { ax: 'center', /* pinned: no family: empty-state box */ px: '500', py: '700' },
                children: [text(['Nothing yet.'], { fontSize: '200', color: 'text-muted' })],
              },
            },
          },
        ],
      },
      {
        type: 'Row',
        props: { px: 'bar', py: 'bar', borderTop: '1px solid border', flexShrink: '0' },
        children: [
          leaving(
            {
              type: 'we-button',
              props: {
                variant: 'bare',
                color: 'accent-text',
                fontSize: '200',
                gap: 'tight',
                ay: 'center',
                // The page says it has all been seen, as the rail's press always did.
                onClick: [
                  { $invoke: 'weApp.apps.deactivateApp' },
                  { $invoke: 'weApp.activity.markSeen' },
                  { $invoke: 'shell.openView', args: ['activity'] },
                  ...after,
                ],
              },
              children: ['See everything', { type: 'we-icon', props: { name: 'caret-right', size: 'xs' } }],
            },
            false,
          ),
        ],
      },
    ],
  };
}
