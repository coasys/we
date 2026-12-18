import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { badgedAvatar, toggleChip } from '@we/template-kit';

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
/** The rows the filters keep. */
const SHOWN = `weApp.activity.items.filter(i, (local.space == '' || i.spaceId == local.space) && (${KEPT} == null || indexOf(${KEPT}, i.kind) >= 0))`;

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
const spaceTile = (size: string): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: 'item.spaceAvatar' },
    initials: { $: 'item.spaceName' },
    hash: { $: 'item.spaceId' },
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
const row: SchemaNode = {
  type: '$agent',
  props: { did: { $: 'item.author' }, as: 'person' },
  children: [
    {
      type: 'we-button',
      props: {
        variant: 'bare',
        width: '100%',
        // Beside the list where there is room for it; where there is not, straight to it in its space.
        onClick: {
          $if: {
            condition: { $: WIDE },
            then: { $setLocal: 'selected', value: { $: 'item.id' } },
            else: { $invoke: 'weApp.activity.openItem', args: [{ $: 'item.id' }] },
          },
        },
      },
      children: [
        {
          type: 'Row',
          props: {
            width: '100%',
            gap: '300',
            px: '10px',
            py: '300',
            ay: 'start',
            textAlign: 'left',
            r: '500',
            bg: { $: `${WIDE} && local.selected == item.id ? 'surface-raised' : 'transparent'` },
            hoverProps: { bg: { $: `${WIDE} && local.selected == item.id ? 'surface-raised' : 'surface-hover'` } },
          },
          children: [
            badgedAvatar({
              avatar: { src: { $: 'person.avatar' }, name: { $: 'person.name' }, hash: { $: 'person.did' } },
              size: '34px',
              badge: { icon: { $: KIND_ICON }, tone: 'neutral' },
            }),
            {
              type: 'Column',
              props: { flex: '1', minWidth: '0', gap: '200' },
              children: [
                sentence,
                {
                  type: '$if',
                  props: {
                    condition: { $: 'item.text' },
                    then: {
                      type: 'Row',
                      props: { borderLeft: '2px solid border-strong', pl: '300' },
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
                  props: { gap: '200', ay: 'center' },
                  children: [
                    spaceTile('16px'),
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
                  props: { width: '7px', height: '7px', r: 'full', bg: 'accent', mt: '6px', flexShrink: '0' },
                },
              },
            },
          ],
        },
      ],
    },
  ],
};

const nothing: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', gap: '200', px: '500', py: '900' },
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
            gap: '100',
            r: 'full',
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
  props: { gap: '200', ay: 'center', px: '100', overflowX: 'auto', flexShrink: '0' },
  children: [chip('all', 'All'), ...FILTERS.map((f) => chip(f.key, f.label)), spaceFilter],
};

/** One group of rows under a heading, drawn only when it has any. */
const group = (label: string, which: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${SHOWN}.filter(i, ${which})) > 0` },
    then: {
      type: 'Column',
      props: { gap: '2px' },
      children: [
        text([label], {
          color: 'text-faint',
          px: '10px',
          pt: '400',
          pb: '200',
          textTransform: 'uppercase',
          letterSpacing: 'wide',
          fontWeight: 'medium',
          fontSize: '11px',
        }),
        { type: '$each', props: { items: { $: `${SHOWN}.filter(i, ${which})` }, as: 'item' }, children: [row] },
      ],
    },
  },
});

const list: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${SHOWN}) > 0` },
    // What happened today, then the rest.
    then: { type: 'Column', children: [group('Today', 'i.today'), group('Earlier', '!i.today')] },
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
            condition: { $: 'count(weApp.activity.items) > 0' },
            then: {
              type: 'Column',
              props: { ax: 'center', px: '500', py: '800' },
              children: [text(['Nothing here with these filters.'], { fontSize: '200', color: 'text-muted' })],
            },
            else: nothing,
          },
        },
      },
    },
  },
};

/** The row opened, beside the list: where it is, what it is about, who said what, and the way to it. */
const preview: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minWidth: '0', height: '100%', overflowY: 'auto', borderLeft: '1px solid border', bg: 'page' },
  children: [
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
                gap: '200',
                ay: 'center',
                px: '500',
                py: '300',
                minHeight: '60px',
                borderBottom: '1px solid border',
              },
              children: [
                spaceTile('18px'),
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
              props: { gap: '400', px: '600', py: '600', maxWidth: '760px' },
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
                  props: { gap: '200', pt: '400', borderTop: '1px solid border' },
                  children: [
                    {
                      type: 'Row',
                      props: { gap: '200', ay: 'baseline', pl: '44px' },
                      children: [
                        text([{ $: 'person.name' }], { fontSize: '11px', fontWeight: 'medium', color: 'text-muted' }),
                        {
                          type: 'we-timestamp',
                          props: { value: { $: 'item.at' }, glance: true, fontSize: '11px', color: 'text-faint' },
                        },
                      ],
                    },
                    {
                      type: 'Row',
                      props: { gap: '300', ay: 'start' },
                      children: [
                        {
                          type: 'we-avatar',
                          props: {
                            image: { $: 'person.avatar' },
                            initials: { $: 'person.name' },
                            hash: { $: 'person.did' },
                            shape: 'circle',
                            size: '32px',
                            flexShrink: '0',
                          },
                        },
                        {
                          type: '$if',
                          props: {
                            condition: { $: 'item.text' },
                            then: {
                              type: 'Column',
                              props: { px: '300', py: '200', r: '500', bg: 'surface-raised', maxWidth: '560px' },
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
        condition: { $: 'count(filter(weApp.activity.items, { id: local.selected })) == 0' },
        then: {
          type: 'Column',
          props: { flex: '1', ax: 'center', ay: 'center', gap: '200', p: '600' },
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
  props: { gap: '200', ay: 'center', px: '100' },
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
                gap: '300',
                px: '300',
                py: '400',
              },
              children: [heading, filters, list],
            },
            preview,
          ],
        },
        else: {
          type: 'Column',
          props: { width: '100%', minHeight: '100%', bg: 'page', gap: '300', px: '300', py: '400' },
          children: [heading, filters, list],
        },
      },
    },
  ],
};
