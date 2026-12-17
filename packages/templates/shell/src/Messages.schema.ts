import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** Room for the list and, beside it, the conversation open. */
const WIDE = 'surface.width >= 760';
/** The reactions offered on a line, a press each. */
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮'];

const M = 'weApp.messages';
/** The conversation open, or null. */
const OPEN = `${M}.currentConversation`;

/** Who a conversation is drawn as: a group by its name, a direct one by the other person. */
const withPerson = (did: string, children: SchemaNode[]): SchemaNode => ({
  type: '$agent',
  props: { did: { $: did }, as: 'person' },
  children,
});
const NAME_OF = (c: string) => `(${c}.title != '' ? ${c}.title : person.name)`;

const icon = (name: string, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

// ── The list ────────────────────────────────────────────────────────────────────────────────────

/** One conversation in the list: who, what was last said, when, and whether it waits to be read. */
const conversationRow: SchemaNode = withPerson('c.others[0]', [
  {
    type: 'we-button',
    props: {
      variant: 'bare',
      width: '100%',
      onClick: { $invoke: `${M}.open`, args: [{ $: 'c.key' }] },
    },
    children: [
      {
        type: 'Row',
        props: {
          width: '100%',
          gap: '300',
          px: '400',
          py: '300',
          ay: 'center',
          textAlign: 'left',
          r: '300',
          bg: { $: `${M}.current == c.key ? 'accent-soft' : 'transparent'` },
          hoverProps: { bg: 'surface-hover' },
        },
        children: [
          {
            type: 'we-avatar',
            props: { image: { $: 'person.avatar' }, hash: { $: 'c.others[0]' }, size: 'md', flexShrink: '0' },
          },
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0', gap: '100' },
            children: [
              {
                type: 'Row',
                props: { gap: '200', ay: 'baseline' },
                children: [
                  text([{ $: NAME_OF('c') }], {
                    flex: '1',
                    truncate: true,
                    fontSize: '300',
                    fontWeight: { $: "c.unread ? 'semibold' : 'medium'" },
                  }),
                  {
                    type: 'we-timestamp',
                    props: { value: { $: 'c.lastAt' }, relative: true, fontSize: '100', color: 'text-faint' },
                  },
                ],
              },
              text([{ $: "(c.lastFromMe ? 'You: ' : '') + (c.lastText != '' ? c.lastText : 'Message deleted')" }], {
                fontSize: '200',
                color: { $: "c.unread ? 'text' : 'text-muted'" },
                truncate: true,
                maxWidth: '100%',
              }),
            ],
          },
          {
            type: '$if',
            props: {
              condition: { $: 'c.unread' },
              then: {
                type: 'Column',
                props: { width: '8px', height: '8px', r: 'full', bg: 'accent', flexShrink: '0' },
              },
            },
          },
        ],
      },
    ],
  },
]);

/** One request: who wrote first, what they said, and the three answers. */
const requestRow: SchemaNode = withPerson('c.others[0]', [
  {
    type: 'Column',
    props: { gap: '300', px: '400', py: '300', borderTop: '1px solid border' },
    children: [
      {
        type: 'Row',
        props: { gap: '300', ay: 'center' },
        children: [
          { type: 'we-avatar', props: { image: { $: 'person.avatar' }, hash: { $: 'c.others[0]' }, size: 'sm' } },
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0' },
            children: [
              text([{ $: NAME_OF('c') }], { fontSize: '300', fontWeight: 'medium', truncate: true }),
              text([{ $: 'c.lastText' }], { fontSize: '200', color: 'text-muted', truncate: true, maxWidth: '100%' }),
            ],
          },
        ],
      },
      {
        type: 'Row',
        props: { gap: '200' },
        children: [
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'solid',
              text: 'Accept',
              onClick: { $invoke: `${M}.accept`, args: [{ $: 'c.key' }] },
            },
          },
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'soft',
              text: 'Decline',
              onClick: { $invoke: `${M}.decline`, args: [{ $: 'c.key' }] },
            },
          },
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'ghost',
              tone: 'danger',
              text: 'Block',
              onClick: { $invoke: `${M}.block`, args: [{ $: 'c.key' }] },
            },
          },
        ],
      },
    ],
  },
]);

