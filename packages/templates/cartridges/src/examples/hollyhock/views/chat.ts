/**
 * Chat: a channel (`?id=`), its messages grouped by sender with the newest at the bottom, and the box
 * to write in. A message's thread (`&thread=`) opens beside it. With nothing chosen a phone lists the
 * channels; a wider screen opens the first. Only the open channel's messages are read, the newest
 * first and a page at a time, so a busy space costs no more here than a quiet one.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { EVENT_INCLUDE, messageGroup } from '../parts.ts';
import {
  $,
  addChannel,
  avatar,
  CHANNELS,
  col,
  each,
  go,
  icon,
  PEOPLE_QUERIES,
  popover,
  press,
  profile,
  reactions,
  row,
  secondary,
  SIGNAL_QUERIES,
  t,
  when,
} from '../ui.ts';

/**
 * The channel on screen, by id: the one in the address, the one the message in the address was said in
 * (this view is also a message's own page), or the first.
 */
const ROOM_ID = `(!navigation.params.id ? first(local.rooms).id : find(local.rooms, { id: navigation.params.id }) ? navigation.params.id : first(local.opened).partOf)`;
const ROOM = `find(local.rooms, { id: ${ROOM_ID} })`;
/** The message whose thread is open: the one asked for, or the one this is the page of. */
const THREAD = '(navigation.params.thread ?? (count(local.opened) > 0 ? navigation.params.id : null))';

/** How many messages are read at first, and again each time somebody asks for earlier ones. */
const PAGE = 100;

/** The page read, newest first, turned to read downwards. */
const MESSAGES =
  "reverse(local.messages).filter(m, (!local.searching || trim(local.find ?? '') == '' || contains(m.textContent, trim(local.find)))" +
  ' && (!local.pinnedOnly || local.pinned.exists(l, l.node == m.id)))';

/** A header button that turns a boolean local on and off, filled while it is on. */
const toggleButton = (
  name: string,
  label: string,
  local: string,
  alsoOnOff: Record<string, unknown>[] = [],
): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: $(`local.${local} ? 'soft' : 'ghost'`),
    size: 'sm',
    square: true,
    label,
    onClick: [{ $setLocal: local, value: $(`!local.${local}`) }, ...alsoOnOff] as unknown as SchemaNode,
  },
  children: [icon(name, { size: 'sm', color: $(`local.${local} ? 'accent-text' : 'text-muted'`) })],
});

const header: SchemaNode = row(
  {
    flex: '0 0 auto',
    height: '64px',
    /* pinned: channel header's inset, wider than a bar */ px: '500',
    gap: 'peers',
    ay: 'center',
    borderBottom: '1px solid border',
    bg: 'page',
  },
  press(
    go('~/chat', '{}'),
    { display: 'flex', mdUpProps: { display: 'none' } },
    [icon('caret-left', { color: 'text-muted' })],
    'All channels',
  ),
  t({ fontSize: '500', color: 'text-faint' }, '#'),
  t({ fontSize: '400', fontWeight: 'bold', truncate: true }, $('room.title')),
  when(
    'room.description',
    row(
      {
        /* pinned: gap after the divider rule */ pl: '300',
        borderLeft: '1px solid border',
        minWidth: '0',
        flex: '1',
        display: 'none',
        mdUpProps: { display: 'flex' },
      },
      t({ fontSize: '200', color: 'text-muted', truncate: true }, $('room.description')),
    ),
    row({ flex: '1' }),
  ),
  row(
    {
      gap: 'related',
      ay: 'center',
      pl: '100',
      /* pinned: pill chip's inset */ pr: '300',
      height: '32px',
      r: 'pill',
      border: '1px solid border',
      flex: '0 0 auto',
    },
    {
      type: 'AvatarStack',
      props: {
        avatars: $(`slice(presence.online, 0, 3).map(p, { image: ${profile('p.did')}.avatar, hash: p.did })`),
        size: 'xs',
        max: 3,
      },
    },
    t({ fontSize: '200', fontWeight: 'semibold', color: 'text-muted' }, $('count(identity.memberDids)')),
  ),
  when(
    'local.searching',
    col(
      { width: '220px' },
      {
        type: 'we-input',
        props: {
          size: 'sm',
          autofocus: true,
          placeholder: 'Search this channel',
          value: $('local.find'),
          onInput: { $setLocal: 'find', value: $('arg.detail') },
          onKeyDown: {
            $if: {
              condition: $("arg.detail.key == 'Escape'"),
              then: [
                { $setLocal: 'find', value: '' },
                { $setLocal: 'searching', value: false },
              ],
            },
          },
        },
      },
    ),
  ),
  toggleButton('magnifying-glass', 'Search', 'searching', [{ $setLocal: 'find', value: '' }]),
  toggleButton('push-pin', 'Pinned messages', 'pinnedOnly'),
);

