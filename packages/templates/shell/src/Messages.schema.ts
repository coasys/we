import type { SchemaNode, SchemaProp, TemplateSchema } from '@we/schema-shared';
import { formModal, iconDisc } from '@we/template-kit';

const text = (children: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-text',
  props,
  children,
});

/** Room for the list and, beside it, the conversation open. */
const WIDE = 'surface.width >= 760';
/** Room besides for what is known about the conversation, beside it. */
const ROOMY = 'surface.width >= 1180';
/** The reactions offered on a line, a press each. */
const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮'];
/** What the composer's emoji button offers to put in the line being written. */
const COMPOSER_EMOJI = ['👍', '❤️', '😂', '🎉', '🙏', '👋', '☕', '🌱'];

const M = 'weApp.messages';
/** The conversation open, or null. */
const OPEN = `${M}.currentConversation`;

/** A person's face: their picture, else their initials on a disc tinted by who they are. */
const face = (did: string, size: string, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-avatar',
  props: {
    image: { $: 'person.avatar' },
    initials: { $: 'person.name' },
    hash: { $: did },
    shape: 'circle',
    size,
    flexShrink: '0',
    ...props,
  },
});

/** Who a conversation is drawn as: a group by its name, a direct one by the other person. */
const withPerson = (did: string, children: SchemaNode[], as = 'person'): SchemaNode => ({
  type: '$agent',
  props: { did: { $: did }, as },
  children,
});
const NAME_OF = (c: string) => `(${c}.title != '' ? ${c}.title : person.name)`;
/** Whether a conversation is a group: more than one other person in it. */
const GROUP = (c: string) => `count(${c}.others) > 1`;
/** A person's first name, from what they are called. */
const FIRST = (name: string) => `first(split(${name}, ' '))`;

const icon = (name: string, props: Record<string, SchemaProp> = {}): SchemaNode => ({
  type: 'we-icon',
  props: { name, ...props },
});

/** A small heading over a group of rows: a few words in capitals, faint. */
const sectionLabel = (label: SchemaNode['children'], props: Record<string, SchemaProp> = {}): SchemaNode =>
  text(label, {
    fontSize: '50',
    fontWeight: 'medium',
    letterSpacing: 'wide',
    textTransform: 'uppercase',
    color: 'text-faint',
    ...props,
  });

/** The spaces this person shares with `did`, as rows of `shell.spaces`. */
const SHARED = (did: string) => `shell.spaces.filter(s, indexOf(${M}.sharedSpaces[${did}], s.id) >= 0)`;
/** Their names as a sentence ends them: "Larch House", "Larch House and Everyday", "A, B and C". */
const NAMES_OF = (list: string) =>
  `(count(${list}) == 1 ? first(${list}).name : join(slice(${list}, 0, -1).map(s, s.name), ', ') + ' and ' + last(${list}).name)`;

// ── The list ────────────────────────────────────────────────────────────────────────────────────

/** A count of what waits to be read, as a pill in the accent. */
const unreadPill = (count: string): SchemaNode => ({
  type: 'Row',
  props: {
    minWidth: '20px',
    height: '20px',
    px: '150',
    r: 'pill',
    bg: 'accent',
    color: 'on-accent',
    ax: 'center',
    ay: 'center',
    flexShrink: '0',
  },
  children: [text([{ $: `${count} > 99 ? '99+' : '' + ${count}` }], { fontSize: '50', fontWeight: 'semibold' })],
});

/** A group's face: two of the people in it, one over the other's corner. */
const groupFace = (c: string): SchemaNode => ({
  type: 'Column',
  props: { position: 'relative', width: '38px', height: '38px', flexShrink: '0' },
  children: [
    withPerson(`${c}.others[0]`, [face(`${c}.others[0]`, '600', { position: 'absolute', top: '0', left: '0' })]),
    withPerson(`${c}.others[1]`, [
      face(`${c}.others[1]`, '600', {
        position: 'absolute',
        bottom: '0',
        right: '0',
        edgeColor: 'var(--we-role-page)',
      }),
    ]),
  ],
});

/** Whether a row answers the words searched for: by who it is with, or what was last said. */
const FOUND = (c: string) =>
  `trim(local.search) == '' || contains(${NAME_OF(c)}, trim(local.search)) || contains(${c}.lastText, trim(local.search))`;

/** What was said last, and by whom where that needs saying: "You:", or a group's sender by first name. */
const lastLine = (c: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'tight', ay: 'center', minWidth: '0' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: `!${c}.lastFromMe && ${GROUP(c)} && ${c}.lastFrom != ''` },
        then: withPerson(
          `${c}.lastFrom`,
          [text([{ $: `${FIRST('sender.name')} + ':'` }], { fontSize: '200', color: 'text-muted', flexShrink: '0' })],
          'sender',
        ),
      },
    },
    text([{ $: `(${c}.lastFromMe ? 'You: ' : '') + (${c}.lastText != '' ? ${c}.lastText : 'Message deleted')` }], {
      fontSize: '200',
      color: { $: `${c}.unread ? 'text' : 'text-muted'` },
      truncate: true,
      minWidth: '0',
    }),
  ],
});

