import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** What was typed, as the rows compare it. */
const Q = 'lower(trim(local.q))';
/** Whether a text holds what was typed. */
const has = (field: string) => `contains(lower(${field}), ${Q})`;

/** The person's spaces whose name holds what was typed. */
const SPACES = `shell.spaces.filter(s, ${has('s.name')})`;
/** Conversations whose title or last words hold it; a direct one is also found by its person, below. */
const CONVERSATIONS = `weApp.messages.conversations.filter(c, ${has('c.title')} || ${has('c.lastText')})`;

const heading = (label: string): SchemaNode =>
  text([label], {
    fontSize: '100',
    color: 'text-muted',
    textTransform: 'uppercase',
    /* pinned: no family: section heading inset */ px: '300',
    pt: '400',
    pb: '100',
  });

const row = (children: SchemaNode[], onClick: SchemaProp): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'bare', width: '100%', onClick },
  children: [
    {
      type: 'Row',
      props: {
        width: '100%',
        gap: 'peers',
        px: 'item',
        py: 'item',
        ay: 'center',
        r: '300',
        hoverProps: { bg: 'surface-hover' },
      },
      children,
    },
  ],
});

const spaceRows: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${SPACES}) > 0` },
    then: {
      type: 'Column',
      children: [
        heading('Spaces'),
        {
          type: '$each',
          props: { items: { $: SPACES }, as: 's' },
          children: [
            row(
              [
                {
                  type: 'we-avatar',
                  props: { image: { $: 's.avatar' }, hash: { $: 's.id' }, hue: { $: 's.hue' }, size: 'sm' },
                },
                text([{ $: 's.name' }], { fontSize: '300', truncate: true }),
              ],
              [{ $invoke: 'shell.closeView' }, { $invoke: 'navigation.navigateToSpace', args: [{ $: 's.spaceId' }] }],
            ),
          ],
        },
      ],
    },
  },
};

/**
 * Everybody the person shares a space with, found by name. A name is only known inside the person's
 * own row, so each row decides for itself whether it is shown; the heading is drawn over all of them.
 */
const peopleRows: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'weApp.messages.offered && count(weApp.messages.people) > 0' },
    then: {
      type: 'Column',
      children: [
        heading('People'),
        {
          type: '$each',
          props: { items: { $: 'weApp.messages.people' }, as: 'did' },
          children: [
            {
              type: '$agent',
              props: { did: { $: 'did' }, as: 'person' },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: has('person.name') },
                    then: row(
                      [
                        { type: 'we-avatar', props: { image: { $: 'person.avatar' }, hash: { $: 'did' }, size: 'sm' } },
                        text([{ $: 'person.name' }], { fontSize: '300', flex: '1', truncate: true }),
                        text(['Message'], { fontSize: '200', color: 'accent' }),
                      ],
                      [
                        { $invoke: 'weApp.messages.startDirect', args: [{ $: 'did' }] },
                        { $invoke: 'shell.openView', args: ['messages'] },
                      ],
                    ),
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  },
};

const conversationRows: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `weApp.messages.offered && count(${CONVERSATIONS}) > 0` },
    then: {
      type: 'Column',
      children: [
        heading('Messages'),
        {
          type: '$each',
          props: { items: { $: CONVERSATIONS }, as: 'c' },
          children: [
            {
              type: '$agent',
              props: { did: { $: 'c.others[0]' }, as: 'person' },
              children: [
                row(
                  [
                    {
                      type: 'we-avatar',
                      props: { image: { $: 'person.avatar' }, hash: { $: 'c.others[0]' }, size: 'sm' },
                    },
                    {
                      type: 'Column',
                      props: { flex: '1', minWidth: '0' },
                      children: [
                        text([{ $: "c.title != '' ? c.title : person.name" }], { fontSize: '300', truncate: true }),
                        text([{ $: 'c.lastText' }], {
                          fontSize: '200',
                          color: 'text-muted',
                          truncate: true,
                          maxWidth: '100%',
                        }),
                      ],
                    },
                  ],
                  [
                    { $invoke: 'weApp.messages.open', args: [{ $: 'c.key' }] },
                    { $invoke: 'shell.openView', args: ['messages'] },
                  ],
                ),
              ],
            },
          ],
        },
      ],
    },
  },
};

const prompt: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', gap: 'related', /* pinned: no family: empty-state box */ px: '500', py: '800' },
  children: [
    { type: 'we-icon', props: { name: 'magnifying-glass', size: 'xl', color: 'text-faint' } },
    text(['Find a space, a person or a conversation.'], { fontSize: '200', color: 'text-muted', textAlign: 'center' }),
  ],
};

/**
 * Search: the person's spaces, the people they share one with, and their conversations, found by what
 * is typed. Choosing a space goes to it; a person opens a conversation with them; a conversation opens.
 */
export const searchTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Search', description: 'Find a space, a person or a conversation', icon: 'magnifying-glass' },
  type: '$surface',
  props: { width: '100%', height: '100%' },
  $localState: { q: { type: 'string', initial: '' } },
  children: [
    {
      type: 'Column',
      props: {
        width: '100%',
        minHeight: '100%',
        bg: 'page',
        ax: 'center',
        px: 'gutter',
        /* pinned: no family: page body top and bottom */ py: '500',
      },
      children: [
        {
          type: 'Column',
          props: { width: '100%', maxWidth: '640px', gap: 'peers' },
          children: [
            text(['Search'], { tag: 'h1', fontSize: '600', fontWeight: 'medium', letterSpacing: 'tight' }),
            {
              type: 'we-input',
              props: {
                label: 'Search',
                placeholder: 'Spaces, people and messages',
                value: { $: 'local.q' },
                autofocus: true,
                onInput: { $setLocal: 'q', value: { $: 'event.detail' } },
              },
              children: [{ type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass' } }],
            },
            {
              type: '$if',
              props: {
                condition: { $: `${Q} == ''` },
                then: prompt,
                else: { type: 'Column', children: [spaceRows, peopleRows, conversationRows] },
              },
            },
          ],
        },
      ],
    },
  ],
};
