/**
 * Home: the feed, with the composer at the top, and down the side what the space is and what it
 * talks about, what is coming up and who is here. A post opened (`?post=`) is its thread: the post in full and the answers under it,
 * each answer's own answers indented beneath it.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import {
  composer,
  COMPOSER_STATE,
  dateTile,
  myAnswer,
  POST_INCLUDE,
  POST_QUERIES,
  POST_STATE,
  postCard,
  UPCOMING,
  whenOf,
} from '../parts.ts';
import {
  $,
  avatar,
  card,
  chip,
  col,
  each,
  go,
  HERE_NOW,
  icon,
  introOf,
  ME,
  presentAvatar,
  press,
  profile,
  reactions,
  row,
  t,
  TODAY,
  topicOf,
  topicTone,
  when,
} from '../ui.ts';

const FILTERS = `[
  { id: 'all', label: 'Everything' },
  { id: 'posts', label: 'Posts' },
  { id: 'photos', label: 'Photos' },
  { id: 'polls', label: 'Polls' },
  { id: 'events', label: 'Events' }
]`;

/** Which posts a filter keeps, read from what each post holds. */
const KEEP = `local.filter == 'all'
  || (local.filter == 'photos' && post.children.exists(c, c.src))
  || (local.filter == 'polls' && post.children.exists(c, c.question))
  || (local.filter == 'events' && post.children.exists(c, c.target))
  || (local.filter == 'posts' && !post.children.exists(c, c.src || c.question || c.target))`;

/** Pinned first, then newest (or oldest) first. */
const FEED = `concat(
  local.posts.filter(post, count(local.pinned.filter(l, l.node == post.id)) > 0),
  local.posts.filter(post, count(local.pinned.filter(l, l.node == post.id)) == 0)
).filter(post, ${KEEP.replace(/\n\s*/g, ' ')}).filter(post, local.onlyTopic == '' || ${topicOf('post')}.id == local.onlyTopic).filter(post, trim(navigation.params.q ?? '') == '' || contains(post.textContent, trim(navigation.params.q)) || contains(post.title ?? '', trim(navigation.params.q)))`;

const head: SchemaNode = col(
  { gap: 'group', mb: '100' },
  col(
    { gap: 'tight' },
    {
      type: 'we-timestamp',
      props: {
        value: $(TODAY),
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        fontSize: '200',
        color: 'text-muted',
      },
    },
    t(
      { variant: 'heading-lg', fontSize: '600', tag: 'h1', mdUpProps: { fontSize: '700' } },
      $("trim(navigation.params.q ?? '') != '' ? '“' + trim(navigation.params.q) + '”' : 'What’s new'"),
    ),
    when(
      "trim(navigation.params.q ?? '') != ''",
      row(
        { gap: 'related', ay: 'center' },
        t(
          { fontSize: '200', color: 'text-muted' },
          $(`count(${FEED}) + ' ' + plural(count(${FEED}), 'post', 'posts') + ' mention it'`),
        ),
        press(
          go('~/home', "{ q: '' }"),
          { gap: 'tight', px: '200', height: '28px', r: 'pill', hoverProps: { bg: 'item-hover' } },
          [
            icon('x', { size: 'xs', color: 'text-muted' }),
            t({ fontSize: '200', fontWeight: 'semibold', color: 'text-muted' }, 'Clear search'),
          ],
        ),
      ),
    ),
  ),
  row(
    { ax: 'between', ay: 'center', gap: 'peers' },
    row(
      { gap: 'related', overflowX: 'auto', scrollbarWidth: 'none', minWidth: '0', flex: '1 1 auto' },
      each(FILTERS, 'f', chip($('f.label'), 'local.filter == f.id', { $setLocal: 'filter', value: $('f.id') })),
    ),
    press(
      { $toggleLocal: 'oldest' },
      { gap: '150', px: '200', height: '32px', r: 'pill', hoverProps: { bg: 'item-hover' }, flex: '0 0 auto' },
      [
        icon('sliders-horizontal', { size: 'sm', color: 'text-muted' }),
        t({ fontSize: '200', fontWeight: 'medium', color: 'text-muted' }, $("local.oldest ? 'Oldest' : 'Newest'")),
      ],
    ),
  ),
);