/** One conversation in the list: who, what was last said, when, and how much waits to be read. */
const conversationRow: SchemaNode = withPerson('c.others[0]', [
  {
    type: '$if',
    props: {
      condition: { $: FOUND('c') },
      then: {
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
              gap: 'peers',
              px: '250',
              py: '250',
              ay: 'center',
              textAlign: 'left',
              r: '500',
              bg: { $: `${M}.current == c.key ? 'selected' : 'transparent'` },
              hoverProps: { bg: { $: `${M}.current == c.key ? 'selected' : 'surface-hover'` } },
            },
            children: [
              {
                type: '$if',
                props: { condition: { $: GROUP('c') }, then: groupFace('c'), else: face('c.others[0]', '950') },
              },
              {
                type: 'Column',
                props: { flex: '1', minWidth: '0', gap: 'lines' },
                children: [
                  {
                    type: 'Row',
                    props: { gap: 'related', ay: 'baseline' },
                    children: [
                      text([{ $: NAME_OF('c') }], {
                        flex: '1',
                        truncate: true,
                        fontSize: '200',
                        fontWeight: 'medium',
                      }),
                      {
                        type: 'we-timestamp',
                        props: { value: { $: 'c.lastSentAt' }, glance: true, fontSize: '50', color: 'text-faint' },
                      },
                    ],
                  },
                  lastLine('c'),
                ],
              },
              { type: '$if', props: { condition: { $: 'c.unreadCount > 0' }, then: unreadPill('c.unreadCount') } },
            ],
          },
        ],
      },
    },
  },
]);

/**
 * One request, as a row: who wrote first, and that it is a request rather than a conversation. Opened,
 * it shows what they said with the answers beneath it; it is not read until it is accepted.
 */
const requestRow: SchemaNode = withPerson('c.others[0]', [
  {
    type: 'we-button',
    props: { variant: 'bare', width: '100%', onClick: { $invoke: `${M}.open`, args: [{ $: 'c.key' }] } },
    children: [
      {
        type: 'Row',
        props: {
          width: '100%',
          gap: 'peers',
          px: '250',
          py: '250',
          ay: 'center',
          textAlign: 'left',
          r: '500',
          bg: { $: `${M}.current == c.key ? 'selected' : 'transparent'` },
          hoverProps: { bg: { $: `${M}.current == c.key ? 'selected' : 'surface-hover'` } },
        },
        children: [
          face('c.others[0]', '950'),
          {
            type: 'Column',
            props: { flex: '1', minWidth: '0', gap: 'lines' },
            children: [
              {
                type: 'Row',
                props: { gap: 'related', ay: 'baseline' },
                children: [
                  text([{ $: NAME_OF('c') }], { flex: '1', truncate: true, fontSize: '200', fontWeight: 'medium' }),
                  {
                    type: 'we-timestamp',
                    props: { value: { $: 'c.lastSentAt' }, glance: true, fontSize: '50', color: 'text-faint' },
                  },
                ],
              },
              {
                type: 'Row',
                props: { gap: 'tight', ay: 'center', color: 'warning-text' },
                children: [icon('envelope-simple', { size: 'xs' }), text(['Message request'], { fontSize: '200' })],
              },
            ],
          },
        ],
      },
    ],
  },
]);

/**
 * Requests from people the person shares no space with, kept apart from the conversations as one row
 * at the foot of the list, until opened: then each is a row of its own, and the newest opens.
 */
