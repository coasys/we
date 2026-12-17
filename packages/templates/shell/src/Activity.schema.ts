import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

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
        onClick: { $invoke: 'weApp.activity.openItem', args: [{ $: 'item.id' }] },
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
            bg: { $: "item.isNew ? 'surface-raised' : 'transparent'" },
            hoverProps: { bg: 'surface-hover' },
          },
          children: [
            {
              type: 'we-avatar',
              props: { image: { $: 'person.avatar' }, hash: { $: 'person.did' }, size: 'md', flexShrink: 0 },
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
                  props: { width: '8px', height: '8px', r: 'full', bg: 'accent', mt: '200', flexShrink: 0 },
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

/**
 * Activity: what happened to the person across every space they are in, newest first. Pressing a row
 * goes to what it is about, in its space. Opened from the rail, which says it has all been seen; the
 * rows that were new when it opened keep their dot while it is read.
 */
export const activityTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Activity', description: 'What happened across your spaces', icon: 'bell' },
  type: 'Column',
  props: { width: '100%', minHeight: '100%', bg: 'page', ax: 'center', px: '400', py: '600', smUpProps: { py: '800' } },
  children: [
    {
      type: 'Column',
      props: { width: '100%', maxWidth: '720px', gap: '500' },
      children: [
        text(['Activity'], { tag: 'h1', fontSize: '600', fontWeight: 'medium', letterSpacing: 'tight' }),
        {
          type: 'Column',
          props: { r: 'surface', border: '1px solid border', bg: 'surface', overflow: 'hidden' },
          children: [
            {
              type: '$if',
              props: {
                condition: { $: 'count(weApp.activity.items) > 0' },
                then: { type: '$each', props: { items: { $: 'weApp.activity.items' }, as: 'item' }, children: [row] },
                else: {
                  type: '$if',
                  props: {
                    condition: { $: '!answered(weApp.activity.itemsStatus)' },
                    then: {
                      type: 'Column',
                      props: { ax: 'center', py: '900' },
                      children: [{ type: 'we-animated-icon', props: { name: 'spinner' } }],
                    },
                    else: nothing,
                  },
                },
              },
            },
          ],
        },
      ],
    },
  ],
};