const railTitle = (title: string, link?: SchemaNode): SchemaNode =>
  row(
    { ax: 'between', ay: 'baseline', mb: '200' },
    t({ fontSize: '300', fontWeight: 'semibold' }, title),
    ...(link ? [link] : []),
  );

/** What the space is, in its own words, and its topics: press one to read only what is about it. */
const aboutCard: SchemaNode = when(
  "trim(spaceSettings.currentSpace.description ?? '') != '' || count(local.topics) > 0",
  card(
    { p: '400', gap: 'peers' },
    t({ fontSize: '300', fontWeight: 'semibold' }, 'About'),
    when(
      "trim(spaceSettings.currentSpace.description ?? '') != ''",
      t({ fontSize: '200', color: 'text-muted', lineHeight: 'relaxed' }, $('spaceSettings.currentSpace.description')),
    ),
    when(
      'count(local.topics) > 0',
      row(
        { gap: 'related', wrap: true },
        each(
          'local.topics',
          'topic',
          press(
            { $setLocal: 'onlyTopic', value: $("local.onlyTopic == topic.id ? '' : topic.id") },
            {
              gap: '150',
              px: '200',
              height: '26px',
              r: 'pill',
              bg: $(`local.onlyTopic == topic.id ? ${topicTone('topic')} + '-soft' : 'surface-sunken'`),
              hoverProps: { bg: $(`${topicTone('topic')} + '-soft'`) },
            },
            [
              row({ width: '6px', height: '6px', r: 'full', bg: $(topicTone('topic')) }),
              t(
                { fontSize: '100', fontWeight: 'medium', color: $(`${topicTone('topic')} + '-text'`) },
                $('topic.name'),
              ),
            ],
          ),
        ),
      ),
    ),
  ),
);

const comingUp: SchemaNode = card(
  { p: '400', /* pinned: card's tighter bottom edge */ pb: '300', gap: 'tight' },
  railTitle(
    'Coming up',
    press(go('~/events'), {}, [t({ fontSize: '100', fontWeight: 'semibold', color: 'accent-text' }, 'All events')]),
  ),
  each(
    `slice(${UPCOMING}, 0, 3)`,
    'event',
    press(
      go('~/events', '{ id: event.id }'),
      { width: '100%', gap: 'peers', py: 'item', px: '200', mx: '-200', r: '400', hoverProps: { bg: 'item-hover' } },
      [
        dateTile(`${whenOf('event')}.startDate`),
        col(
          { flex: '1', minWidth: '0', gap: 'lines', ax: 'start' },
          t({ fontSize: '200', fontWeight: 'semibold', truncate: true, maxWidth: '100%' }, $('event.title')),
          row(
            { gap: 'tight', maxWidth: '100%' },
            {
              type: 'we-timestamp',
              props: {
                value: $(`${whenOf('event')}.startDate`),
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
                fontSize: '100',
                color: 'text-muted',
              },
            },
            t(
              { fontSize: '100', color: 'text-muted', truncate: true, flex: '1', minWidth: '0' },
              $(
                `find(local.places, { id: ${whenOf('event')}.location }) ? ' · ' + find(local.places, { id: ${whenOf('event')}.location }).name : ''`,
              ),
            ),
          ),
        ),
        when(
          `${myAnswer('event')} == 'going'`,
          row(
            { width: '22px', height: '22px', r: 'full', bg: 'accent-soft', ax: 'center', ay: 'center' },
            icon('check', { size: 'xs', color: 'accent-text', weight: 'bold' }),
          ),
        ),
      ],
    ),
  ),
  when(`count(${UPCOMING}) == 0`, t({ fontSize: '200', color: 'text-muted', pb: '100' }, 'Nothing planned yet.')),
);

