/**
 * Chat: a channel or a conversation (`?id=`), its messages grouped by sender with the newest at the
 * bottom, and the box to write in. A message's thread (`&thread=`) opens beside it. With nothing
 * chosen a phone lists the channels and conversations; a wider screen opens the first channel.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import { messageGroup } from '../parts.ts';
import {
  $,
  avatar,
  col,
  each,
  go,
  icon,
  PEOPLE_QUERIES,
  press,
  profile,
  reactions,
  row,
  SIGNAL_QUERIES,
  t,
  when,
} from '../ui.ts';

/** The conversation on screen: the one asked for, or the first channel. */
const ROOM = `navigation.params.id ? find(local.rooms, { id: navigation.params.id }) : first(local.rooms.filter(r, r.kind == 'channel'))`;
const OTHERS = 'room.participants.filter(p, !(p in identity.ownDids))';
const ROOM_NAME = `room.kind == 'channel' ? room.title : join(${OTHERS}.map(p, ${profile('p')}.name), ', ')`;
const MESSAGES = 'local.messages.filter(m, room.children.exists(c, c == m.id || c.id == m.id))';

const iconButton = (name: string, label: string): SchemaNode => ({
  type: 'we-button',
  props: { variant: 'ghost', size: 'sm', square: true, label },
  children: [icon(name, { size: 'sm', color: 'text-muted' })],
});

const header: SchemaNode = row(
  {
    flex: '0 0 auto',
    height: '64px',
    px: '500',
    gap: '300',
    ay: 'center',
    borderBottom: '1px solid border',
    bg: 'page',
  },
  press(
    go('~/chat'),
    { display: 'flex', mdUpProps: { display: 'none' } },
    [icon('caret-left', { color: 'text-muted' })],
    'All conversations',
  ),
  when("room.kind == 'channel'", t({ fontSize: '500', color: 'text-faint' }, '#'), {
    type: 'AvatarStack',
    props: { avatars: $(`${OTHERS}.map(p, { image: ${profile('p')}.avatar, hash: p })`), size: 'sm', max: 2 },
  }),
  t({ fontSize: '400', fontWeight: 'bold', truncate: true }, $(ROOM_NAME)),
  when(
    'room.description',
    row(
      {
        pl: '300',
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
      gap: '200',
      ay: 'center',
      pl: '100',
      pr: '300',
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
    t(
      { fontSize: '200', fontWeight: 'semibold', color: 'text-muted' },
      $("room.kind == 'channel' ? count(identity.memberDids) : count(room.participants)"),
    ),
  ),
  iconButton('magnifying-glass', 'Search'),
  iconButton('push-pin', 'Pinned'),
  iconButton('dots-three', 'More'),
);

const composer = (placeholder: string): SchemaNode =>
  col(
    { flex: '0 0 auto', px: '500', pb: '400', pt: '100' },
    row(
      {
        gap: '300',
        ay: 'center',
        pl: '200',
        pr: '200',
        py: '200',
        r: 'pill',
        bg: 'surface',
        border: '1px solid border',
        shadow: 'sm',
        hoverProps: { borderColor: 'border-hover' },
      },
      row(
        {
          width: '32px',
          height: '32px',
          r: 'full',
          bg: 'surface-sunken',
          ax: 'center',
          ay: 'center',
          flex: '0 0 auto',
        },
        icon('plus', { size: 'sm', color: 'text-muted' }),
      ),
      col(
        { flex: '1', minWidth: '0' },
        {
          type: 'we-input',
          props: {
            placeholder: $(placeholder),
            value: $('local.draft'),
            onInput: { $setLocal: 'draft', value: $('arg') },
            bg: 'transparent',
            border: 'none',
            fontSize: '300',
          },
        },
      ),
      iconButton('image', 'Attach a picture'),
      iconButton('at', 'Mention'),
      iconButton('smiley', 'React'),
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          square: true,
          r: 'full',
          label: 'Send',
          onClick: [
            {
              $invoke: 'record.create',
              args: [
                'CollectionBlock',
                { kind: 'message', mode: 'document', textContent: $('local.draft') },
                { parent: { id: $('room.id'), relation: 'children', entity: 'CollectionBlock' } },
              ],
            },
            { $setLocal: 'draft', value: '' },
          ],
        },
        children: [icon('paper-plane-right', { size: 'sm', weight: 'fill' })],
      },
    ),
  );