/** Requests from people the person shares no space with, apart from the conversations, until answered. */
const requests: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${M}.requests) > 0` },
    then: {
      type: 'Column',
      props: { r: 'surface', border: '1px solid border', bg: 'surface', overflow: 'hidden' },
      children: [
        {
          type: 'Column',
          props: { gap: '100', px: '400', py: '300' },
          children: [
            text([{ $: `'Requests · ' + count(${M}.requests)` }], { fontSize: '300', fontWeight: 'semibold' }),
            text(['From people you share no space with. They will not know you have seen them until you answer.'], {
              fontSize: '100',
              color: 'text-muted',
            }),
          ],
        },
        { type: '$each', props: { items: { $: `${M}.requests` }, as: 'c' }, children: [requestRow] },
      ],
    },
  },
};

const noConversations: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', gap: '200', px: '500', py: '800' },
  children: [
    icon('chat-circle', { size: 'xl', color: 'text-faint' }),
    text(['No conversations yet'], { fontSize: '400', fontWeight: 'medium' }),
    text(['Start one with anybody you share a space with.'], {
      fontSize: '200',
      color: 'text-muted',
      textAlign: 'center',
    }),
  ],
};

const conversationList: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${M}.conversations) > 0` },
    then: {
      type: 'Column',
      props: { gap: '100' },
      children: [
        { type: '$each', props: { items: { $: `${M}.conversations` }, as: 'c' }, children: [conversationRow] },
      ],
    },
    else: {
      type: '$if',
      props: {
        condition: { $: `!answered(${M}.conversationsStatus)` },
        then: {
          type: 'Column',
          props: { ax: 'center', py: '900' },
          children: [{ type: 'we-animated-icon', props: { name: 'spinner' } }],
        },
        else: noConversations,
      },
    },
  },
};

// ── Starting one ────────────────────────────────────────────────────────────────────────────────

/** Somebody to write to, among everybody the person shares a space with, found by name. */
const personChoice: SchemaNode = withPerson('did', [
  {
    type: '$if',
    props: {
      condition: { $: "local.find == '' || contains(lower(person.name), lower(trim(local.find)))" },
      then: {
        type: 'we-button',
        props: {
          variant: 'bare',
          width: '100%',
          onClick: [
            { $invoke: `${M}.startDirect`, args: [{ $: 'did' }] },
            { $setLocal: 'picking', value: false },
            { $setLocal: 'find', value: '' },
          ],
        },
        children: [
          {
            type: 'Row',
            props: { gap: '300', px: '300', py: '200', ay: 'center', r: '300', hoverProps: { bg: 'surface-hover' } },
            children: [
              { type: 'we-avatar', props: { image: { $: 'person.avatar' }, hash: { $: 'did' }, size: 'sm' } },
              text([{ $: 'person.name' }], { fontSize: '300', truncate: true }),
            ],
          },
        ],
      },
    },
  },
]);