/** The send: a message in the room, its pictures as blocks, the people it names as mentions. */
const SEND = [
  {
    $invoke: 'ops.core.createPost',
    args: [
      $(
        "{ root: { kind: 'message', mode: 'document', textContent: trim(local.draft ?? '') }, blocks: (local.images ?? []).map(i, { key: i.fileToken, entity: 'ImageBlock', fields: { src: i, altText: '' } }), mentions: distinct(local.mentions ?? []), container: room.id }",
      ),
    ],
    onSuccess: [
      { $setLocal: 'draft', value: '' },
      { $setLocal: 'images', value: [] },
      { $setLocal: 'mentions', value: [] },
    ],
  },
];
const CAN_SEND = "trim(local.draft ?? '') != '' || count(local.images ?? []) > 0";

const firstName = (who: string) => `first(split(${profile(who)}.name, ' '))`;

/** The word being typed, and, while it starts with an @, the people whose name begins that way. */
const TYPED = "(endsWith(local.draft ?? '', ' ') ? '' : last(split(local.draft ?? '', ' ')) ?? '')";
const NAMED = `(startsWith(${TYPED}, '@') ? slice(identity.memberDids.filter(d, !(d in identity.ownDids) && startsWith(lower('@' + ${profile('d')}.name), lower(${TYPED}))), 0, 6) : [])`;

/** Finish the @ being typed with somebody's name, and say it is them. */
const nameThem = (who: string) => [
  // Before the draft changes, which is what says who the list offers.
  { $setLocal: 'mentions', value: $(`concat(local.mentions ?? [], [${who}])`) },
  {
    $setLocal: 'draft',
    value: $(
      `join(concat(slice(split(local.draft, ' '), 0, count(split(local.draft, ' ')) - 1), ['@' + ${firstName(who)}]), ' ') + ' '`,
    ),
  },
];