/** The messages, the newest at the bottom: the column is laid bottom up, so it opens scrolled there. */
const timeline: SchemaNode = col(
  { flex: '1', minHeight: '0', overflowY: 'auto', reverse: true, pb: '300' },
  col(
    { width: '100%', pt: '500' },
    // Where the conversation starts.
    col(
      { px: '500', pb: '500', gap: '200' },
      row(
        { width: '56px', height: '56px', r: '600', bg: 'accent-soft', ax: 'center', ay: 'center' },
        when(
          "room.kind == 'channel'",
          t({ fontSize: '700', color: 'accent-text', fontWeight: 'bold' }, '#'),
          icon('chat-circle', { size: 'lg', color: 'accent-text' }),
        ),
      ),
      t(
        { variant: 'heading-md', fontSize: '600' },
        $(`room.kind == 'channel' ? 'Welcome to #' + room.title : ${ROOM_NAME}`),
      ),
      t(
        { fontSize: '200', color: 'text-muted' },
        $("room.description ? room.description : 'The start of your conversation.'"),
      ),
    ),
    {
      type: '$each',
      props: { items: $(MESSAGES), as: 'message' },
      children: [messageGroup('message', 'prev')],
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
    { height: '64px', flex: '0 0 auto', px: '500', ay: 'center', ax: 'between', borderBottom: '1px solid border' },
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
    { flex: '1', minHeight: '0', overflowY: 'auto', py: '300' },
    each(
      'local.messages.filter(m, m.id == navigation.params.thread)',
      'root',
      col(
        { gap: '200', pb: '300', borderBottom: '1px solid border' },
        {
          type: '$each',
          props: { items: $('[root]'), as: 'message' },
          children: [messageGroup('message', 'prev')],
        },
        row(
          { px: '500', gap: '300', ay: 'center' },
          t(
            { fontSize: '100', color: 'text-muted', fontWeight: 'semibold' },
            $("root.$threadCount + ' ' + plural(root.$threadCount, 'reply', 'replies')"),
          ),
          row({ flex: '1', height: '1px', bg: 'border' }),
        ),
      ),
    ),
    each(
      'local.answers.filter(a, local.messages.find(m, m.id == navigation.params.thread).thread.exists(x, x == a.id || x.id == a.id))',
      'a',
      row(
        { gap: '300', px: '500', py: '300', ay: 'start', hoverProps: { bg: 'surface-hover' } },
        avatar('a.author', 'sm'),
        col(
          { flex: '1', minWidth: '0', gap: '100' },
          row(
            { gap: '200', ay: 'baseline' },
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
          when('count(a.signals) > 0', reactions('a', { size: 'xs', add: false })),
        ),
      ),
    ),
  ),
  col(
    { flex: '0 0 auto', px: '400', pb: '400' },
    row(
      {
        px: '400',
        height: '44px',
        r: 'pill',
        bg: 'field',
        border: '1px solid border',
        ay: 'center',
        hoverProps: { bg: 'field-hover' },
      },
      t({ fontSize: '200', color: 'text-faint' }, 'Reply in thread…'),
    ),
  ),
);

/** A phone with no conversation chosen: every channel and conversation as a list. */
const roomList: SchemaNode = col(
  { width: '100%', p: '400', gap: '400' },
  t({ variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } }, 'Chat'),
  t({ variant: 'overline', fontSize: '100', color: 'text-faint' }, 'Channels'),
  col(
    { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
    each(
      "local.rooms.filter(r, r.kind == 'channel')",
      'r',
      press(
        go('~/chat', '{ id: r.id }'),
        {
          width: '100%',
          gap: '300',
          px: '400',
          py: '300',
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
  t({ variant: 'overline', fontSize: '100', color: 'text-faint' }, 'Direct'),
  col(
    { bg: 'surface', r: 'surface', border: '1px solid border', overflow: 'hidden' },
    each(
      "local.rooms.filter(r, r.kind == 'dm')",
      'r',
      press(
        go('~/chat', '{ id: r.id }'),
        {
          width: '100%',
          gap: '300',
          px: '400',
          py: '300',
          borderBottom: '1px solid border',
          hoverProps: { bg: 'surface-hover' },
        },
        [
          {
            type: 'AvatarStack',
            props: {
              avatars: $(
                `r.participants.filter(p, !(p in identity.ownDids)).map(p, { image: ${profile('p')}.avatar, hash: p })`,
              ),
              size: 'sm',
              max: 2,
            },
          },
          t(
            { fontSize: '300', fontWeight: 'semibold', flex: '1' },
            $(`join(r.participants.filter(p, !(p in identity.ownDids)).map(p, ${profile('p')}.name), ', ')`),
          ),
        ],
      ),
    ),
  ),
);

const room: SchemaNode = each(
  `[${ROOM}].filter(r, r)`,
  'room',
  row(
    { width: '100%', height: '100%', minHeight: '0' },
    col(
      { flex: '1', minWidth: '0', height: '100%' },
      header,
      timeline,
      composer(`room.kind == 'channel' ? 'Message #' + room.title : 'Message ' + ${ROOM_NAME}`),
    ),
    when('navigation.params.thread', threadPanel),
  ),
);

export const chatView: TemplateSchema & { id: string } = {
  schemaVersion: 1,
  id: 'hollyhock-chat',
  meta: { name: 'Chat', description: 'Channels and conversations', icon: 'chat-circle', role: 'view', segment: 'chat' },
  type: 'Column',
  props: { width: '100%', height: '100%', minHeight: '0' },
  $localState: { draft: { type: 'string', initial: '' } },
  $queries: {
    ...PEOPLE_QUERIES,
    ...SIGNAL_QUERIES,
    rooms: {
      entity: 'CollectionBlock',
      where: { kind: ['channel', 'dm'] },
      include: { children: { select: ['id'] } },
      order: { createdAt: 'asc' },
    },
    messages: {
      entity: 'CollectionBlock',
      where: { kind: 'message' },
      include: {
        children: true,
        signals: true,
        responses: { select: ['id'] },
        thread: { select: ['id'] },
        $threadCount: { from: 'thread', count: true },
        $threadPeople: { from: 'thread' },
      },
      order: { createdAt: 'asc' },
    },
    answers: {
      entity: 'CollectionBlock',
      where: { kind: 'reply' },
      include: { signals: true },
      order: { createdAt: 'asc' },
    },
  },
  children: [
    when(
      'navigation.params.id',
      room,
      col(
        { width: '100%', height: '100%' },
        col({ width: '100%', mdUpProps: { display: 'none' } }, roomList),
        col({ width: '100%', height: '100%', display: 'none', mdUpProps: { display: 'flex' } }, room),
      ),
    ),
  ],
};