const picker: SchemaNode = {
  type: 'Column',
  props: { gap: '300', p: '400', r: 'surface', border: '1px solid border', bg: 'surface' },
  children: [
    {
      type: 'Row',
      props: { ay: 'center', gap: '200' },
      children: [
        text(['New message'], { flex: '1', fontSize: '300', fontWeight: 'semibold' }),
        {
          type: 'we-button',
          props: {
            size: 'sm',
            variant: 'ghost',
            label: 'Close',
            onClick: [
              { $setLocal: 'picking', value: false },
              { $setLocal: 'find', value: '' },
            ],
          },
          children: [icon('x')],
        },
      ],
    },
    {
      type: 'we-input',
      props: {
        label: 'To',
        placeholder: 'Find somebody in your spaces',
        value: { $: 'local.find' },
        autofocus: true,
        onInput: { $setLocal: 'find', value: { $: 'event.detail' } },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${M}.people) > 0` },
        then: {
          type: 'Column',
          props: { gap: '100', maxHeight: '320px', overflowY: 'auto' },
          children: [{ type: '$each', props: { items: { $: `${M}.people` }, as: 'did' }, children: [personChoice] }],
        },
        else: text(['Nobody else is in your spaces yet.'], { fontSize: '200', color: 'text-muted' }),
      },
    },
  ],
};

const listHeader: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', gap: '200' },
  children: [
    text(['Messages'], { tag: 'h1', flex: '1', fontSize: '600', fontWeight: 'medium', letterSpacing: 'tight' }),
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'soft',
        text: 'New message',
        onClick: [{ $setLocal: 'picking', value: true }, { $invoke: `${M}.refreshPeople` }],
      },
      children: [{ type: 'we-icon', slot: 'start', props: { name: 'note-pencil' } }],
    },
  ],
};

const listPane = (props: Record<string, SchemaProp>): SchemaNode => ({
  type: 'Column',
  props: { gap: '400', p: '500', ...props },
  children: [
    listHeader,
    { type: '$if', props: { condition: { $: 'local.picking' }, then: picker } },
    requests,
    conversationList,
  ],
});

// ── The conversation open ───────────────────────────────────────────────────────────────────────

/** What can be done to a line: react, and for one's own, change or take it back. */
const lineActions: SchemaNode = {
  type: 'we-popover',
  props: { placement: { $: "line.mine ? 'bottom-end' : 'bottom-start'" } },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { size: 'xs', variant: 'ghost', label: 'Message actions', color: 'text-faint' },
      children: [icon('dots-three')],
    },
    {
      type: 'div',
      slot: 'content',
      children: [
        {
          type: 'Column',
          props: { bg: 'surface-raised', r: 'surface', p: '200', gap: '200', shadow: 'lg', minWidth: '200px' },
          children: [
            {
              type: 'Row',
              props: { gap: '100', ax: 'center' },
              children: QUICK_REACTIONS.map((emoji) => ({
                type: 'we-button',
                props: {
                  size: 'sm',
                  variant: 'ghost',
                  label: `React ${emoji}`,
                  text: emoji,
                  onClick: { $invoke: `${M}.react`, args: [{ $: 'line.key' }, emoji] },
                },
              })),
            },
            {
              type: '$if',
              props: {
                condition: { $: 'line.mine && !line.deleted' },
                then: {
                  type: 'we-menu',
                  children: [
                    {
                      type: 'we-menu-item',
                      props: {
                        onClick: [
                          { $setLocal: 'editing', value: { $: 'line.key' } },
                          { $setLocal: 'editText', value: { $: 'line.text' } },
                        ],
                      },
                      children: ['Edit'],
                    },
                    {
                      type: 'we-menu-item',
                      props: { tone: 'danger', onClick: { $invoke: `${M}.remove`, args: [{ $: 'line.key' }] } },
                      children: ['Delete'],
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
};

/** A line being changed: its text in a field, Enter to keep the change, Escape to leave it. */
const editor: SchemaNode = {
  type: 'Column',
  props: { gap: '200', width: '100%', maxWidth: '520px' },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Edit message',
        value: { $: 'local.editText' },
        autofocus: true,
        onInput: { $setLocal: 'editText', value: { $: 'event.detail' } },
        onKeyDown: {
          $if: {
            condition: { $: "event.detail.key == 'Enter' && !event.detail.isComposing" },
            then: [
              { $invoke: `${M}.edit`, args: [{ $: 'line.key' }, { $: 'local.editText' }] },
              { $setLocal: 'editing', value: '' },
            ],
            else: {
              $if: {
                condition: { $: "event.detail.key == 'Escape'" },
                then: { $setLocal: 'editing', value: '' },
              },
            },
          },
        },
      },
    },
    text(['Enter to save · Escape to cancel'], { fontSize: '100', color: 'text-faint' }),
  ],
};

/** One line: a bubble on the side of whoever said it, its reactions under it. */
const lineRow: SchemaNode = {
  type: 'Column',
  props: { width: '100%', ax: { $: "line.mine ? 'end' : 'start'" }, gap: '100' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: 'local.editing == line.key' },
        then: editor,
        else: {
          type: 'Row',
          props: { gap: '100', ay: 'center', maxWidth: '80%' },
          children: [
            // The way to act on a line sits on the side of it away from the edge it hangs from.
            { type: '$if', props: { condition: { $: 'line.mine && !line.deleted' }, then: lineActions } },
            {
              type: 'Column',
              props: {
                px: '400',
                py: '200',
                r: '500',
                minWidth: '0',
                bg: { $: "line.deleted ? 'transparent' : line.mine ? 'accent' : 'surface-raised'" },
                color: { $: "line.mine && !line.deleted ? 'on-accent' : 'text'" },
                border: { $: "line.deleted ? '1px dashed border' : 'none'" },
              },
              children: [
                {
                  type: '$if',
                  props: {
                    condition: { $: 'line.deleted' },
                    then: text(['This message was deleted'], { fontSize: '200', color: 'text-faint', italic: true }),
                    else: text([{ $: 'line.text' }], {
                      fontSize: '300',
                      whiteSpace: 'pre-wrap',
                      overflowWrap: 'anywhere',
                    }),
                  },
                },
              ],
            },
            { type: '$if', props: { condition: { $: '!line.mine && !line.deleted' }, then: lineActions } },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'count(line.reactions) > 0' },
        then: {
          type: 'Row',
          props: { gap: '100', wrap: true },
          children: [
            {
              type: '$each',
              props: { items: { $: 'line.reactions' }, as: 'r' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'xs',
                    variant: { $: "r.mine ? 'soft' : 'ghost'" },
                    pressed: { $: 'r.mine' },
                    text: { $: "r.emoji + ' ' + r.count" },
                    onClick: { $invoke: `${M}.react`, args: [{ $: 'line.key' }, { $: 'r.emoji' }] },
                  },
                },
              ],
            },
          ],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: 'line.edited || line.failed' },
        then: text([{ $: "line.failed ? 'Not delivered' : 'Edited'" }], {
          fontSize: '100',
          color: { $: "line.failed ? 'danger' : 'text-faint'" },
        }),
      },
    },
  ],
};

/** What to say, and the way to say it: Enter sends, Shift+Enter is left to the field. */
const composer: SchemaNode = {
  type: 'Row',
  props: { gap: '200', ay: 'center', p: '400', borderTop: '1px solid border', bg: 'surface' },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Message',
        placeholder: 'Write a message',
        flex: '1',
        value: { $: 'local.draft' },
        onInput: { $setLocal: 'draft', value: { $: 'event.detail' } },
        onKeyDown: {
          $if: {
            condition: {
              $: "event.detail.key == 'Enter' && !event.detail.shiftKey && !event.detail.isComposing && trim(local.draft) != ''",
            },
            then: [
              { $invoke: `${M}.send`, args: [{ $: 'local.draft' }] },
              { $setLocal: 'draft', value: '' },
            ],
          },
        },
      },
    },
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        label: 'Send',
        disabled: { $: "trim(local.draft) == ''" },
        onClick: [
          { $invoke: `${M}.send`, args: [{ $: 'local.draft' }] },
          { $setLocal: 'draft', value: '' },
        ],
      },
      children: [icon('paper-plane-right')],
    },
  ],
};

/** A request opened: say what it is, and answer it, before anything can be said back. */
const requestBanner: SchemaNode = {
  type: 'Column',
  props: { gap: '300', p: '400', borderTop: '1px solid border', bg: 'surface' },
  children: [
    text(['You share no space with them. Accept to reply; they will not know you have seen it until you do.'], {
      fontSize: '200',
      color: 'text-muted',
    }),
    {
      type: 'Row',
      props: { gap: '200' },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            text: 'Accept',
            onClick: { $invoke: `${M}.accept`, args: [{ $: `${OPEN}.key` }] },
          },
        },
        {
          type: 'we-button',
          props: {
            variant: 'soft',
            text: 'Decline',
            onClick: { $invoke: `${M}.decline`, args: [{ $: `${OPEN}.key` }] },
          },
        },
        {
          type: 'we-button',
          props: {
            variant: 'ghost',
            tone: 'danger',
            text: 'Block',
            onClick: { $invoke: `${M}.block`, args: [{ $: `${OPEN}.key` }] },
          },
        },
      ],
    },
  ],
};

const conversationPane = (props: Record<string, SchemaProp>, back: boolean): SchemaNode => ({
  type: 'Column',
  props: { height: '100%', minWidth: '0', bg: 'page', ...props },
  children: [
    {
      type: '$each',
      props: { items: { $: `${OPEN} ? [${OPEN}] : []` }, as: 'c' },
      children: [
        withPerson('c.others[0]', [
          {
            type: 'Row',
            props: { gap: '300', px: '400', py: '300', ay: 'center', borderBottom: '1px solid border', bg: 'surface' },
            children: [
              ...(back
                ? [
                    {
                      type: 'we-button',
                      props: { size: 'sm', variant: 'ghost', label: 'Back', onClick: { $invoke: `${M}.close` } },
                      children: [icon('arrow-left')],
                    } as SchemaNode,
                  ]
                : []),
              { type: 'we-avatar', props: { image: { $: 'person.avatar' }, hash: { $: 'c.others[0]' }, size: 'sm' } },
              text([{ $: NAME_OF('c') }], {
                tag: 'h2',
                flex: '1',
                fontSize: '400',
                fontWeight: 'medium',
                truncate: true,
              }),
            ],
          },
        ]),
      ],
    },
    {
      // Resting at the newest line, and kept there as lines arrive.
      type: 'we-scroll-area',
      props: { flex: '1', minHeight: '0', width: '100%', pin: 'end' },
      children: [
        {
          type: 'Column',
          props: { gap: '300', p: '500' },
          children: [{ type: '$each', props: { items: { $: `${M}.lines` }, as: 'line' }, children: [lineRow] }],
        },
      ],
    },
    {
      type: '$if',
      props: { condition: { $: `${OPEN}.state == 'request'` }, then: requestBanner, else: composer },
    },
  ],
});

const nothingOpen: SchemaNode = {
  type: 'Column',
  props: { flex: '1', height: '100%', ax: 'center', ay: 'center', gap: '200', p: '600', bg: 'page' },
  children: [
    icon('chats-circle', { size: 'xl', color: 'text-faint' }),
    text(['Choose a conversation, or start a new one.'], { fontSize: '200', color: 'text-muted' }),
  ],
};

const unsupported: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%', ax: 'center', ay: 'center', gap: '200', p: '600', bg: 'page' },
  children: [
    icon('chat-circle-slash', { size: 'xl', color: 'text-faint' }),
    text(['Messages aren’t available on this node yet'], { fontSize: '400', fontWeight: 'medium' }),
    text(['This node has no way to carry messages between people. Your spaces work as before.'], {
      fontSize: '200',
      color: 'text-muted',
      textAlign: 'center',
      maxWidth: '420px',
    }),
  ],
};

/**
 * Messages: conversations with people outside any space, each person keeping their own copy. The list
 * keeps requests from people the person shares no space with apart until they are answered. Where there
 * is room the conversation opens beside the list; where there is not, it takes the screen, with the way
 * back. A node with no way to carry messages says so.
 */
export const messagesTemplate: TemplateSchema = {
  schemaVersion: 2,
  meta: { name: 'Messages', description: 'Conversations with people outside any space', icon: 'chat-circle' },
  type: '$surface',
  props: { width: '100%', height: '100%' },
  $localState: {
    draft: { type: 'string', initial: '' },
    editing: { type: 'string', initial: '' },
    editText: { type: 'string', initial: '' },
    picking: { type: 'boolean', initial: false },
    find: { type: 'string', initial: '' },
  },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `!${M}.supported` },
        then: unsupported,
        else: {
          type: '$if',
          props: {
            condition: { $: WIDE },
            then: {
              type: 'Row',
              props: { width: '100%', height: '100%', bg: 'page' },
              children: [
                listPane({
                  width: '360px',
                  flexShrink: '0',
                  height: '100%',
                  overflowY: 'auto',
                  borderRight: '1px solid border',
                }),
                {
                  type: '$if',
                  props: {
                    condition: { $: OPEN },
                    then: conversationPane({ flex: '1' }, false),
                    else: nothingOpen,
                  },
                },
              ],
            },
            else: {
              type: '$if',
              props: {
                condition: { $: OPEN },
                then: conversationPane({ width: '100%' }, true),
                else: listPane({ width: '100%', minHeight: '100%', bg: 'page' }),
              },
            },
          },
        },
      },
    },
  ],
};