const composer = (placeholder: string): SchemaNode =>
  col(
    {
      flex: '0 0 auto',
      /* pinned: composer's inset, wider than a bar */ px: '500',
      pb: '400',
      pt: '100',
      gap: 'related',
    },
    when(
      `count(${NAMED}) > 0`,
      col(
        {
          width: '280px',
          maxWidth: '100%',
          p: '100',
          bg: 'surface-raised',
          r: 'surface',
          shadow: 'lg',
          border: '1px solid border',
        },
        each(
          NAMED,
          'who',
          press(
            nameThem('who'),
            {
              width: '100%',
              gap: 'related',
              ay: 'center',
              px: '200',
              py: 'item',
              r: '300',
              hoverProps: { bg: 'item-hover' },
            },
            [avatar('who', 'xs'), t({ fontSize: '200', fontWeight: 'medium' }, $(`${profile('who')}.name`))],
          ),
        ),
      ),
    ),
    when(
      'count(local.images ?? []) > 0',
      row(
        { gap: 'related', wrap: true, pl: '200' },
        each(
          'local.images',
          'img',
          col(
            {
              position: 'relative',
              width: '72px',
              height: '72px',
              r: '400',
              overflow: 'hidden',
              border: '1px solid border',
            },
            {
              type: 'we-image',
              props: { src: $('img.preview'), alt: $('img.name'), fit: 'cover', width: '100%', height: '100%' },
            },
            {
              type: 'we-button',
              props: {
                variant: 'solid',
                size: 'xs',
                square: true,
                r: 'full',
                label: 'Remove picture',
                position: 'absolute',
                top: '4px',
                right: '4px',
                onClick: { $setLocal: 'images', value: $('local.images.filter(i, i.fileToken != img.fileToken)') },
              },
              children: [icon('x', { size: 'xs' })],
            },
          ),
        ),
      ),
    ),
    row(
      {
        gap: 'peers',
        ay: 'center',
        pl: '200',
        pr: '200',
        /* pinned: pill field's inset */ py: '200',
        r: 'pill',
        bg: 'surface',
        border: '1px solid border',
        shadow: 'sm',
        hoverProps: { borderColor: 'border-hover' },
      },
      {
        type: 'we-file-upload',
        props: {
          accept: 'image/*',
          multiple: true,
          forget: true,
          label: 'Attach a picture',
          border: 'none',
          p: '0',
          minHeight: '0',
          width: '32px',
          height: '32px',
          flex: '0 0 auto',
          r: 'full',
          bg: 'surface-sunken',
          ax: 'center',
          ay: 'center',
          hoverProps: { bg: 'surface-active' },
          onChange: { $setLocal: 'images', value: $('concat(local.images ?? [], arg.detail ?? [])') },
        },
        children: [icon('plus', { size: 'sm', color: 'text-muted' })],
      },
      col(
        { flex: '1', minWidth: '0' },
        {
          type: 'we-input',
          props: {
            placeholder: $(placeholder),
            value: $('local.draft'),
            onInput: { $setLocal: 'draft', value: $('arg.detail') },
            onKeyDown: {
              // Enter takes the first name offered while there is one, and sends otherwise.
              $if: {
                condition: $(`(arg.detail.key == 'Enter' || arg.detail.key == 'Tab') && count(${NAMED}) > 0`),
                then: nameThem(`first(${NAMED})`),
                else: {
                  $if: {
                    condition: $(`arg.detail.key == 'Enter' && !arg.detail.shiftKey && (${CAN_SEND})`),
                    then: SEND,
                  },
                },
              },
            },
            bg: 'transparent',
            border: 'none',
            fontSize: '300',
          },
        },
      ),
      popover(
        row(
          { width: '32px', height: '32px', ax: 'center', ay: 'center', r: 'full', hoverProps: { bg: 'item-hover' } },
          icon('at', { size: 'sm', color: 'text-muted' }),
        ),
        {
          type: 'we-menu',
          props: { maxHeight: '320px', overflowY: 'auto' },
          children: [
            each('identity.memberDids.filter(d, !(d in identity.ownDids))', 'who', {
              type: 'we-menu-item',
              props: {
                dismiss: true,
                onSelect: [
                  {
                    $setLocal: 'draft',
                    value: $(`trim((local.draft ?? '') + ' @' + ${firstName('who')}) + ' '`),
                  },
                  { $setLocal: 'mentions', value: $('concat(local.mentions ?? [], [who])') },
                ],
              },
              children: [avatar('who', 'xs', { slot: 'start' }), $(`${profile('who')}.name`)],
            }),
          ],
        },
        { placement: 'top-end', label: 'Mention someone' },
      ),
      popover(
        row(
          { width: '32px', height: '32px', ax: 'center', ay: 'center', r: 'full', hoverProps: { bg: 'item-hover' } },
          icon('smiley', { size: 'sm', color: 'text-muted' }),
        ),
        // Only the reactions drawn as an emoji: one drawn as a glyph has a name, which is not a character.
        {
          type: 'Grid',
          props: {
            columns: 6,
            gap: 'tight',
            p: '200',
            bg: 'surface-raised',
            r: 'surface',
            shadow: 'lg',
            border: '1px solid border',
          },
          children: [
            each('local.signalTypes.filter(s, !s.retired && lower(s.icon) == upper(s.icon))', 'kind', {
              type: 'we-button',
              props: {
                variant: 'ghost',
                size: 'sm',
                square: true,
                label: $('kind.name'),
                onClick: { $setLocal: 'draft', value: $("(local.draft ?? '') + kind.icon") },
              },
              children: [t({ fontSize: '400', lineHeight: 'none' }, $('kind.icon'))],
            }),
          ],
        },
        { placement: 'top-end', label: 'Add an emoji' },
      ),
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          square: true,
          r: 'full',
          label: 'Send',
          disabled: $(`!(${CAN_SEND})`),
          onClick: SEND,
        },
        children: [icon('paper-plane-right', { size: 'sm', weight: 'fill' })],
      },
    ),
  );

/** The messages, the newest at the bottom: the column is laid bottom up, so it opens scrolled there. */
const timeline: SchemaNode = col(
  { flex: '1', minHeight: '0', overflowY: 'auto', reverse: true, /* pinned: room under the last message */ pb: '300' },
  col(
    { width: '100%', /* pinned: room above the channel start */ pt: '500' },
    // Where the channel starts, or a way back towards it.
    when(
      'count(local.messages) >= local.size',
      row(
        { ax: 'center', pb: '400' },
        {
          type: 'we-button',
          props: { variant: 'outline', size: 'sm', onClick: { $setLocal: 'size', value: $(`local.size + ${PAGE}`) } },
          children: ['Earlier messages'],
        },
      ),
      col(
        {
          /* pinned: channel intro's inset */ px: '500',
          /* pinned: channel intro's inset */ pb: '500',
          gap: 'related',
        },
        row(
          { width: '56px', height: '56px', r: '600', bg: 'accent-soft', ax: 'center', ay: 'center' },
          t({ fontSize: '700', color: 'accent-text', fontWeight: 'bold' }, '#'),
        ),
        t({ variant: 'heading-md', fontSize: '600' }, $("'Welcome to #' + room.title")),
        t(
          { fontSize: '200', color: 'text-muted' },
          $("room.description ? room.description : 'This is where it starts. Say something.'"),
        ),
      ),
    ),
    {
      type: '$each',
      props: { items: $(MESSAGES), as: 'message' },
      children: [messageGroup('message', 'prev', 'room.id')],
    },
  ),
);