const requestsRow: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${M}.requests) > 0` },
    then: {
      type: 'Column',
      props: {
        mt: '200',
        r: '500',
        border: { $: `${OPEN}.state == 'request' ? '1px solid accent-border' : '1px dashed border-strong'` },
        bg: { $: `${OPEN}.state == 'request' ? 'selected' : 'transparent'` },
        overflow: 'hidden',
      },
      children: [
        {
          type: 'we-button',
          props: {
            variant: 'bare',
            width: '100%',
            'aria-expanded': { $: 'local.showRequests' },
            onClick: {
              $if: {
                condition: { $: 'local.showRequests' },
                then: { $setLocal: 'showRequests', value: false },
                else: [
                  { $setLocal: 'showRequests', value: true },
                  { $invoke: `${M}.open`, args: [{ $: `${M}.requests[0].key` }] },
                ],
              },
            },
          },
          children: [
            {
              type: 'Row',
              props: {
                width: '100%',
                gap: 'peers',
                px: '250',
                /* pinned: no family: list row taller than item */ py: '300',
                ay: 'center',
                textAlign: 'left',
              },
              children: [
                iconDisc({
                  icon: 'envelope-simple',
                  color: 'warning-text',
                  bg: 'warning-soft',
                  size: '38px',
                  iconSize: 'sm',
                }),
                {
                  type: 'Column',
                  props: { flex: '1', minWidth: '0', gap: 'lines' },
                  children: [
                    text(['Requests'], { fontSize: '200', fontWeight: 'medium' }),
                    withPerson(`${M}.requests[0].others[0]`, [
                      text(
                        [
                          {
                            $: `person.name + (count(${M}.requests) > 1 ? ' and ' + (count(${M}.requests) - 1) + ' ' + plural(count(${M}.requests) - 1, 'other', 'others') : '') + ' you don’t share a space with'`,
                          },
                        ],
                        { fontSize: '100', color: 'text-muted' },
                      ),
                    ]),
                  ],
                },
                {
                  type: 'Row',
                  props: {
                    minWidth: '20px',
                    height: '20px',
                    px: '150',
                    r: 'pill',
                    bg: 'warning-soft',
                    color: 'warning-text',
                    ax: 'center',
                    ay: 'center',
                    flexShrink: '0',
                  },
                  children: [text([{ $: `'' + count(${M}.requests)` }], { fontSize: '50', fontWeight: 'semibold' })],
                },
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: 'local.showRequests' },
            then: {
              type: 'Column',
              props: { px: '100', pb: '100' },
              children: [{ type: '$each', props: { items: { $: `${M}.requests` }, as: 'c' }, children: [requestRow] }],
            },
          },
        },
      ],
    },
  },
};

const noConversations: SchemaNode = {
  type: 'Column',
  props: { ax: 'center', gap: 'related', /* pinned: no family: empty-state box */ px: '500', py: '800' },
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
      props: { gap: 'lines' },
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
        else: {
          type: '$if',
          props: { condition: { $: `count(${M}.requests) == 0` }, then: noConversations },
        },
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
      condition: {
        $: "indexOf(local.chosen, did) < 0 && (trim(local.find) == '' || contains(person.name, trim(local.find)))",
      },
      then: {
        type: 'we-button',
        props: {
          variant: 'bare',
          width: '100%',
          onClick: [
            { $setLocal: 'chosen', value: { $: 'concat(local.chosen, [did])' } },
            { $setLocal: 'find', value: '' },
          ],
        },
        children: [
          {
            type: 'Row',
            props: {
              width: '100%',
              gap: 'peers',
              px: '200',
              py: 'item',
              ay: 'center',
              r: '500',
              textAlign: 'left',
              hoverProps: { bg: 'surface-hover' },
            },
            children: [
              face('did', '950'),
              {
                type: 'Column',
                props: { flex: '1', minWidth: '0' },
                children: [
                  text([{ $: 'person.name' }], { fontSize: '200', fontWeight: 'medium', truncate: true }),
                  text([{ $: `join(${SHARED('did')}.map(s, s.name), ' · ')` }], {
                    fontSize: '100',
                    color: 'text-muted',
                    truncate: true,
                  }),
                ],
              },
              icon('plus', { size: 'xs', color: 'text-muted' }),
            ],
          },
        ],
      },
    },
  },
]);

/** Who is chosen so far, each a chip with a way to take them off, inside the To field. */
const chosenChip: SchemaNode = withPerson('did', [
  {
    type: 'we-tag',
    props: {
      dismissible: true,
      bg: 'selected',
      color: 'on-selected',
      onClose: { $setLocal: 'chosen', value: { $: 'without(local.chosen, did)' } },
    },
    children: [face('did', '400'), { $: 'person.name' }],
  },
]);

/** A note under the list, with the glyph that says what it is about. */
const note = (glyph: string, words: string): SchemaNode => ({
  type: 'Row',
  props: { gap: 'related', ay: 'center', color: 'text-muted' },
  children: [icon(glyph, { size: 'xs' }), text([words], { fontSize: '100' })],
});

/**
 * New message: the people to write to, chosen by name from everybody the person shares a space with,
 * each a chip in the To field. One person opens the conversation with them; more start a group.
 */
const newMessage: SchemaNode = formModal({
  open: { $: 'local.picking' },
  close: { $setLocal: 'picking', value: false },
  title: 'New message',
  size: 'sm',
  localState: {
    chosen: { type: 'array', initial: [] },
    find: { type: 'string', initial: '' },
  },
  submitLabel: 'Start conversation',
  disabled: { $: 'count(local.chosen) == 0' },
  submit: { $invoke: `${M}.start`, args: [{ $: 'local.chosen' }] },
  children: [
    {
      type: 'Column',
      props: { gap: 'peers' },
      children: [
        {
          type: 'we-input',
          props: {
            label: 'To',
            placeholder: { $: "count(local.chosen) == 0 ? 'Find somebody in your spaces' : ''" },
            value: { $: 'local.find' },
            autofocus: true,
            onInput: { $setLocal: 'find', value: { $: 'event.detail' } },
          },
          children: [
            {
              type: 'Row',
              slot: 'start',
              props: { gap: 'tight', ay: 'center', wrap: true },
              children: [
                text(['To'], { fontSize: '200', color: 'text-muted', pr: '100' }),
                { type: '$each', props: { items: { $: 'local.chosen' }, as: 'did' }, children: [chosenChip] },
              ],
            },
          ],
        },
        sectionLabel(['People you share a space with']),
        {
          type: '$if',
          props: {
            condition: { $: `count(${M}.people) > 0` },
            then: {
              type: 'Column',
              props: { gap: 'lines', maxHeight: '320px', overflowY: 'auto' },
              children: [
                { type: '$each', props: { items: { $: `${M}.people` }, as: 'did' }, children: [personChoice] },
              ],
            },
            else: text(['Nobody else is in your spaces yet.'], { fontSize: '200', color: 'text-muted' }),
          },
        },
        note('users-three', 'Three or more people makes a group.'),
        note('lock-simple', 'Only the people in it can read it. It isn’t part of any space.'),
      ],
    },
  ],
});

const listHeader: SchemaNode = {
  type: 'Row',
  props: { ay: 'center', gap: 'related', px: '100' },
  children: [
    // A phone's page title is larger, with nothing else at the top of the window to say where this is.
    text(['Messages'], { tag: 'h1', flex: '1', fontSize: { $: `${WIDE} ? '500' : '28px'` }, fontWeight: 'medium' }),
    {
      type: 'we-button',
      props: {
        size: 'sm',
        variant: 'ghost',
        label: 'New message',
        color: 'text-muted',
        onClick: [{ $setLocal: 'picking', value: true }, { $invoke: `${M}.refreshPeople` }],
      },
      children: [icon('note-pencil')],
    },
  ],
};

const search: SchemaNode = {
  type: 'we-input',
  props: {
    label: 'Search',
    placeholder: 'Search people and messages',
    value: { $: 'local.search' },
    onInput: { $setLocal: 'search', value: { $: 'event.detail' } },
  },
  children: [{ type: 'we-icon', slot: 'start', props: { name: 'magnifying-glass', color: 'text-faint', mr: '200' } }],
};

/**
 * The list: conversations, then the requests. Where there is room the requests are one row until
 * opened; where there is not, each is a row among the conversations, said to be a request.
 */
const listPane = (props: Record<string, SchemaProp>): SchemaNode => ({
  type: 'Column',
  props: { gap: 'peers', /* pinned: no family: pane inset */ px: '300', py: '400', ...props },
  children: [
    listHeader,
    search,
    {
      type: 'Column',
      props: { gap: 'lines' },
      children: [
        conversationList,
        {
          type: '$if',
          props: {
            condition: { $: WIDE },
            then: requestsRow,
            else: { type: '$each', props: { items: { $: `${M}.requests` }, as: 'c' }, children: [requestRow] },
          },
        },
      ],
    },
  ],
});

// ── The conversation open ───────────────────────────────────────────────────────────────────────

/**
 * What can be done to a line: react, and for one's own, change or take it back. Shown while the
 * pointer is over the line or the way in has focus, and kept in place otherwise, so its menu stays
 * open when the pointer goes into it.
 */
const lineActions: SchemaNode = {
  type: 'we-popover',
  props: { placement: { $: "line.mine ? 'bottom-end' : 'bottom-start'" } },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: {
        size: 'xs',
        variant: 'ghost',
        label: 'Message actions',
        color: 'text-faint',
        opacity: { $: "local.hover == line.key ? '1' : '0'" },
        focusProps: { opacity: '1' },
      },
      children: [icon('dots-three')],
    },
    {
      type: 'div',
      slot: 'content',
      children: [
        {
          type: 'Column',
          props: { bg: 'surface-raised', r: 'surface', p: '200', gap: 'related', shadow: 'lg', minWidth: '200px' },
          children: [
            {
              type: 'Row',
              props: { gap: 'tight', ax: 'center' },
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
  props: { gap: 'related', width: '100%', maxWidth: '520px' },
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

/** Where a day begins: its name, in a quiet pill across the middle. */
const dayHeading: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'line.newDay' },
    then: {
      type: 'Row',
      props: {
        width: '100%',
        ax: 'center',
        /* pinned: no family: day divider spacing */ pt: '300',
        /* pinned: no family: day divider spacing */ pb: '200',
      },
      children: [
        {
          type: 'Row',
          props: {
            /* pinned: no family: pill inset */ px: '300',
            py: '50',
            r: 'pill',
            bg: 'surface-raised',
            color: 'text-muted',
          },
          children: [{ type: 'we-timestamp', props: { value: { $: 'line.sentAt' }, dayLabel: true, fontSize: '50' } }],
        },
      ],
    },
  },
};

/** Who said a run of lines and when, over its first: other people's runs only. */
const runHeading: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: '!line.mine && line.firstOfRun' },
    then: withPerson(
      'line.from',
      [
        {
          type: 'Row',
          props: { gap: '150', ay: 'baseline', pl: '750', /* pinned: no family: sender line spacing */ pt: '200' },
          children: [
            text([{ $: 'sender.name' }], { fontSize: '50', fontWeight: 'medium', color: 'text-muted' }),
            {
              type: 'we-timestamp',
              props: {
                value: { $: 'line.sentAt' },
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
                fontSize: '50',
                color: 'text-faint',
              },
            },
          ],
        },
      ],
      'sender',
    ),
  },
};

/** The bubble: other people's on the raised surface, this person's in the accent, a tail on a run's last. */
const bubble: SchemaNode = {
  type: 'Column',
  props: {
    /* pinned: no family: message bubble inset */ px: '300',
    /* pinned: no family: message bubble inset */ py: '200',
    r: '500',
    rbl: { $: "!line.mine && line.lastOfRun ? '100' : '500'" },
    rbr: { $: "line.mine && line.lastOfRun ? '100' : '500'" },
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
        else: text([{ $: 'line.text' }], { fontSize: '200', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }),
      },
    },
  ],
};

/** The reactions on a line, as small pills over the foot of its bubble. */
const reactions: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(line.reactions) > 0' },
    then: {
      type: 'Row',
      props: {
        gap: 'tight',
        wrap: true,
        mt: '-150',
        px: '200',
        position: 'relative',
        ax: { $: "line.mine ? 'end' : 'start'" },
        pl: { $: "line.mine ? '200' : '52px'" },
      },
      children: [
        {
          type: '$each',
          props: { items: { $: 'line.reactions' }, as: 'r' },
          children: [
            {
              type: 'we-button',
              props: {
                variant: 'bare',
                pressed: { $: 'r.mine' },
                label: { $: "'React ' + r.emoji" },
                text: { $: "r.emoji + ' ' + r.count" },
                height: '20px',
                px: '150',
                r: 'pill',
                fontSize: '50',
                bg: { $: "r.mine ? 'selected' : 'surface'" },
                color: { $: "r.mine ? 'on-selected' : 'text'" },
                border: { $: "r.mine ? '1px solid accent-border' : '1px solid border'" },
                onClick: { $invoke: `${M}.react`, args: [{ $: 'line.key' }, { $: 'r.emoji' }] },
              },
            },
          ],
        },
      ],
    },
  },
};

/** One line: a day heading where a day begins, who and when over a run, and the bubble on its side. */
const lineRow: SchemaNode = {
  type: 'Column',
  props: {
    width: '100%',
    gap: 'lines',
    onMouseEnter: { $setLocal: 'hover', value: { $: 'line.key' } },
    onMouseLeave: {
      $if: { condition: { $: 'local.hover == line.key' }, then: { $setLocal: 'hover', value: '' } },
    },
  },
  children: [
    dayHeading,
    runHeading,
    {
      type: '$if',
      props: {
        condition: { $: 'local.editing == line.key' },
        then: { type: 'Row', props: { width: '100%', ax: 'end' }, children: [editor] },
        else: {
          type: 'Row',
          props: { width: '100%', gap: '150', ay: 'center', ax: { $: "line.mine ? 'end' : 'start'" } },
          children: [
            // Their face beside the first of a run; room for it beside the rest, so a run lines up.
            {
              type: '$if',
              props: {
                condition: { $: '!line.mine' },
                then: {
                  type: '$if',
                  props: {
                    condition: { $: 'line.firstOfRun' },
                    then: withPerson('line.from', [face('line.from', '750', { alignSelf: 'start', mt: '50' })]),
                    else: { type: 'Column', props: { width: '30px', flexShrink: '0' } },
                  },
                },
              },
            },
            // The way to act on a line sits on the side of it away from the edge it hangs from.
            { type: '$if', props: { condition: { $: 'line.mine && !line.deleted' }, then: lineActions } },
            { type: 'Row', props: { maxWidth: '72%', minWidth: '0' }, children: [bubble] },
            { type: '$if', props: { condition: { $: '!line.mine && !line.deleted' }, then: lineActions } },
          ],
        },
      },
    },
    reactions,
    {
      type: '$if',
      props: {
        condition: { $: 'line.edited || line.failed' },
        then: text([{ $: "line.failed ? 'Not delivered' : 'Edited'" }], {
          fontSize: '50',
          color: { $: "line.failed ? 'danger' : 'text-faint'" },
          textAlign: { $: "line.mine ? 'right' : 'left'" },
          pl: { $: "line.mine ? '0' : '44px'" },
        }),
      },
    },
  ],
};

/** The emoji to put in the line being written, from a press beside it. */
const emojiPicker: SchemaNode = {
  type: 'we-popover',
  props: { placement: 'top-end' },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { variant: 'ghost', size: 'sm', label: 'Emoji', color: 'text-muted' },
      children: [icon('smiley')],
    },
    {
      type: 'div',
      slot: 'content',
      children: [
        {
          type: 'Row',
          props: { bg: 'surface-raised', r: 'surface', p: '200', gap: 'tight', shadow: 'lg' },
          children: COMPOSER_EMOJI.map((emoji) => ({
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'ghost',
              label: `Add ${emoji}`,
              text: emoji,
              onClick: { $setLocal: 'draft', value: { $: `local.draft + '${emoji}'` } },
            },
          })),
        },
      ],
    },
  ],
};

/** What to say, and the way to say it: Enter sends, Shift+Enter is left to the field. */
const composer: SchemaNode = {
  type: 'Row',
  props: { gap: 'related', ay: 'center', /* pinned: no family: composer inset wider than bar */ px: '500', py: '400' },
  children: [
    {
      type: 'we-input',
      props: {
        label: 'Message',
        placeholder: {
          $: `${OPEN}.title != '' ? 'Message ' + ${OPEN}.title : 'Message ' + ${FIRST('person.name')}`,
        },
        flex: '1',
        size: 'lg',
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
    emojiPicker,
    {
      type: 'we-button',
      props: {
        variant: 'solid',
        size: 'lg',
        label: 'Send',
        width: '42px',
        p: '0',
        r: '500',
        disabled: { $: "trim(local.draft) == ''" },
        onClick: [
          { $invoke: `${M}.send`, args: [{ $: 'local.draft' }] },
          { $setLocal: 'draft', value: '' },
        ],
      },
      children: [icon('paper-plane-tilt')],
    },
  ],
};

/** A request opened: say what it is, and answer it, before anything can be said back. */
const requestBanner: SchemaNode = {
  type: 'Column',
  props: { /* pinned: no family: banner inset */ px: '500', py: '400' },
  children: [
    {
      type: 'Row',
      props: {
        gap: 'peers',
        p: '400',
        r: '500',
        bg: 'warning-soft',
        border: '1px solid warning-border',
        ay: 'start',
        wrap: true,
      },
      children: [
        icon('envelope-simple', { color: 'warning-text', size: 'md' }),
        {
          type: 'Column',
          props: { flex: '1', minWidth: '240px', gap: 'tight' },
          children: [
            text([{ $: `${FIRST('person.name')} + ' wants to message you'` }], {
              fontSize: '200',
              fontWeight: 'medium',
            }),
            text(['You don’t share a space. They won’t see that you’ve read this unless you accept.'], {
              fontSize: '200',
              color: 'text-muted',
            }),
            {
              type: 'Row',
              props: { gap: 'related', ax: 'end', /* pinned: no family: space above an action row */ pt: '200' },
              children: [
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'ghost',
                    tone: 'danger',
                    text: 'Block',
                    onClick: { $invoke: `${M}.block`, args: [{ $: `${OPEN}.key` }] },
                  },
                  children: [{ type: 'we-icon', slot: 'start', props: { name: 'prohibit' } }],
                },
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'ghost',
                    text: 'Delete',
                    onClick: { $invoke: `${M}.decline`, args: [{ $: `${OPEN}.key` }] },
                  },
                },
                {
                  type: 'we-button',
                  props: {
                    size: 'sm',
                    variant: 'solid',
                    text: 'Accept',
                    onClick: { $invoke: `${M}.accept`, args: [{ $: `${OPEN}.key` }] },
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

/** Under who it is with: the spaces they share, where they share any; that they share none; a group's size. */
const subtitle: SchemaNode = text(
  [
    {
      $: `c.state == 'request' ? 'You don’t share a space' : ${GROUP('c')} ? count(c.members) + ' people' : count(${SHARED('c.others[0]')}) > 0 ? 'In ' + ${NAMES_OF(SHARED('c.others[0]'))} : 'You don’t share a space'`,
    },
  ],
  { fontSize: '100', color: 'text-muted', truncate: true },
);

const conversationHeader = (back: boolean): SchemaNode =>
  withPerson('c.others[0]', [
    {
      type: 'Row',
      props: {
        gap: 'peers',
        /* pinned: no family: header inset wider than bar */ px: '500',
        py: 'bar',
        minHeight: '64px',
        ay: 'center',
        borderBottom: '1px solid border',
      },
      children: [
        ...(back
          ? [
              {
                type: 'we-button',
                props: { size: 'sm', variant: 'ghost', label: 'Back', onClick: { $invoke: `${M}.close` } },
                children: [icon('caret-left')],
              } as SchemaNode,
            ]
          : []),
        {
          type: '$if',
          props: { condition: { $: GROUP('c') }, then: groupFace('c'), else: face('c.others[0]', '950') },
        },
        {
          type: 'Column',
          props: { flex: '1', minWidth: '0' },
          children: [
            text([{ $: NAME_OF('c') }], { tag: 'h2', fontSize: '300', fontWeight: 'medium', truncate: true }),
            subtitle,
          ],
        },
        ...(back
          ? []
          : [
              {
                type: '$if',
                props: {
                  condition: { $: `${ROOMY} && c.state != 'request'` },
                  then: {
                    type: 'we-button',
                    props: {
                      variant: 'ghost',
                      size: 'sm',
                      label: 'Details',
                      pressed: { $: 'local.info' },
                      bg: { $: "local.info ? 'surface-raised' : 'transparent'" },
                      onClick: { $setLocal: 'info', value: { $: '!local.info' } },
                    },
                    children: [icon('info')],
                  },
                },
              } as SchemaNode,
            ]),
      ],
    },
  ]);

const conversationPane = (props: Record<string, SchemaProp>, back: boolean): SchemaNode => ({
  type: 'Column',
  props: { height: '100%', minWidth: '0', bg: 'page', ...props },
  children: [
    {
      type: '$each',
      props: { items: { $: `${OPEN} ? [${OPEN}] : []` }, as: 'c' },
      children: [
        conversationHeader(back),
        {
          // Resting at the newest line, and kept there as lines arrive.
          type: 'we-scroll-area',
          props: { flex: '1', minHeight: '0', width: '100%', pin: 'end' },
          children: [
            {
              type: 'Column',
              props: { gap: 'tight', /* pinned: no family: page body */ px: '500', py: '400' },
              children: [{ type: '$each', props: { items: { $: `${M}.lines` }, as: 'line' }, children: [lineRow] }],
            },
          ],
        },
        withPerson('c.others[0]', [
          { type: '$if', props: { condition: { $: "c.state == 'request'" }, then: requestBanner, else: composer } },
        ]),
      ],
    },
  ],
});

/** A space beside its name, a press away. */
const sharedSpaceRow: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    width: '100%',
    onClick: { $invoke: 'navigation.navigateToSpace', args: [{ $: 's.spaceId' }] },
  },
  children: [
    {
      type: 'Row',
      props: {
        width: '100%',
        gap: 'peers',
        px: '200',
        py: 'item',
        r: '400',
        ay: 'center',
        hoverProps: { bg: 'surface-hover' },
      },
      children: [
        {
          type: 'we-avatar',
          props: {
            image: { $: 's.avatar' },
            initials: { $: 's.name' },
            hash: { $: 's.id' },
            hue: { $: 's.hue' },
            shape: 'tile',
            fill: 'vivid',
            size: '700',
          },
        },
        text([{ $: 's.name' }], { fontSize: '200', truncate: true, flex: '1', textAlign: 'left' }),
      ],
    },
  ],
};

/** A member of a group, by face and name. */
const memberRow: SchemaNode = withPerson('did', [
  {
    type: 'Row',
    props: { gap: 'peers', px: '200', py: 'item', ay: 'center' },
    children: [face('did', '700'), text([{ $: 'person.name' }], { fontSize: '200', truncate: true })],
  },
]);

/**
 * What is known about the conversation open, beside it: who it is with, the spaces they share with
 * this person (or who is in a group), that nobody else can read it, and the way to block them.
 */
const detailsPane: SchemaNode = {
  type: 'Column',
  props: {
    width: '300px',
    flexShrink: '0',
    height: '100%',
    overflowY: 'auto',
    borderLeft: '1px solid border',
    bg: 'page',
  },
  children: [
    {
      type: '$each',
      props: { items: { $: `${OPEN} ? [${OPEN}] : []` }, as: 'c' },
      children: [
        withPerson('c.others[0]', [
          {
            type: 'Column',
            props: { gap: 'region', px: 'gutter', py: '600' },
            children: [
              {
                type: 'Column',
                props: { ax: 'center', gap: 'related' },
                children: [
                  {
                    type: '$if',
                    props: { condition: { $: GROUP('c') }, then: groupFace('c'), else: face('c.others[0]', '1800') },
                  },
                  text([{ $: NAME_OF('c') }], { fontSize: '300', fontWeight: 'medium', textAlign: 'center' }),
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: GROUP('c') },
                  then: {
                    type: 'Column',
                    props: { gap: 'tight' },
                    children: [
                      sectionLabel(['People'], { px: '200' }),
                      { type: '$each', props: { items: { $: 'c.others' }, as: 'did' }, children: [memberRow] },
                    ],
                  },
                  else: {
                    type: '$if',
                    props: {
                      condition: { $: `count(${SHARED('c.others[0]')}) > 0` },
                      then: {
                        type: 'Column',
                        props: { gap: 'tight' },
                        children: [
                          sectionLabel(['Spaces you share'], { px: '200' }),
                          {
                            type: '$each',
                            props: { items: { $: SHARED('c.others[0]') }, as: 's' },
                            children: [sharedSpaceRow],
                          },
                        ],
                      },
                    },
                  },
                },
              },
              {
                type: 'Column',
                props: { gap: 'related' },
                children: [
                  sectionLabel(['Privacy'], { px: '200' }),
                  {
                    type: 'Row',
                    props: { gap: 'related', px: '200', ay: 'start', color: 'text-muted' },
                    children: [
                      icon('lock-simple', { size: 'xs', mt: '50' }),
                      text(
                        [
                          {
                            $: `${GROUP('c')} ? 'Only the people in it can read this. It isn’t part of any space.' : 'Only you and ' + ${FIRST('person.name')} + ' can read this. It isn’t part of any space.'`,
                          },
                        ],
                        { fontSize: '200' },
                      ),
                    ],
                  },
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: `!${GROUP('c')}` },
                  then: {
                    type: 'Row',
                    children: [
                      {
                        type: 'we-button',
                        props: {
                          variant: 'ghost',
                          tone: 'danger',
                          text: { $: `'Block ' + ${FIRST('person.name')}` },
                          onClick: { $invoke: `${M}.block`, args: [{ $: 'c.key' }] },
                        },
                        children: [{ type: 'we-icon', slot: 'start', props: { name: 'prohibit' } }],
                      },
                    ],
                  },
                },
              },
            ],
          },
        ]),
      ],
    },
  ],
};

const nothingOpen: SchemaNode = {
  type: 'Column',
  props: { flex: '1', height: '100%', ax: 'center', ay: 'center', gap: 'related', p: '600', bg: 'page' },
  children: [
    icon('chats-circle', { size: 'xl', color: 'text-faint' }),
    text(['Choose a conversation, or start a new one.'], { fontSize: '200', color: 'text-muted' }),
  ],
};

const unsupported: SchemaNode = {
  type: 'Column',
  props: { width: '100%', height: '100%', ax: 'center', ay: 'center', gap: 'related', p: '600', bg: 'page' },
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
 * is room the conversation opens beside the list, with what is known about it beside that; where there
 * is not, it takes the whole window, the app's chrome too, with the way back. A node with no way to
 * carry messages says so.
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
    hover: { type: 'string', initial: '' },
    picking: { type: 'boolean', initial: false },
    search: { type: 'string', initial: '' },
    showRequests: { type: 'boolean', initial: false },
    info: { type: 'boolean', initial: true },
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
                  width: '340px',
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
                {
                  type: '$if',
                  props: {
                    condition: { $: `${ROOMY} && local.info && ${OPEN} && ${OPEN}.state != 'request'` },
                    then: detailsPane,
                  },
                },
              ],
            },
            else: {
              type: '$if',
              props: {
                condition: { $: OPEN },
                // On a phone a conversation has the whole window: the app's bar and tabs give way to it.
                then: conversationPane({ width: '100%', 'data-we-covers-window': 'window' }, true),
                else: listPane({ width: '100%', minHeight: '100%', bg: 'page' }),
              },
            },
          },
        },
      },
    },
    newMessage,
  ],
};

/** How many conversations a quick look shows before "Open Messages". */
const QUICK = 4;

/** A press in a quick look that goes to the page: it takes the popover with it (`data-popover-dismiss`). */
const leaving = (node: SchemaNode): SchemaNode => ({
  type: 'div',
  props: { 'data-popover-dismiss': 'true', style: { display: 'contents' } },
  children: [node],
});

/** What opens the page, on the conversation `key` when there is one, then whatever the rail asks after. */
const toPage = (after: SchemaProp[], key?: string): SchemaProp[] => [
  ...(key ? [{ $invoke: `${M}.open`, args: [{ $: key }] }] : []),
  { $invoke: 'weApp.apps.deactivateApp' },
  { $invoke: 'shell.openView', args: ['messages'] },
  ...after,
];

/** One conversation in a quick look: the list's row, pressed to open it on the page. */
const quickRow = (after: SchemaProp[]): SchemaNode =>
  withPerson('c.others[0]', [
    leaving({
      type: 'we-button',
      props: { variant: 'bare', width: '100%', onClick: toPage(after, 'c.key') },
      children: [
        {
          type: 'Row',
          props: {
            width: '100%',
            gap: 'peers',
            px: '250',
            py: '250',
            ay: 'center',
            textAlign: 'left',
            r: '500',
            hoverProps: { bg: 'surface-hover' },
          },
          children: [
            {
              type: '$if',
              props: { condition: { $: GROUP('c') }, then: groupFace('c'), else: face('c.others[0]', '950') },
            },
            {
              type: 'Column',
              props: { flex: '1', minWidth: '0', gap: 'lines' },
              children: [
                {
                  type: 'Row',
                  props: { gap: 'related', ay: 'baseline' },
                  children: [
                    text([{ $: NAME_OF('c') }], { flex: '1', truncate: true, fontSize: '200', fontWeight: 'medium' }),
                    {
                      type: 'we-timestamp',
                      props: { value: { $: 'c.lastSentAt' }, glance: true, fontSize: '50', color: 'text-faint' },
                    },
                  ],
                },
                lastLine('c'),
              ],
            },
            { type: '$if', props: { condition: { $: 'c.unreadCount > 0' }, then: unreadPill('c.unreadCount') } },
          ],
        },
      ],
    }),
  ]);

/** Requests, as one row that opens them on the page: how many, and that they wait on an answer. */
const quickRequests = (after: SchemaProp[]): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `count(${M}.requests) > 0` },
    then: leaving({
      type: 'we-button',
      props: { variant: 'bare', width: '100%', onClick: toPage(after, `${M}.requests[0].key`) },
      children: [
        {
          type: 'Row',
          props: {
            width: '100%',
            gap: 'peers',
            px: '250',
            py: '250',
            ay: 'center',
            r: '500',
            color: 'warning-text',
            hoverProps: { bg: 'surface-hover' },
          },
          children: [
            iconDisc({
              icon: 'envelope-simple',
              color: 'warning-text',
              bg: 'warning-soft',
              size: '38px',
              iconSize: 'sm',
            }),
            text(
              [
                {
                  $: `count(${M}.requests) == 1 ? '1 message request' : count(${M}.requests) + ' message requests'`,
                },
              ],
              { flex: '1', fontSize: '200', fontWeight: 'medium' },
            ),
            icon('caret-right', { size: 'xs' }),
          ],
        },
      ],
    }),
  },
});

/**
 * Messages at a glance, beside the rail button that opens the page: the newest conversations, any
 * requests, and the way to the page. A node that cannot carry messages says so, as the page does.
 * Looking at it reads nothing: what waits stays waiting until the conversation is opened.
 *
 * `after` runs after any press that goes to the page (closing a phone's rail, say).
 */
export function messagesQuickLook(after: SchemaProp[] = []): SchemaNode {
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
        children: [text(['Messages'], { flex: '1', fontSize: '300', fontWeight: 'medium' })],
      },
      {
        type: '$if',
        props: {
          condition: { $: `!${M}.supported` },
          then: {
            type: 'Column',
            props: { ax: 'center', gap: 'related', /* pinned: no family: empty-state box */ px: '500', py: '700' },
            children: [
              icon('chat-circle-slash', { size: 'lg', color: 'text-faint' }),
              text(['Messages aren’t available on this node yet'], { fontSize: '200', fontWeight: 'medium' }),
              text(['This node has no way to carry messages between people.'], {
                fontSize: '200',
                color: 'text-muted',
                textAlign: 'center',
              }),
            ],
          },
          else: {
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
              quickRequests(after),
              {
                type: '$each',
                props: { items: { $: `slice(${M}.conversations, 0, ${QUICK})` }, as: 'c' },
                children: [quickRow(after)],
              },
              {
                type: '$if',
                props: {
                  condition: { $: `count(${M}.conversations) + count(${M}.requests) == 0` },
                  then: {
                    type: 'Column',
                    props: { ax: 'center', /* pinned: no family: empty-state box */ px: '500', py: '700' },
                    children: [text(['No conversations yet.'], { fontSize: '200', color: 'text-muted' })],
                  },
                },
              },
            ],
          },
        },
      },
      {
        type: 'Row',
        props: { px: 'bar', py: 'bar', borderTop: '1px solid border', flexShrink: '0' },
        children: [
          leaving({
            type: 'we-button',
            props: {
              variant: 'bare',
              color: 'accent-text',
              fontSize: '200',
              gap: 'tight',
              ay: 'center',
              onClick: toPage(after),
            },
            children: ['Open Messages', { type: 'we-icon', props: { name: 'caret-right', size: 'xs' } }],
          }),
        ],
      },
    ],
  };
}