const hereNow: SchemaNode = card(
  { p: '400', /* pinned: card's tighter bottom edge */ pb: '300', gap: 'tight' },
  railTitle('Here now', t({ fontSize: '100', color: 'text-faint' }, $(`count(${HERE_NOW})`))),
  each(
    `slice(${HERE_NOW}, 0, 5)`,
    'person',
    press(
      go('~/profile', '{ id: person }'),
      { width: '100%', gap: 'peers', py: '150', px: '200', mx: '-200', r: '400', hoverProps: { bg: 'item-hover' } },
      [
        presentAvatar('person', 'sm'),
        col(
          { flex: '1', minWidth: '0', ax: 'start' },
          t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile('person')}.name`)),
          when(
            `${introOf('person')}.status`,
            t({ fontSize: '100', color: 'text-muted', truncate: true }, $(`${introOf('person')}.status`)),
          ),
        ),
      ],
    ),
  ),
);

const feed: SchemaNode = row(
  {
    width: '100%',
    ax: 'center',
    ay: 'start',
    gap: '700',
    px: 'gutter',
    /* pinned: page body's top inset */ pt: '500',
    pb: '800',
    mdUpProps: { px: '600', pt: '700' },
  },
  col(
    { flex: '1 1 640px', maxWidth: '640px', minWidth: '0', gap: 'group' },
    head,
    composer(),
    when(
      'answered(local.postsStatus)',
      when(
        `count(${FEED}) > 0`,
        each(`local.oldest ? reverse(${FEED}) : ${FEED}`, 'post', postCard('post')),
        card(
          { p: '700', ax: 'center', gap: 'related' },
          icon('chat-centered-text', { size: 'xl', color: 'accent-text' }),
          t({ fontSize: '400', fontWeight: 'semibold' }, 'Nothing here yet'),
          t(
            { fontSize: '200', color: 'text-muted' },
            $("count(local.posts) == 0 ? 'Be the first to share something.' : 'No posts match what you chose.'"),
          ),
        ),
      ),
      col({ gap: 'group' }, ...[0, 1].map(() => ({ type: 'we-skeleton', props: { height: '220px', r: 'surface' } }))),
    ),
  ),
  col(
    {
      width: '300px',
      flex: '0 0 300px',
      gap: 'group',
      position: 'sticky',
      top: '32px',
      display: 'none',
      lgUpProps: { display: 'flex' },
    },
    aboutCard,
    comingUp,
    hereNow,
  ),
);

// ------------------------------------------------------------------------------------ a thread

/** The post open on its own: the one the feed was asked for, or the record this view is the page of. */
const OPEN = '(navigation.params.post ?? navigation.params.id)';

/**
 * Where an answer is written: the reader's face, room to write, and Reply. `target` is what it
 * answers (the post, or a reply in its thread); the thread it joins is always the post's, so the
 * whole discussion stays one read. `ops.core.createPost` does both links in one write.
 */
function replyBox(target: string, author: string, nested: boolean): SchemaNode {
  return row(
    { gap: 'peers', ay: 'start', width: '100%', mt: nested ? '200' : '0' },
    avatar(ME, 'sm'),
    col(
      { flex: '1', minWidth: '0', gap: 'related' },
      {
        type: 'we-textarea',
        props: {
          placeholder: $(`'Reply to ' + first(split(${profile(author)}.name, ' ')) + '…'`),
          autoGrow: true,
          rows: 1,
          r: '500',
          fontSize: '200',
          value: $('local.reply'),
          onInput: { $setLocal: 'reply', value: $('arg.detail') },
        },
      },
      row(
        { gap: 'related', ax: 'end' },
        ...(nested
          ? [
              {
                type: 'we-button',
                props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'replyTo', value: '' } },
                children: ['Cancel'],
              } as unknown as SchemaNode,
            ]
          : []),
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            disabled: $("trim(local.reply ?? '') == ''"),
            onClick: [
              {
                $invoke: 'ops.core.createPost',
                args: [
                  $(
                    `{ root: { kind: 'reply', mode: 'document', textContent: trim(local.reply) }, blocks: [], respondsTo: ${target}, thread: ${OPEN}, threadEntity: 'CollectionBlock' }`,
                  ),
                ],
              },
              { $setLocal: 'reply', value: '' },
              { $setLocal: 'replyTo', value: '' },
            ],
          },
          children: ['Reply'],
        },
      ),
    ),
  );
}

/** One answer, its own answers under it a step in, to three steps. */
function answer(as: string, depth: number): SchemaNode {
  const children = `local.replies.filter(r, ${as}.responses.exists(x, x == r.id || x.id == r.id))`;
  return col(
    { gap: 'related', width: '100%' },
    row(
      { gap: 'peers', ay: 'start' },
      avatar(`${as}.author`, depth ? 'sm' : 'md'),
      col(
        { flex: '1', minWidth: '0', gap: '150' },
        row(
          { gap: 'related', ay: 'baseline' },
          t({ fontSize: '200', fontWeight: 'semibold' }, $(`${profile(`${as}.author`)}.name`)),
          {
            type: 'we-timestamp',
            props: {
              value: $(`${as}.createdAt`),
              relative: true,
              relativeStyle: 'narrow',
              fontSize: '100',
              color: 'text-faint',
            },
          },
        ),
        t({ fontSize: '300', lineHeight: 'normal', whiteSpace: 'pre-line' }, $(`${as}.textContent`)),
        row(
          { gap: 'peers', ay: 'center' },
          reactions(as, { size: 'xs' }),
          press(
            [
              { $setLocal: 'reply', value: '' },
              { $setLocal: 'replyTo', value: $(`local.replyTo == ${as}.id ? '' : ${as}.id`) },
            ],
            { gap: 'tight', px: '200', height: '26px', r: 'pill', hoverProps: { bg: 'item-hover' } },
            [
              icon('arrow-bend-up-left', { size: 'xs', color: 'text-muted' }),
              t({ fontSize: '100', fontWeight: 'semibold', color: 'text-muted' }, 'Reply'),
            ],
          ),
        ),
        when(`local.replyTo == ${as}.id`, replyBox(`${as}.id`, `${as}.author`, true)),
        ...(depth < 2
          ? [
              when(
                `count(${children}) > 0`,
                col(
                  { gap: 'group', /* pinned: reply indent */ pl: '400', mt: '200', borderLeft: '200 solid border' },
                  each(children, `r${depth + 1}`, answer(`r${depth + 1}`, depth + 1)),
                ),
              ),
            ]
          : []),
      ),
    ),
  );
}

const thread: SchemaNode = col(
  {
    width: '100%',
    maxWidth: '720px',
    mx: 'auto',
    px: 'gutter',
    /* pinned: page body's top inset */ pt: '500',
    pb: '800',
    gap: 'group',
    mdUpProps: { px: '600' },
  },
  press(go('~/home', '{}'), { gap: '150', px: '200', height: '32px', r: 'pill', hoverProps: { bg: 'item-hover' } }, [
    icon('arrow-left', { size: 'sm', color: 'text-muted' }),
    t({ fontSize: '200', fontWeight: 'medium', color: 'text-muted' }, 'Back to the feed'),
  ]),
  each(`local.posts.filter(p, p.id == ${OPEN})`, 'post', postCard('post', { open: true })),
  each(
    `local.posts.filter(p, p.id == ${OPEN})`,
    'post',
    card(
      { p: 'surface', gap: 'region' },
      row(
        { ax: 'between', ay: 'center' },
        t(
          { fontSize: '400', fontWeight: 'semibold' },
          $("post.$replies + ' ' + plural(post.$replies, 'reply', 'replies')"),
        ),
        t({ fontSize: '100', color: 'text-muted' }, 'Oldest first'),
      ),
      when("local.replyTo == ''", replyBox('post.id', 'post.author', false)),
      each('local.replies.filter(r, post.responses.exists(x, x == r.id || x.id == r.id))', 'r0', answer('r0', 0)),
    ),
  ),
);

export const homeView: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'hollyhock-home',
  meta: { name: 'Home', description: 'The feed', icon: 'house', role: 'view', segment: 'home' },
  type: 'Column',
  props: { width: '100%' },
  $localState: {
    filter: { type: 'string', initial: 'all', syncParam: 'show' },
    oldest: { type: 'boolean', initial: false },
    ...COMPOSER_STATE,
    ...POST_STATE,
    reply: { type: 'string', initial: '' },
    replyTo: { type: 'string', initial: '' },
    onlyTopic: { type: 'string', initial: '', syncParam: 'topic' },
  },
  $queries: {
    ...POST_QUERIES,
    posts: {
      entity: 'CollectionBlock',
      where: { kind: 'post' },
      include: { ...POST_INCLUDE, responses: true },
      order: { createdAt: 'desc' },
    },
    replies: {
      entity: 'CollectionBlock',
      where: { kind: 'reply' },
      // Only the open thread's, which is all the page draws: the feed counts replies in its own query.
      scope: { anchor: 'CollectionBlock', via: 'thread', anchorId: $(OPEN) },
      include: { signals: true, responses: true },
      order: { createdAt: 'asc' },
      when: $(OPEN),
    },
    involvements: { entity: 'Involvement' },
    places: { entity: 'LocationBlock' },
  },
  children: [when(OPEN, thread, feed)],
};