/** A thread beside the channel: the message it answers and every answer. */
const threadPanel: SchemaNode = col(
  {
    width: '380px',
    flex: '0 0 380px',
    height: '100%',
    borderLeft: '1px solid border',
    bg: 'surface',
    display: 'none',
    lgUpProps: { display: 'flex' },
  },
  row(
    {
      height: '64px',
      flex: '0 0 auto',
      /* pinned: thread header's inset, wider than a bar */ px: '500',
      ay: 'center',
      ax: 'between',
      borderBottom: '1px solid border',
    },
    col(
      {},
      t({ fontSize: '400', fontWeight: 'bold' }, 'Thread'),
      t({ fontSize: '100', color: 'text-muted' }, $("'#' + room.title")),
    ),
    press(
      go('~/chat', '{ id: room.id }'),
      { r: 'full', p: '200', hoverProps: { bg: 'item-hover' } },
      [icon('x', { color: 'text-muted' })],
      'Close the thread',
    ),
  ),
  col(
    { flex: '1', minHeight: '0', overflowY: 'auto', /* pinned: thread scroller's inset */ py: '300' },
    each(
      `local.messages.filter(m, m.id == ${THREAD})`,
      'root',
      col(
        { gap: 'related', /* pinned: space under the thread root */ pb: '300', borderBottom: '1px solid border' },
        {
          type: '$each',
          props: { items: $('[root]'), as: 'message' },
          children: [messageGroup('message', 'prev', 'room.id')],
        },
        row(
          { /* pinned: thread reply count line's inset */ px: '500', gap: 'peers', ay: 'center' },
          t(
            { fontSize: '100', color: 'text-muted', fontWeight: 'semibold' },
            $("root.$threadCount + ' ' + plural(root.$threadCount, 'reply', 'replies')"),
          ),
          row({ flex: '1', height: '1px', bg: 'border' }),
        ),
      ),
    ),
    each(
      'local.answers',
      'a',
      row(
        {
          gap: 'peers',
          /* pinned: answer line's inset */ px: '500',
          /* pinned: answer line's inset */ py: '300',
          ay: 'start',
          hoverProps: { bg: 'surface-hover' },
        },
        avatar('a.author', 'sm'),
        col(
          { flex: '1', minWidth: '0', gap: 'tight' },
          row(
            { gap: 'related', ay: 'baseline' },
            t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile('a.author')}.name`)),
            {
              type: 'we-timestamp',
              props: {
                value: $('a.createdAt'),
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
                fontSize: '100',
                color: 'text-faint',
              },
            },
          ),
          t({ fontSize: '300', lineHeight: 'normal' }, $('a.textContent')),
          reactions('a', { size: 'xs' }),
        ),
      ),
    ),
  ),
  col(
    { flex: '0 0 auto', /* pinned: composer's inset */ px: '400', pb: '400' },
    row(
      { gap: 'related', ay: 'end' },
      col(
        { flex: '1', minWidth: '0' },
        {
          type: 'we-textarea',
          props: {
            placeholder: 'Reply in thread…',
            autoGrow: true,
            rows: 1,
            r: '600',
            fontSize: '200',
            value: $('local.threadDraft'),
            onInput: { $setLocal: 'threadDraft', value: $('arg.detail') },
          },
        },
      ),
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          disabled: $("trim(local.threadDraft ?? '') == ''"),
          onClick: [
            {
              $invoke: 'ops.core.createPost',
              args: [
                $(
                  `{ root: { kind: 'reply', mode: 'document', textContent: trim(local.threadDraft) }, blocks: [], respondsTo: ${THREAD}, thread: ${THREAD}, threadEntity: 'CollectionBlock' }`,
                ),
              ],
              onSuccess: [{ $setLocal: 'threadDraft', value: '' }],
            },
          ],
        },
        children: ['Reply'],
      },
    ),
  ),
);

/** A phone with no channel chosen: every channel as a list. */
const roomList: SchemaNode = col(
  { width: '100%', p: '400', gap: 'group' },
  row(
    { ax: 'between', ay: 'center' },
    t({ variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } }, 'Channels'),
    addChannel((open) => secondary('Add', open, 'plus')),
  ),
  col(
    { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
    each(
      'local.rooms',
      'r',
      press(
        go('~/chat', '{ id: r.id }'),
        {
          width: '100%',
          gap: 'peers',
          /* pinned: channel row's inset, wider than an item */ px: '400',
          /* pinned: channel row's inset, taller than an item */ py: '300',
          borderBottom: '1px solid border',
          hoverProps: { bg: 'surface-hover' },
        },
        [
          row(
            {
              width: '36px',
              height: '36px',
              r: '400',
              bg: 'surface-sunken',
              ax: 'center',
              ay: 'center',
              flex: '0 0 auto',
            },
            t({ color: 'text-muted', fontWeight: 'bold' }, '#'),
          ),
          col(
            { flex: '1', minWidth: '0' },
            t({ fontSize: '300', fontWeight: 'semibold' }, $('r.title')),
            t({ fontSize: '200', color: 'text-muted', truncate: true }, $('r.description')),
          ),
        ],
      ),
    ),
  ),
);

/** A space with no channel yet. */
const noRooms: SchemaNode = col(
  { width: '100%', height: '100%', ax: 'center', ay: 'center', gap: 'peers', p: '600' },
  icon('hash', { size: 'xl', color: 'accent-text' }),
  t({ fontSize: '400', fontWeight: 'semibold' }, 'No channels yet'),
  t(
    { fontSize: '200', color: 'text-muted', textAlign: 'center' },
    'A channel is a place to talk about one thing. Add the first.',
  ),
  addChannel(
    (open) =>
      ({
        type: 'we-button',
        props: { variant: 'solid', size: 'sm', onClick: open },
        children: [icon('plus', { size: 'sm' }), 'Add a channel'],
      }) as unknown as SchemaNode,
  ),
);

const room: SchemaNode = each(
  `[${ROOM}].filter(r, r)`,
  'room',
  row(
    { width: '100%', height: '100%', minHeight: '0' },
    col({ flex: '1', minWidth: '0', height: '100%' }, header, timeline, composer("'Message #' + room.title")),
    when(THREAD, threadPanel),
  ),
);

export const chatView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock-chat',
  meta: {
    name: 'Chat',
    description: 'Channels and what is said in them',
    icon: 'chat-circle',
    role: 'view',
    segment: 'chat',
  },
  type: 'Column',
  props: { width: '100%', height: '100%', minHeight: '0' },
  $localState: {
    draft: { type: 'string', initial: '' },
    images: { type: 'array', initial: [] },
    mentions: { type: 'array', initial: [] },
    threadDraft: { type: 'string', initial: '' },
    hovered: { type: 'string', initial: '' },
    searching: { type: 'boolean', initial: false },
    find: { type: 'string', initial: '' },
    pinnedOnly: { type: 'boolean', initial: false },
    size: { type: 'number', initial: PAGE },
  },
  $queries: {
    ...PEOPLE_QUERIES,
    ...SIGNAL_QUERIES,
    pinned: { entity: 'SpaceLandmark', where: { name: 'pinned' } },
    // A message can share an event, drawn as the feed draws one.
    events: { entity: 'CollectionBlock', where: { kind: 'event' }, include: EVENT_INCLUDE },
    rooms: CHANNELS,
    // The record in the address, where it is a message rather than a channel.
    opened: {
      entity: 'CollectionBlock',
      where: { id: $('navigation.params.id'), kind: 'message' },
      select: ['kind', 'partOf'],
      when: $('navigation.params.id'),
      limit: 1,
    },
    messages: {
      entity: 'CollectionBlock',
      where: { kind: 'message' },
      scope: { anchor: 'CollectionBlock', via: 'children', anchorId: $(ROOM_ID) },
      include: {
        children: true,
        signals: true,
        responses: { select: ['id'] },
        $threadCount: { from: 'thread', count: true },
        $threadPeople: { from: 'thread' },
      },
      order: { createdAt: 'desc' },
      limit: $('local.size'),
      when: $(ROOM_ID),
    },
    answers: {
      entity: 'CollectionBlock',
      where: { kind: 'reply' },
      scope: { anchor: 'CollectionBlock', via: 'thread', anchorId: $(THREAD) },
      include: { signals: true },
      order: { createdAt: 'asc' },
      when: $(THREAD),
    },
  },
  children: [
    when(
      'answered(local.roomsStatus) && count(local.rooms) == 0',
      noRooms,
      when(
        'navigation.params.id',
        room,
        col(
          { width: '100%', height: '100%' },
          col({ width: '100%', mdUpProps: { display: 'none' } }, roomList),
          col({ width: '100%', height: '100%', display: 'none', mdUpProps: { display: 'flex' } }, room),
        ),
      ),
    ),
  ],
};
