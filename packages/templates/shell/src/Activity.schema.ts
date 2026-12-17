import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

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
  { key: 'reactions', label: 'Reactions', kinds: ['reaction'] },
  { key: 'events', label: 'Events', kinds: ['going', 'maybe'] },
];
/** The kinds the chosen filter keeps, as an expression; every kind for "All". */
const KEPT = `(${FILTERS.reduce(
  (rest, f) => `local.filter == '${f.key}' ? [${f.kinds.map((k) => `'${k}'`).join(', ')}] : ${rest}`,
  'null',
)})`;
/** The rows the filters keep. */
const SHOWN = `weApp.activity.items.filter(i, (local.space == '' || i.spaceId == local.space) && (${KEPT} == null || indexOf(${KEPT}, i.kind) >= 0))`;

const DID = {
  reply: "'replied to you on'",
  mention: "'mentioned you'",
  going: "'is going to'",
  maybe: "'might come to'",
  reaction: "'reacted to'",
};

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
            gap: '400',
            px: '500',
            py: '400',
            ay: 'start',
            textAlign: 'left',
            borderBottom: '1px solid border',
            bg: {
              $: `${WIDE} && local.selected == item.id ? 'accent-soft' : item.isNew ? 'surface-raised' : 'transparent'`,
            },
            hoverProps: { bg: 'surface-hover' },
          },
          children: [
            {
              type: 'we-avatar',
              props: { image: { $: 'person.avatar' }, hash: { $: 'person.did' }, size: 'md', flexShrink: '0' },
            },
            {
              type: 'Column',
              props: { flex: '1', minWidth: '0', gap: '100' },
              children: [
                text(
                  [
                    text([{ $: 'person.name' }], { inline: true, fontWeight: 'semibold' }),
                    // Reactions are one row per thing however many reacted: the latest is named, and the rest counted.
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'item.others > 0' },
                        then: text([{ $: "' and ' + item.others + ' ' + plural(item.others, 'other', 'others')" }], {
                          inline: true,
                          fontWeight: 'semibold',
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
                      {
                        inline: true,
                        color: 'text-muted',
                      },
                    ),
                    ' ',
                    text([{ $: 'item.about' }], { inline: true, fontWeight: 'semibold' }),
                  ],
                  { fontSize: '300', lineHeight: 'snug' },
                ),
                {
                  type: '$if',
                  props: {
                    condition: { $: 'item.text' },
                    then: text([{ $: 'item.text' }], {
                      fontSize: '200',
                      color: 'text-muted',
                      truncate: true,
                      maxWidth: '100%',
                    }),
                  },
                },
                {
                  type: 'Row',
                  props: { gap: '200', ay: 'center' },
                  children: [
                    text([{ $: 'item.spaceName' }], { fontSize: '100', color: 'text-muted' }),
                    text(['·'], { fontSize: '100', color: 'text-faint' }),
                    {
                      type: 'we-timestamp',
                      props: { value: { $: 'item.at' }, relative: true, fontSize: '100', color: 'text-faint' },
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
                  props: { width: '8px', height: '8px', r: 'full', bg: 'accent', mt: '200', flexShrink: '0' },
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
const chip = (key: string, label: string): SchemaNode => ({
  type: 'we-button',
  props: {
    size: 'sm',
    variant: { $: `local.filter == '${key}' ? 'soft' : 'ghost'` },
    pressed: { $: `local.filter == '${key}'` },
    text: label,
    onClick: { $setLocal: 'filter', value: key },
  },
});

/** The spaces the rows come from, for narrowing to one: "All spaces" first. */
const SPACE_OPTIONS =
  "concat([{ id: '', value: '', label: 'All spaces' }], distinct(weApp.activity.items.map(i, { id: i.spaceId, value: i.spaceId, label: i.spaceName })))";

const filters: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center', wrap: true },
  children: [
    chip('all', 'All'),
    ...FILTERS.map((f) => chip(f.key, f.label)),
    {
      type: '$if',
      props: {
        condition: { $: `count(${SPACE_OPTIONS}) > 2` },
        then: {
          type: 'we-select',
          props: {
            size: 'sm',
            label: 'Space',
            fit: true,
            ml: 'auto',
            value: { $: 'local.space' },
            options: { $: SPACE_OPTIONS },
            onChange: { $setLocal: 'space', value: { $: 'event.detail' } },
          },
        },
      },
    },
  ],
};

/** One group of rows under a heading, drawn only when it has any. */
const group = (label: string, which: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${SHOWN}.filter(i, ${which})) > 0` },
    then: {
      type: 'Column',
      children: [
        text([label], {
          variant: 'label',
          color: 'text-muted',
          px: '500',
          pt: '400',
          pb: '200',
          textTransform: 'uppercase',
          fontSize: '100',
        }),
        { type: '$each', props: { items: { $: `${SHOWN}.filter(i, ${which})` }, as: 'item' }, children: [row] },
      ],
    },
  },
});

const list: SchemaNode = {
  type: 'Column',
  props: { r: 'surface', border: '1px solid border', bg: 'surface', overflow: 'hidden' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `count(${SHOWN}) > 0` },
        // What was new when it was opened, then the rest: what to read first, and what has been.
        then: { type: 'Column', children: [group('New', 'i.isNew'), group('Earlier', '!i.isNew')] },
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
    },
  ],
};

/** The row opened, beside the list: who did what, what they said, where, and the way to it. */
const preview: SchemaNode = {
  type: 'Column',
  props: { flex: '1', minWidth: '0', height: '100%', overflowY: 'auto', borderLeft: '1px solid border', bg: 'surface' },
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
              type: 'Column',
              props: { gap: '500', p: '600', maxWidth: '720px' },
              children: [
                {
                  type: 'Row',
                  props: { gap: '200', ay: 'center' },
                  children: [
                    {
                      type: 'we-avatar',
                      props: {
                        image: { $: 'item.spaceAvatar' },
                        hash: { $: 'item.spaceId' },
                        size: 'xs',
                      },
                    },
                    text([{ $: 'item.spaceName' }], {
                      fontSize: '200',
                      color: 'text-muted',
                      flex: '1',
                      truncate: true,
                    }),
                    {
                      type: 'we-button',
                      props: {
                        size: 'sm',
                        variant: 'soft',
                        text: 'Open in space',
                        onClick: { $invoke: 'weApp.activity.openItem', args: [{ $: 'item.id' }] },
                      },
                      children: [{ type: 'we-icon', slot: 'start', props: { name: 'arrow-square-out' } }],
                    },
                  ],
                },
                {
                  type: 'Row',
                  props: { gap: '400', ay: 'center' },
                  children: [
                    {
                      type: 'we-avatar',
                      props: { image: { $: 'person.avatar' }, hash: { $: 'person.did' }, size: 'lg', flexShrink: '0' },
                    },
                    {
                      type: 'Column',
                      props: { gap: '100', minWidth: '0' },
                      children: [
                        text([{ $: 'person.name' }], { fontSize: '400', fontWeight: 'semibold' }),
                        {
                          type: 'we-timestamp',
                          props: { value: { $: 'item.at' }, relative: true, fontSize: '200', color: 'text-faint' },
                        },
                      ],
                    },
                  ],
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'item.about' },
                    then: text([{ $: 'item.about' }], { tag: 'h2', fontSize: '500', fontWeight: 'medium' }),
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: 'item.text' },
                    then: {
                      type: 'Column',
                      props: { p: '400', r: '400', bg: 'surface-raised' },
                      children: [text([{ $: 'item.text' }], { fontSize: '300', whiteSpace: 'pre-wrap' })],
                    },
                  },
                },
                {
                  type: '$if',
                  props: {
                    condition: { $: "item.kind == 'reaction'" },
                    then: text(
                      [
                        {
                          $: "item.others > 0 ? person.name + ' and ' + item.others + ' ' + plural(item.others, 'other person', 'other people') + ' reacted to this.' : person.name + ' reacted to this.'",
                        },
                      ],
                      { fontSize: '300', color: 'text-muted' },
                    ),
                  },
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

const heading: SchemaNode = text(['Activity'], {
  tag: 'h1',
  fontSize: '600',
  fontWeight: 'medium',
  letterSpacing: 'tight',
});

/**
 * Activity: what happened to the person across every space they are in, newest first, filtered by
 * kind or space. Where there is room the row pressed opens beside the list, with the way to it in its
 * space; where there is not, pressing a row goes straight there. Opened from the rail, which says it
 * has all been seen; the rows that were new when it opened stay under New while it is read.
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
              props: { width: '440px', flexShrink: '0', height: '100%', overflowY: 'auto', gap: '400', p: '500' },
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
            ax: 'center',
            px: '400',
            py: '600',
            smUpProps: { py: '800' },
          },
          children: [
            {
              type: 'Column',
              props: { width: '100%', maxWidth: '720px', gap: '500' },
              children: [heading, filters, list],
            },
          ],
        },
      },
    },
  ],
};
