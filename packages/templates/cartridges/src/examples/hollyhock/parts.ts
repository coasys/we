/**
 * The pieces of Hollyhock worth taking on their own, each a function of the expression its record is
 * under, and each also published as a part (`meta.role: 'part'`) with the rows it is drawn against.
 *
 * Every piece reads the page's queries by the names in `ui.ts` (`local.grants`, `local.topics`,
 * `local.signalTypes`…), so a page that draws one declares those; the part does so itself.
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';

import {
  $,
  avatar,
  card,
  chip,
  col,
  dot,
  each,
  type Expr,
  go,
  icon,
  menu,
  PEOPLE_QUERIES,
  popover,
  presentAvatar,
  press,
  profile,
  reactionPicker,
  reactions,
  roleBadge,
  row,
  SIGNAL_QUERIES,
  t,
  TODAY,
  TOPIC_QUERIES,
  topicDot,
  topicOf,
  when,
} from './ui.ts';

// ============================================================================ the queries a piece needs

/** Posts with what a card draws: their media, reactions, and who has answered. */
export const POST_INCLUDE = {
  children: true,
  signals: true,
  $replies: { from: 'thread', count: true },
  $repliers: { from: 'thread', limit: 12 },
};
export const EVENT_INCLUDE = { children: true };

export const POST_QUERIES = {
  ...PEOPLE_QUERIES,
  ...TOPIC_QUERIES,
  ...SIGNAL_QUERIES,
  votes: { entity: 'Vote' },
  pinned: { entity: 'SpaceLandmark', where: { name: 'pinned' } },
  events: { entity: 'CollectionBlock', where: { kind: 'event' }, include: EVENT_INCLUDE },
};

/** The when and where of an event, from its `EventBlock`. */
export const whenOf = (event: string) => `first(${event}.children.filter(c, c.startDate))`;
export const coverOf = (event: string) => `first(${event}.children.filter(c, c.src))`;

// ============================================================================ a byline

/** Face, name, role, and a line of metadata under them. */
export function byline(did: string, meta: SchemaNode[], size = 'md'): SchemaNode {
  return row(
    { gap: '300', ay: 'center', minWidth: '0', flex: '1' },
    press(go('~/profile', `{ id: ${did} }`), { r: 'full' }, [avatar(did, size)], $(`${profile(did)}.name`)),
    col(
      { gap: '2px', minWidth: '0' },
      row(
        { gap: '200', ay: 'center' },
        t({ fontSize: '300', fontWeight: 'semibold', truncate: true }, $(`${profile(did)}.name`)),
        roleBadge(did),
      ),
      row({ gap: '6px', ay: 'center' }, ...meta),
    ),
  );
}

const when_ = (at: string): SchemaNode => ({
  type: 'we-timestamp',
  props: { value: $(at), relative: true, relativeStyle: 'narrow', fontSize: '100', color: 'text-muted' },
});

// ============================================================================ a post's media

/** Pictures: one wide, two side by side, three or four as a large one and a column. */
function gallery(post: string): SchemaNode {
  const images = `${post}.children.filter(c, c.src)`;
  const img = (at: string, props: Record<string, unknown> = {}): SchemaNode => ({
    type: 'we-image',
    props: { src: $(`${at}.src`), alt: $(`${at}.altText`), fit: 'cover', width: '100%', height: '100%', ...props },
  });
  const cell = (at: string, props: Record<string, unknown> = {}): SchemaNode =>
    col({ flex: '1', minWidth: '0', minHeight: '0', overflow: 'hidden', ...props }, img(at));
  return when(
    `count(${images}) > 0`,
    row(
      { gap: '100', height: '280px', r: '500', overflow: 'hidden', mx: '-8px' },
      when(
        `count(${images}) == 1`,
        cell(`first(${images})`),
        row(
          { flex: '1', gap: '100', minWidth: '0' },
          cell(`first(${images})`, { flex: '1.4' }),
          col(
            { flex: '1', gap: '100', minWidth: '0' },
            each(
              `slice(${images}, 1, 3)`,
              'pic',
              col(
                { flex: '1', minHeight: '0', overflow: 'hidden', position: 'relative' },
                img('pic'),
                when(
                  `index == 1 && count(${images}) > 3`,
                  row(
                    {
                      position: 'absolute',
                      top: '0',
                      left: '0',
                      right: '0',
                      bottom: '0',
                      bg: 'overlay',
                      ax: 'center',
                      ay: 'center',
                    },
                    t({ fontSize: '500', fontWeight: 'semibold', color: 'white' }, $(`'+' + (count(${images}) - 3)`)),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/** A link: its picture on the left, its title, a line of it and where it goes. */
function linkPreview(post: string): SchemaNode {
  const link = `first(${post}.children.filter(c, c.url))`;
  return when(
    link,
    row(
      {
        border: '1px solid border',
        r: '500',
        overflow: 'hidden',
        bg: 'surface-sunken',
        height: '112px',
        hoverProps: { borderColor: 'border-hover' },
      },
      col(
        { width: '112px', flex: '0 0 auto', height: '100%' },
        {
          type: 'we-image',
          props: { src: $(`${link}.thumbnail`), alt: '', fit: 'cover', width: '100%', height: '100%' },
        },
      ),
      col(
        { flex: '1', minWidth: '0', px: '400', py: '300', gap: '100', ay: 'center' },
        t({ fontSize: '100', color: 'text-faint', truncate: true }, $(`split(${link}.url, '/')[2]`)),
        t({ fontSize: '300', fontWeight: 'semibold', truncate: true }, $(`${link}.title`)),
        t({ fontSize: '200', color: 'text-muted', lines: 2 }, $(`${link}.description`)),
      ),
    ),
  );
}

/** A poll: each choice a bar filled to its share, the reader's own ticked, press one to vote. */
export function pollOptions(post: string): SchemaNode {
  const poll = `first(${post}.children.filter(c, c.question))`;
  const tally = `pollsTally({ votes: local.votes.filter(v, v.pollId == ${poll}.id), options: ${poll}.options, me: identity.ownDids })`;
  return when(
    poll,
    col(
      { gap: '200' },
      each(
        tally,
        'choice',
        press(
          { $invoke: 'modules.polls.vote', args: [$(`${poll}.id`), $('choice.option')] },
          {
            width: '100%',
            position: 'relative',
            height: '44px',
            r: '400',
            overflow: 'hidden',
            border: $("choice.mine ? '1px solid accent-border' : '1px solid border'"),
            bg: 'surface',
            hoverProps: { borderColor: $("choice.mine ? 'accent-border' : 'border-hover'") },
          },
          [
            row({
              position: 'absolute',
              top: '0',
              left: '0',
              bottom: '0',
              width: $("round(choice.share * 100) + '%'"),
              bg: $("choice.mine ? 'accent-soft' : 'surface-sunken'"),
              transition: 'width 300',
            }),
            row(
              { position: 'relative', flex: '1', px: '400', gap: '200', ay: 'center' },
              when('choice.mine', icon('check-circle', { weight: 'fill', color: 'accent-text', size: 'sm' })),
              t(
                {
                  fontSize: '200',
                  fontWeight: $("choice.mine ? 'semibold' : 'medium'"),
                  color: $("choice.mine ? 'accent-text' : 'text'"),
                  flex: '1',
                  truncate: true,
                },
                $('choice.option'),
              ),
              t({ fontSize: '200', fontWeight: 'semibold', color: 'text-muted' }, $("round(choice.share * 100) + '%'")),
            ),
          ],
        ),
      ),
      row(
        { gap: '6px', ay: 'center', pt: '100' },
        t({ fontSize: '100', color: 'text-muted' }, $(`sum(${tally}.map(c, c.count)) + ' votes'`)),
        dot,
        t({ fontSize: '100', color: 'text-muted' }, $(`${poll}.closed ? 'Closed' : 'Open'`)),
      ),
    ),
  );
}

/** The date tile: the month in the accent band over the day, and on the list the weekday. */
export function dateTile(at: string, size: 'sm' | 'md' = 'sm'): SchemaNode {
  const md = size === 'md';
  return col(
    {
      width: md ? '56px' : '40px',
      flex: '0 0 auto',
      r: md ? '400' : '300',
      overflow: 'hidden',
      border: '1px solid border',
      bg: 'surface-raised',
      ax: 'center',
      pb: md ? '100' : '0',
    },
    row(
      { width: '100%', ax: 'center', bg: 'accent', py: md ? '2px' : '1px' },
      {
        type: 'we-timestamp',
        props: {
          value: $(at),
          month: 'short',
          fontSize: md ? '11px' : '9px',
          fontWeight: 'bold',
          color: 'on-accent',
          textTransform: 'uppercase',
        },
      },
    ),
    row(
      { width: '100%', ax: 'center', pt: md ? '100' : '2px', pb: md ? '0' : '2px' },
      {
        type: 'we-timestamp',
        props: { value: $(at), day: 'numeric', fontSize: md ? '600' : '400', fontWeight: 'bold', lineHeight: 'none' },
      },
    ),
    ...(md
      ? [
          row(
            { width: '100%', ax: 'center' },
            { type: 'we-timestamp', props: { value: $(at), weekday: 'short', fontSize: '11px', color: 'text-muted' } },
          ),
        ]
      : []),
  );
}

/** An event a post shares: its picture across the top, the date tile, what and where. */
function eventEmbed(post: string): SchemaNode {
  const embed = `first(${post}.children.filter(c, c.target))`;
  const event = `find(local.events, { id: ${embed}.target })`;
  return when(
    `${embed} && ${event}`,
    press(
      go('~/events', `{ id: ${event}.id }`),
      {
        width: '100%',
        direction: 'column',
        ay: 'stretch',
        border: '1px solid border',
        r: '500',
        overflow: 'hidden',
        bg: 'surface',
        hoverProps: { borderColor: 'border-hover' },
      },
      [
        col(
          { height: '140px', overflow: 'hidden' },
          {
            type: 'we-image',
            props: { src: $(`${coverOf(event)}.src`), alt: '', fit: 'cover', width: '100%', height: '100%' },
          },
        ),
        row(
          { gap: '300', p: '400', ay: 'center' },
          dateTile(`${whenOf(event)}.startDate`),
          col(
            { flex: '1', minWidth: '0', gap: '2px', ax: 'start' },
            t({ fontSize: '300', fontWeight: 'semibold', textAlign: 'left' }, $(`${event}.title`)),
            row(
              { gap: '6px' },
              {
                type: 'we-timestamp',
                props: {
                  value: $(`${whenOf(event)}.startDate`),
                  weekday: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                  hourCycle: 'h23',
                  fontSize: '100',
                  color: 'text-muted',
                },
              },
            ),
          ),
          t({ fontSize: '200', fontWeight: 'semibold', color: 'accent-text' }, 'View'),
        ),
      ],
    ),
  );
}

// ============================================================================ the post card

/** The people who answered, as a small stack, and how many answers there are. */
function repliesLink(post: string, onClick: unknown): SchemaNode {
  return when(
    `${post}.$replies > 0`,
    press(
      onClick,
      { gap: '200', ay: 'center', px: '200', py: '100', r: 'pill', flex: '0 0 auto', hoverProps: { bg: 'item-hover' } },
      [
        {
          type: 'AvatarStack',
          props: {
            avatars: $(
              `distinct(${post}.$repliers.map(r, r.author)).map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d })`,
            ),
            size: 'xs',
            max: 3,
          },
        },
        t(
          { fontSize: '200', color: 'text-muted', fontWeight: 'medium' },
          $(`${post}.$replies + ' ' + plural(${post}.$replies, 'reply', 'replies')`),
        ),
        icon('caret-right', { size: 'xs', color: 'text-faint' }),
      ],
    ),
  );
}

const mineRecord = (record: string) => `${record}.author in identity.ownDids`;
const pinsOf = (record: string) => `local.pinned.filter(l, l.node == ${record}.id)`;

/**
 * What can be done to a post from its corner: the author edits or deletes it, anyone pins it for
 * the commons or copies its words. A delete the commons has built on (replies, reactions) is
 * refused by the operation itself, which says why.
 */
export function postMenu(post: string): SchemaNode {
  return menu(
    {
      type: 'Row',
      props: { width: '32px', height: '32px', ax: 'center', ay: 'center', r: 'full', hoverProps: { bg: 'item-hover' } },
      children: [icon('dots-three')],
    } as unknown as SchemaNode,
    [
      {
        label: 'Edit',
        icon: 'pencil-simple',
        when: mineRecord(post),
        onSelect: [
          { $setLocal: 'editText', value: $(`${post}.textContent`) },
          { $setLocal: 'editing', value: $(`${post}.id`) },
        ],
      },
      {
        label: 'Pin to the top',
        icon: 'push-pin',
        when: `count(${pinsOf(post)}) == 0`,
        onSelect: { $invoke: 'record.create', args: ['SpaceLandmark', $(`{ name: 'pinned', node: ${post}.id }`)] },
      },
      {
        label: 'Unpin',
        icon: 'push-pin-slash',
        when: `count(${pinsOf(post)}) > 0`,
        onSelect: { $invoke: 'record.delete', args: ['SpaceLandmark', $(`first(${pinsOf(post)}).id`)] },
      },
      {
        label: 'Delete',
        icon: 'trash',
        tone: 'danger',
        when: mineRecord(post),
        onSelect: { $invoke: 'ops.core.deletePost', args: [$(`{ post: ${post}.id }`)] },
      },
    ],
    { label: 'More' },
  );
}

/** A post's words opened for its author to change, in place. */
function editor(post: string): SchemaNode {
  return col(
    { gap: '300', width: '100%' },
    {
      type: 'we-textarea',
      props: {
        autoGrow: true,
        rows: 3,
        fontSize: '300',
        value: $('local.editText'),
        onInput: { $setLocal: 'editText', value: $('arg.detail') },
      },
    },
    row(
      { gap: '200', ax: 'end' },
      {
        type: 'we-button',
        props: { variant: 'ghost', size: 'sm', onClick: { $setLocal: 'editing', value: '' } },
        children: ['Cancel'],
      },
      {
        type: 'we-button',
        props: {
          variant: 'solid',
          size: 'sm',
          disabled: $("trim(local.editText ?? '') == ''"),
          onClick: [
            {
              $invoke: 'record.update',
              args: ['CollectionBlock', $(`${post}.id`), $('{ textContent: trim(local.editText) }')],
            },
            { $setLocal: 'editing', value: '' },
          ],
        },
        children: ['Save'],
      },
    ),
  );
}

/**
 * A post on the feed: who and when and what about, its title and words, its media in the shape of
 * the kind of post it is, and its reactions and answers. Press anywhere on it to open its thread.
 */
export function postCard(post = 'post', opts: { open?: boolean } = {}): SchemaNode {
  const open = go('~/home', `{ post: ${post}.id }`);
  const topic = topicOf(post);
  return card(
    {
      p: '500',
      pt: $(`count(local.pinned.filter(l, l.node == ${post}.id)) ? '300' : '500'`),
      gap: '400',
      hoverProps: opts.open ? {} : { borderColor: 'border-hover', shadow: 'md' },
      transition: 'box-shadow 200, border-color 200',
    },
    when(
      `count(local.pinned.filter(l, l.node == ${post}.id)) > 0`,
      row(
        { gap: '6px', ay: 'center', mb: '-8px' },
        icon('push-pin', { size: 'xs', color: 'accent-text' }),
        t({ fontSize: '100', fontWeight: 'semibold', color: 'accent-text' }, 'Pinned by stewards'),
      ),
    ),
    row(
      { ax: 'between', ay: 'center', gap: '300' },
      byline(`${post}.author`, [when_(`${post}.createdAt`), when(topic, dot), topicDot(topic)]),
      postMenu(post),
    ),
    when(
      `local.editing == ${post}.id`,
      editor(post),
      press(
        opts.open ? null : open,
        { direction: 'column', gap: '300', ax: 'start', cursor: opts.open ? 'auto' : 'pointer' },
        [
          when(`${post}.title`, t({ variant: 'heading-sm', fontSize: '500', lineHeight: 'snug' }, $(`${post}.title`))),
          t(
            { fontSize: '300', lineHeight: 'relaxed', whiteSpace: 'pre-line', lines: opts.open ? 0 : 6 },
            $(`${post}.textContent`),
          ),
        ],
      ),
    ),
    gallery(post),
    linkPreview(post),
    pollOptions(post),
    eventEmbed(post),
    row(
      { ax: 'between', ay: 'center', gap: '300', pt: '100' },
      reactions(post),
      opts.open
        ? row({})
        : when(
            `${post}.$replies > 0`,
            repliesLink(post, open),
            press(
              open,
              {
                gap: '200',
                ay: 'center',
                px: '200',
                py: '100',
                r: 'pill',
                flex: '0 0 auto',
                hoverProps: { bg: 'item-hover' },
              },
              [
                icon('chat-circle', { size: 'sm', color: 'text-muted' }),
                t({ fontSize: '200', fontWeight: 'medium', color: 'text-muted' }, 'Reply'),
              ],
            ),
          ),
    ),
  );
}

// ============================================================================ the composer

/** The box a post starts in: the reader's face, room to write, what to attach, who sees it. */
const ATTACH = [
  { id: 'link', icon: 'link', label: 'Add a link' },
  { id: 'poll', icon: 'chart-bar', label: 'Ask a poll' },
  { id: 'event', icon: 'calendar-blank', label: 'Share an event' },
];

/**
 * What the composer will post besides its words, as `createPost` blocks: the pictures picked, then
 * the link, poll or event the open tray holds. The words of a poll are its question.
 */
const COMPOSED_BLOCKS =
  'concat(' +
  "(local.images ?? []).map(i, { key: i.fileToken, entity: 'ImageBlock', fields: { src: i, altText: '' } }), " +
  "local.attach == 'link' && trim(local.linkUrl ?? '') != '' ? [{ key: 'link', entity: 'LinkBlock', fields: { url: startsWith(trim(local.linkUrl), 'http') ? trim(local.linkUrl) : 'https://' + trim(local.linkUrl), title: trim(local.linkUrl) } }] : [], " +
  "local.attach == 'poll' && count(pollsTally({ options: local.pollOptions })) > 1 ? [{ key: 'poll', entity: 'Poll', fields: { question: trim(local.draft), options: local.pollOptions, closed: false } }] : [], " +
  "local.attach == 'event' && local.shareEvent ? [{ key: 'event', entity: 'EmbedBlock', fields: { target: local.shareEvent, targetType: 'CollectionBlock', label: find(local.events, { id: local.shareEvent }).title, displayMode: 'card' } }] : []" +
  ')';

/** Something to post: words, or at least a picture or an event to share. */
const CAN_POST =
  "(trim(local.draft ?? '') != '' || count(local.images ?? []) > 0 || (local.attach == 'event' && local.shareEvent)) && " +
  "(local.attach != 'poll' || (trim(local.draft ?? '') != '' && count(pollsTally({ options: local.pollOptions })) > 1))";

const field = (local: string, placeholder: string): SchemaNode => ({
  type: 'we-input',
  props: {
    placeholder,
    size: 'sm',
    value: $(`local.${local}`),
    onInput: { $setLocal: local, value: $('arg.detail') },
  },
});

function attachTray(): SchemaNode {
  return col(
    { gap: '200', pl: '700', ml: '300' },
    when(
      'count(local.images ?? []) > 0',
      row(
        { gap: '200', wrap: true },
        each(
          'local.images',
          'img',
          col(
            {
              position: 'relative',
              width: '96px',
              height: '96px',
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
            } as unknown as SchemaNode,
          ),
        ),
      ),
    ),
    when("local.attach == 'link'", field('linkUrl', 'Paste a link — https://…')),
    when(
      "local.attach == 'poll'",
      col({ gap: '100' }, field('pollOptions', 'Choices, separated by commas — your words above are the question')),
    ),
    when(
      "local.attach == 'event'",
      row(
        { gap: '200', wrap: true },
        each(
          `slice(local.events.filter(e, ${whenOf('e')}.startDate >= ${TODAY}), 0, 6)`,
          'ev',
          chip($('ev.title'), 'local.shareEvent == ev.id', {
            $setLocal: 'shareEvent',
            value: $("local.shareEvent == ev.id ? '' : ev.id"),
          }),
        ),
      ),
    ),
  );
}

export function composer(): SchemaNode {
  const me = 'first(identity.ownDids)';
  const reset = [
    { $setLocal: 'draft', value: '' },
    { $setLocal: 'images', value: [] },
    { $setLocal: 'attach', value: '' },
    { $setLocal: 'linkUrl', value: '' },
    { $setLocal: 'pollOptions', value: '' },
    { $setLocal: 'shareEvent', value: '' },
  ];
  return card(
    { p: '400', pb: '300', gap: '300' },
    row(
      { gap: '300', ay: 'start' },
      avatar(me, 'md'),
      col(
        { flex: '1', minWidth: '0', pt: '100' },
        {
          type: 'we-textarea',
          props: {
            placeholder: $(
              "local.attach == 'poll' ? 'Ask the commons a question…' : 'Share something with the commons…'",
            ),
            autoGrow: true,
            rows: 2,
            bg: 'transparent',
            border: 'none',
            fontSize: '400',
            value: $('local.draft'),
            onInput: { $setLocal: 'draft', value: $('arg.detail') },
          },
        },
      ),
    ),
    attachTray(),
    row(
      { ax: 'between', ay: 'center', pl: '700', pt: '300', borderTop: '1px solid border', ml: '300' },
      row(
        { gap: '100', ay: 'center' },
        {
          type: 'we-file-upload',
          props: {
            accept: 'image/*',
            multiple: true,
            forget: true,
            border: 'none',
            bg: 'transparent',
            p: '0',
            minHeight: '0',
            width: '32px',
            height: '32px',
            ax: 'center',
            ay: 'center',
            r: '400',
            hoverProps: { bg: 'item-hover' },
            onChange: { $setLocal: 'images', value: $('concat(local.images ?? [], arg.detail ?? [])') },
          },
          children: [icon('image', { color: 'accent-text', size: 'sm' })],
        } as unknown as SchemaNode,
        ...ATTACH.map((a): SchemaNode => ({
          type: 'we-button',
          props: {
            variant: $(`local.attach == '${a.id}' ? 'soft' : 'ghost'`),
            size: 'sm',
            square: true,
            label: a.label,
            onClick: { $setLocal: 'attach', value: $(`local.attach == '${a.id}' ? '' : '${a.id}'`) },
          },
          children: [icon(a.icon, { color: 'accent-text', size: 'sm' })],
        })),
      ),
      row(
        { gap: '300', ay: 'center' },
        row(
          { gap: '100', ay: 'center', display: 'none', smUpProps: { display: 'flex' } },
          icon('user', { size: 'xs', color: 'text-muted' }),
          t(
            { fontSize: '100', color: 'text-muted' },
            $("'Everyone in ' + first(split(spaceSettings.currentSpace.name, ' '))"),
          ),
        ),
        {
          type: 'we-button',
          props: {
            variant: 'solid',
            size: 'sm',
            disabled: $(`!(${CAN_POST})`),
            onClick: [
              {
                $invoke: 'ops.core.createPost',
                args: [
                  $(
                    `{ root: { kind: 'post', mode: 'document', textContent: trim(local.draft ?? '') }, blocks: ${COMPOSED_BLOCKS}, container: spaceSettings.currentSpace.root }`,
                  ),
                ],
                onSuccess: reset,
              },
            ],
          },
          children: ['Post'],
        },
      ),
    ),
  );
}

// ============================================================================ the almanac

/** The garden's week: the season's headline, the frost, the light, and what to sow. */
export function almanacCard(a = 'first(local.almanac)'): SchemaNode {
  return col(
    { width: '100%', bg: 'accent-soft', border: '1px solid accent-border', r: 'surface', p: '400', gap: '300' },
    row(
      { ax: 'between', ay: 'baseline' },
      t({ variant: 'heading-sm', fontSize: '400', color: 'accent-text', letterSpacing: 'tight' }, 'Garden almanac'),
      t({ fontSize: '100', fontWeight: 'medium', color: 'accent-text', opacity: 0.8 }, $(`'Week ' + ${a}.week`)),
    ),
    row(
      { gap: '200', ay: 'center', p: '300', r: '500', bg: 'surface' },
      icon('snowflake', { size: 'sm', color: 'blue-text' }),
      t({ fontSize: '200', fontWeight: 'semibold' }, $(`${a}.frost`)),
    ),
    row(
      { ax: 'between', ay: 'center', px: '100' },
      row(
        { gap: '6px', ay: 'center' },
        icon('sun', { size: 'xs', color: 'text-muted' }),
        t({ fontSize: '100', color: 'text-muted' }, 'Sunrise'),
        t({ fontSize: '100', fontWeight: 'semibold' }, $(`${a}.sunrise`)),
      ),
      row(
        { gap: '6px', ay: 'center' },
        t({ fontSize: '100', color: 'text-muted' }, 'Sunset'),
        t({ fontSize: '100', fontWeight: 'semibold' }, $(`${a}.sunset`)),
      ),
    ),
    col(
      { gap: '6px', px: '100' },
      t({ variant: 'overline', fontSize: '100', color: 'accent-text', fontWeight: 'bold' }, 'Sow & do now'),
      each(
        `split(${a}.sow, '\\n')`,
        'task',
        row(
          { gap: '200', ay: 'center' },
          icon('plant', { size: 'xs', color: 'accent-text' }),
          t({ fontSize: '200' }, $('task')),
        ),
      ),
    ),
  );
}

// ============================================================================ an event

/** Who is on each event and the reader's own answers, from the involvements. */
export const ON_EVENTS =
  'involvement({ rows: local.involvements, types: vocabulary.involvementKinds, me: identity.ownDids })';
export const myAnswer = (event: string) => `${ON_EVENTS}.answers[${event}.id]`;
export const goingOf = (event: string) =>
  `distinct(concat(${ON_EVENTS}.byNode[${event}.id].responsible, ${ON_EVENTS}.byNode[${event}.id].committed))`;
export const maybeOf = (event: string) => `${ON_EVENTS}.byNode[${event}.id].interested`;
export const hostsOf = (event: string) => `${ON_EVENTS}.byNode[${event}.id].responsible`;

export const EVENT_QUERIES = {
  ...TOPIC_QUERIES,
  events: {
    entity: 'CollectionBlock',
    where: { kind: 'event' },
    include: { ...EVENT_INCLUDE, thread: true, responses: true },
  },
  involvements: { entity: 'Involvement' },
  places: { entity: 'LocationBlock' },
};

const placeOf = (at: string) =>
  `find(local.places, { id: ${at}.location }) ? find(local.places, { id: ${at}.location }).name : ''`;

/** The time an event runs, `10:30–13:00`. */
export const timeRange = (at: string, props: Record<string, unknown> = {}): SchemaNode =>
  row(
    { gap: '0', ay: 'center' },
    {
      type: 'we-timestamp',
      props: { value: $(`${at}.startDate`), hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...props },
    },
    t(props, '–'),
    {
      type: 'we-timestamp',
      props: { value: $(`${at}.endDate`), hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...props },
    },
  );

/** A topic as a soft chip: the colour's dot and its name on the colour's tint. */
export const topicChip = (topic: string): SchemaNode =>
  when(
    topic,
    row(
      { gap: '6px', ay: 'center', px: '200', height: '22px', r: 'pill', bg: $(`${topic}.color + '-soft'`) },
      row({ width: '6px', height: '6px', r: 'full', bg: $(`${topic}.color`) }),
      t({ fontSize: '100', fontWeight: 'medium', color: $(`${topic}.color + '-text'`) }, $(`${topic}.name`)),
    ),
  );

/** The reader's answer as a badge on the picture: Going, Maybe, or an invitation to answer. */
const answerBadge = (event: string): SchemaNode =>
  row(
    {
      position: 'absolute',
      top: '200',
      right: '200',
      gap: '100',
      ay: 'center',
      px: '300',
      height: '26px',
      r: 'pill',
      shadow: 'sm',
      bg: $(
        `${myAnswer(event)} == 'going' ? 'accent' : ${myAnswer(event)} == 'maybe' ? 'warning-soft' : 'surface-raised'`,
      ),
    },
    when(`${myAnswer(event)} == 'going'`, icon('check', { size: 'xs', color: 'on-accent', weight: 'bold' })),
    t(
      {
        fontSize: '100',
        fontWeight: 'semibold',
        color: $(
          `${myAnswer(event)} == 'going' ? 'on-accent' : ${myAnswer(event)} == 'maybe' ? 'warning-text' : 'text'`,
        ),
      },
      $(`${myAnswer(event)} == 'going' ? 'Going' : ${myAnswer(event)} == 'maybe' ? 'Maybe' : 'RSVP'`),
    ),
  );

/** An event as a row of the list: the date tile, when it is, what, where, who is going, its picture. */
export function eventRow(event = 'event'): SchemaNode {
  const at = whenOf(event);
  return press(
    go('~/events', `{ id: ${event}.id }`),
    {
      width: '100%',
      gap: '500',
      p: '400',
      pl: '500',
      r: 'surface',
      bg: 'surface',
      border: '1px solid border',
      shadow: 'sm',
      hoverProps: { borderColor: 'border-hover', shadow: 'md' },
      transition: 'box-shadow 200, border-color 200',
    },
    [
      dateTile(`${at}.startDate`, 'md'),
      col(
        { flex: '1', minWidth: '0', gap: '200', ax: 'start' },
        row(
          { gap: '200', ay: 'center' },
          {
            type: 'we-timestamp',
            props: {
              value: $(`${at}.startDate`),
              relative: true,
              fontSize: '100',
              fontWeight: 'bold',
              color: 'warning-text',
              textTransform: 'uppercase',
            },
          },
          topicChip(topicOf(event)),
        ),
        t(
          { fontSize: '500', fontWeight: 'semibold', letterSpacing: 'tight', truncate: true, variant: 'heading-sm' },
          $(`${event}.title`),
        ),
        row(
          { gap: '200', ay: 'center', wrap: true },
          icon('clock', { size: 'xs', color: 'text-muted' }),
          timeRange(at, { fontSize: '200', color: 'text-muted' }),
          row({ width: '100' }),
          icon('map-pin', { size: 'xs', color: 'text-muted' }),
          t({ fontSize: '200', color: 'text-muted', truncate: true }, $(placeOf(at))),
        ),
        row(
          { gap: '200', ay: 'center', pt: '100' },
          {
            type: 'AvatarStack',
            props: {
              avatars: $(`${goingOf(event)}.map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d })`),
              size: 'xs',
              max: 5,
            },
          },
          t({ fontSize: '100', color: 'text-muted' }, $(`count(${goingOf(event)}) + ' going'`)),
        ),
      ),
      col(
        {
          width: '176px',
          height: '116px',
          r: '500',
          overflow: 'hidden',
          flex: '0 0 auto',
          position: 'relative',
          display: 'none',
          smUpProps: { display: 'flex' },
        },
        {
          type: 'we-image',
          props: { src: $(`${coverOf(event)}.src`), alt: '', fit: 'cover', width: '100%', height: '100%' },
        },
        answerBadge(event),
      ),
    ],
  );
}

// ============================================================================ a message group

/**
 * What can be done to a message, floating at its top right: react, answer in a thread, and from the
 * corner pin it or — the author — delete it.
 */
function messageActions(message: string): SchemaNode {
  const pins = `local.pinned.filter(l, l.node == ${message}.id)`;
  const tool = (name: string): SchemaNode =>
    row(
      { width: '30px', height: '30px', ax: 'center', ay: 'center', r: '300', hoverProps: { bg: 'item-hover' } },
      icon(name, { size: 'sm', color: 'text-muted' }),
    );
  return row(
    {
      position: 'absolute',
      top: '-14px',
      right: '20px',
      zIndex: 2,
      gap: '2px',
      p: '2px',
      bg: 'surface',
      border: '1px solid border',
      r: '400',
      shadow: 'sm',
    },
    popover(tool('smiley'), reactionPicker(message), { placement: 'bottom-end', label: 'Add a reaction' }),
    when(
      '!navigation.params.thread',
      press(
        go('~/chat', `{ id: navigation.params.id, thread: ${message}.id }`),
        { r: '300' },
        [tool('chat-teardrop-text')],
        'Reply in thread',
      ),
    ),
    menu(
      tool('dots-three'),
      [
        {
          label: 'Pin to the channel',
          icon: 'push-pin',
          when: `count(${pins}) == 0`,
          onSelect: { $invoke: 'record.create', args: ['SpaceLandmark', $(`{ name: 'pinned', node: ${message}.id }`)] },
        },
        {
          label: 'Unpin',
          icon: 'push-pin-slash',
          when: `count(${pins}) > 0`,
          onSelect: { $invoke: 'record.delete', args: ['SpaceLandmark', $(`first(${pins}).id`)] },
        },
        {
          label: 'Delete',
          icon: 'trash',
          tone: 'danger',
          when: `${message}.author in identity.ownDids`,
          onSelect: { $invoke: 'ops.core.deletePost', args: [$(`{ post: ${message}.id }`)] },
        },
      ],
      { label: 'More' },
    ),
  );
}

/**
 * Messages in a channel: a run from one person within a few minutes is one group, with their face
 * and name once. A message's own reactions and quoted reply hang under its words; a thread under it
 * says how many answered.
 */
export function messageGroup(message = 'message', prev = 'prev'): SchemaNode {
  const quoted = `local.messages.find(q, q.responses.exists(x, x == ${message}.id || x.id == ${message}.id))`;
  const grouped = `(${prev} && ${prev}.author == ${message}.author && !(${quoted}))`;
  return row(
    {
      gap: '300',
      px: '500',
      py: $(`${grouped} ? '2px' : '200'`),
      pt: $(`${grouped} ? '2px' : '300'`),
      width: '100%',
      ay: 'start',
      bg: $(`${message}.mentions.exists(m, m in identity.ownDids) ? 'warning-soft' : 'transparent'`),
      borderLeft: $(
        `${message}.mentions.exists(m, m in identity.ownDids) ? '2px solid warning' : '2px solid transparent'`,
      ),
      hoverProps: { bg: $(`${message}.mentions.exists(m, m in identity.ownDids) ? 'warning-soft' : 'surface-hover'`) },
      position: 'relative',
      // The actions are drawn on the message the pointer last came into, held by its id rather than
      // a flag per row: leaving for the reaction picker must not take the picker's trigger away.
      onMouseEnter: { $setLocal: 'hovered', value: $(`${message}.id`) },
    },
    when(`local.hovered == ${message}.id`, messageActions(message)),
    when(
      grouped,
      col(
        { width: '40px', flex: '0 0 auto', ay: 'end', pt: '2px' },
        {
          type: 'we-timestamp',
          props: {
            value: $(`${message}.createdAt`),
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
            fontSize: '11px',
            color: 'text-faint',
            opacity: 0,
          },
        },
      ),
      col({ flex: '0 0 auto', pt: '2px' }, avatar(`${message}.author`, 'md')),
    ),
    col(
      { flex: '1', minWidth: '0', gap: '6px' },
      when(
        `!(${grouped})`,
        row(
          { gap: '200', ay: 'baseline' },
          t({ fontSize: '300', fontWeight: 'semibold' }, $(`${profile(`${message}.author`)}.name`)),
          roleBadge(`${message}.author`),
          {
            type: 'we-timestamp',
            props: {
              value: $(`${message}.createdAt`),
              hour: '2-digit',
              minute: '2-digit',
              hourCycle: 'h23',
              fontSize: '100',
              color: 'text-faint',
            },
          },
        ),
      ),
      when(
        quoted,
        row(
          { gap: '200', ay: 'center', pl: '300', borderLeft: '2px solid border-strong' },
          avatar(`${quoted}.author`, 'xxs'),
          t(
            { fontSize: '200', fontWeight: 'semibold', color: 'text-muted' },
            $(`first(split(${profile(`${quoted}.author`)}.name, ' '))`),
          ),
          t({ fontSize: '200', color: 'text-muted', truncate: true, flex: '1' }, $(`${quoted}.textContent`)),
        ),
      ),
      t({ fontSize: '300', lineHeight: 'normal', whiteSpace: 'pre-line' }, $(`${message}.textContent`)),
      each(
        `${message}.children.filter(c, c.src)`,
        'pic',
        col(
          {
            width: '100%',
            maxWidth: '380px',
            aspectRatio: '3 / 2',
            r: '500',
            overflow: 'hidden',
            border: '1px solid border',
          },
          {
            type: 'we-image',
            props: { src: $('pic.src'), alt: $('pic.altText'), fit: 'cover', width: '100%', height: '100%' },
          },
        ),
      ),
      each(
        `${message}.children.filter(c, c.mimeType)`,
        'file',
        row(
          {
            gap: '300',
            ay: 'center',
            p: '300',
            pr: '400',
            r: '500',
            border: '1px solid border',
            bg: 'surface',
            maxWidth: '360px',
            hoverProps: { borderColor: 'border-hover' },
          },
          row(
            {
              width: '36px',
              height: '36px',
              r: '400',
              bg: 'danger-soft',
              ax: 'center',
              ay: 'center',
              flex: '0 0 auto',
            },
            icon('file-pdf', { color: 'danger-text' }),
          ),
          col(
            { flex: '1', minWidth: '0' },
            t({ fontSize: '200', fontWeight: 'semibold', truncate: true }, $('file.name')),
            t({ fontSize: '100', color: 'text-muted' }, $("'PDF · ' + round(file.size / 1024) + ' KB'")),
          ),
          icon('download-simple', { size: 'sm', color: 'text-muted' }),
        ),
      ),
      col({ maxWidth: '420px', width: '100%' }, eventEmbed(message)),
      when(`count(${message}.signals) > 0`, reactions(message, { size: 'xs' })),
      when(
        `${message}.$threadCount > 0`,
        press(
          go('~/chat', `{ id: navigation.params.id, thread: ${message}.id }`),
          { gap: '200', ay: 'center', py: '100', pr: '300', r: '400', hoverProps: { bg: 'surface' } },
          [
            {
              type: 'AvatarStack',
              props: {
                avatars: $(
                  `distinct(${message}.$threadPeople.map(r, r.author)).map(d, { image: find(identity.profiles, { did: d }).avatar, hash: d })`,
                ),
                size: 'xxs',
                max: 3,
              },
            },
            t(
              { fontSize: '200', fontWeight: 'semibold', color: 'accent-text' },
              $(`${message}.$threadCount + ' ' + plural(${message}.$threadCount, 'reply', 'replies')`),
            ),
            t({ fontSize: '100', color: 'text-faint' }, 'Last reply'),
            {
              type: 'we-timestamp',
              props: {
                value: $(`last(${message}.$threadPeople).createdAt`),
                relative: true,
                relativeStyle: 'narrow',
                fontSize: '100',
                color: 'text-faint',
              },
            },
          ],
        ),
      ),
    ),
  );
}

// ============================================================================ a member card

/** A member: their face, name and role, their plot and pronouns, what they grow. */
export function memberCard(did = 'person'): SchemaNode {
  const g = `find(local.gardeners, { agent: ${did} })`;
  return press(
    go('~/profile', `{ id: ${did} }`),
    {
      width: '100%',
      direction: 'column',
      ay: 'start',
      gap: '200',
      p: '400',
      r: 'surface',
      bg: 'surface',
      border: '1px solid border',
      shadow: 'sm',
      height: '100%',
      hoverProps: { borderColor: 'border-hover', shadow: 'md', y: -2 },
      transition: 'box-shadow 200, border-color 200, transform 200',
    },
    [
      presentAvatar(did, 'lg'),
      col(
        { gap: '2px', width: '100%', ax: 'start', pt: '200' },
        row(
          { gap: '200', ay: 'center', minWidth: '0' },
          t({ fontSize: '300', fontWeight: 'semibold', truncate: true }, $(`${profile(did)}.name`)),
          roleBadge(did),
        ),
        t(
          { fontSize: '100', color: 'text-muted', truncate: true },
          $(`'@' + ${profile(did)}.handle + (${g} ? ' · ' + ${g}.pronouns + ' · Plot ' + ${g}.plot : '')`),
        ),
      ),
      when(
        g,
        col(
          { gap: '300', width: '100%', ax: 'start', flex: '1', ay: 'between' },
          t({ fontSize: '200', color: 'text-muted', lines: 2, textAlign: 'left' }, $(`${profile(did)}.bio`)),
          row(
            { gap: '6px', wrap: true },
            each(
              `slice(split(${g}.grows, ', '), 0, 3)`,
              'crop',
              row(
                { px: '200', height: '22px', ay: 'center', r: 'pill', bg: 'surface-sunken' },
                t({ fontSize: '100', color: 'text-muted' }, $('crop')),
              ),
            ),
          ),
        ),
      ),
    ],
  );
}

// ============================================================================ a notification row

const NOTICE_ICON = `{ mention: 'at', reply: 'chat-circle', reaction: 'heart', event: 'calendar-check', join: 'hand-waving', poll: 'chart-bar', role: 'shield-check' }`;
const NOTICE_TONE = `{ mention: 'warning', reply: 'blue', reaction: 'pink', event: 'accent', join: 'purple', poll: 'orange', role: 'teal' }`;

/** One notification: who, what to what, a line of it, when — unread ones marked and tinted. */
export function noticeRow(n = 'notice'): SchemaNode {
  const actors = `split(${n}.actors, ',')`;
  return press(
    [
      {
        $if: {
          condition: $(`!${n}.read`),
          then: { $invoke: 'record.update', args: ['Notice', $(`${n}.id`), { read: true }] },
        },
      },
      go(
        $(`'~/' + ${n}.page`),
        `${n}.record ? (${n}.page == 'home' ? { post: ${n}.record } : { id: ${n}.record }) : {}`,
      ),
    ],
    {
      width: '100%',
      gap: '400',
      px: '500',
      py: '400',
      ay: 'start',
      bg: $(`${n}.read ? 'transparent' : 'surface-raised'`),
      borderBottom: '1px solid border',
      hoverProps: { bg: 'surface-hover' },
    },
    [
      col(
        { position: 'relative', flex: '0 0 auto' },
        avatar(`first(${actors})`, 'md'),
        row(
          {
            position: 'absolute',
            right: '-4px',
            bottom: '-4px',
            width: '20px',
            height: '20px',
            r: 'full',
            ax: 'center',
            ay: 'center',
            border: '2px solid surface',
            bg: $(`${NOTICE_TONE}[${n}.kind]`),
          },
          when(
            `${n}.emoji`,
            t({ fontSize: '10px', lineHeight: 'none' }, $(`${n}.emoji`)),
            icon($(`${NOTICE_ICON}[${n}.kind]`), { size: '10px', weight: 'bold', color: 'white' }),
          ),
        ),
      ),
      col(
        { flex: '1', minWidth: '0', gap: '100', ax: 'start' },
        t(
          { fontSize: '300', textAlign: 'left', lineHeight: 'snug' },
          {
            type: 'we-text',
            props: { inline: true, fontWeight: 'semibold' },
            children: [$(`join(${actors}.map(a, first(split(${profile('a')}.name, ' '))), ', ')`)],
          },
          ' ',
          { type: 'we-text', props: { inline: true, color: 'text-muted' }, children: [$(`${n}.text`)] },
          ' ',
          { type: 'we-text', props: { inline: true, fontWeight: 'semibold' }, children: [$(`${n}.target`)] },
        ),
        when(
          `${n}.snippet`,
          t({ fontSize: '200', color: 'text-muted', truncate: true, maxWidth: '100%' }, $(`${n}.snippet`)),
        ),
        {
          type: 'we-timestamp',
          props: { value: $(`${n}.createdAt`), relative: true, fontSize: '100', color: 'text-faint' },
        },
      ),
      when(`!${n}.read`, row({ width: '8px', height: '8px', r: 'full', bg: 'warning', mt: '200', flex: '0 0 auto' })),
    ],
  );
}

// ============================================================================ as parts

const part = (
  id: string,
  name: string,
  description: string,
  kinds: string[],
  sample: Record<string, unknown>,
  node: SchemaNode,
  extra: Record<string, unknown> = {},
): TemplateSchema & { id: string } =>
  ({
    schemaVersion: 1,
    id: `hollyhock-${id}`,
    meta: { name, description, icon: 'puzzle-piece', role: 'part', kinds, sample, ...extra },
    ...node,
  }) as TemplateSchema & { id: string };

const ME = 'did:preview:me';
const ROSA = 'did:hollyhock:rosa';
const AT = '2026-12-11T08:12:00.000Z';

/** The rows every part that draws a person reads: who holds which role. */
const PEOPLE_SAMPLE = {
  grants: [{ id: 'sample-grant', agent: ROSA, role: 'steward' }],
  roles: [{ id: 'sample-role', slug: 'steward', name: 'Steward' }],
  gardeners: [
    {
      id: 'sample-gardener',
      agent: ROSA,
      plot: 1,
      pronouns: 'she/her',
      status: 'Checking the frost cloth',
      grows: 'No-dig beds, Squash, Chillies',
    },
  ],
};
const TOPIC_SAMPLE = {
  topics: [{ id: 'sample-topic', name: 'Frost watch', color: 'blue' }],
  about: [{ id: 'sample-about', source: 'sample-post', target: 'sample-topic' }],
};
const SIGNAL_SAMPLE = {
  signalTypes: [{ id: 'sample-thanks', name: 'Thanks', slug: 'thanks', icon: '🙏', mode: 'toggle' }],
};

/** A part: one query's rows drawn by one piece, with the other queries the piece reads. */
const listPart = (
  query: string,
  as: string,
  node: SchemaNode,
  queries: Record<string, unknown>,
  props: Record<string, unknown> = { gap: '400' },
): SchemaNode =>
  ({
    type: 'Column',
    props: { width: '100%', ...props },
    $queries: queries,
    children: [each(`local.${query}`, as, node)],
  }) as SchemaNode;

export const parts: Array<TemplateSchema & { id: string }> = [
  part(
    'post-card',
    'Post card',
    'A post with its media in the shape of its kind (pictures, a link, a poll, an event), its reactions and who answered.',
    ['CollectionBlock', 'Signal', 'SignalType', 'Topic', 'Relationship', 'RoleGrant', 'Role', 'SpaceLandmark'],
    {
      ...PEOPLE_SAMPLE,
      ...TOPIC_SAMPLE,
      ...SIGNAL_SAMPLE,
      pinned: [{ id: 'sample-pin', name: 'pinned', node: 'sample-post' }],
      posts: [
        {
          id: 'sample-post',
          kind: 'post',
          author: ROSA,
          createdAt: AT,
          title: 'Hard frost tonight — cover your brassicas',
          textContent: 'Forecast says −4° by 2am. The frost cloth is in the long box by the shed.',
          children: [],
          signals: [{ id: 'sample-signal', signalTypeId: 'sample-thanks', author: ME, value: 1 }],
          $replies: 14,
          $repliers: [{ id: 'sample-reply', author: ROSA }],
        },
      ],
    },
    listPart('posts', 'post', postCard('post'), {
      ...POST_QUERIES,
      posts: {
        entity: 'CollectionBlock',
        where: { kind: 'post' },
        include: POST_INCLUDE,
        order: { createdAt: 'desc' },
      },
    }),
  ),
  part(
    'poll',
    'Poll choices',
    'A poll’s choices as bars filled to their share, the reader’s own ticked; pressing one votes.',
    ['CollectionBlock', 'Poll', 'Vote'],
    {
      posts: [
        {
          id: 'sample-poll-post',
          children: [
            {
              id: 'sample-poll',
              question: 'Which seeds?',
              options: 'Cherokee Purple,Painted Lady,Crown Prince',
              closed: false,
            },
          ],
        },
      ],
      votes: [
        { id: 'v1', pollId: 'sample-poll', option: 'Cherokee Purple', author: ME },
        { id: 'v2', pollId: 'sample-poll', option: 'Painted Lady', author: ROSA },
      ],
    },
    listPart('posts', 'post', pollOptions('post'), {
      votes: { entity: 'Vote' },
      posts: { entity: 'CollectionBlock', where: { kind: 'post' }, include: { children: true } },
    }),
    { requires: { modules: ['polls'] } },
  ),
  part(
    'composer',
    'Composer',
    'The box a post starts in: the reader’s face, room to write, what to attach and who will see it.',
    ['CollectionBlock'],
    {},
    {
      type: 'Column',
      props: { width: '100%' },
      $localState: { draft: { type: 'string', initial: '' } },
      children: [composer()],
    },
  ),
  part(
    'almanac',
    'Garden almanac',
    'The week in the garden: the frost warning, sunrise and sunset, and what to sow now.',
    ['Almanac'],
    {
      almanac: [
        {
          id: 'sample-almanac',
          week: 50,
          season: 'Early winter',
          frost: 'Hard frost likely tonight, −4°',
          sunrise: '07:58',
          sunset: '15:53',
          sow: 'Garlic (last call)\nBroad beans under cloth',
        },
      ],
    },
    {
      type: 'Column',
      props: { width: '100%' },
      $queries: { almanac: { entity: 'Almanac', order: { week: 'desc' }, limit: 1 } },
      children: [almanacCard()],
    },
  ),
  part(
    'event-row',
    'Event row',
    'An event in a list: the date tile, how soon, its topic, what and when and where, who is going, its picture and the reader’s answer.',
    ['CollectionBlock', 'EventBlock', 'LocationBlock', 'ImageBlock', 'Involvement', 'Topic', 'Relationship'],
    {
      ...TOPIC_SAMPLE,
      events: [
        {
          id: 'sample-event',
          title: 'Wreath-making workshop',
          children: [
            {
              id: 'sample-when',
              startDate: '2026-12-13T10:30:00.000Z',
              endDate: '2026-12-13T13:00:00.000Z',
              location: 'sample-place',
            },
          ],
        },
      ],
      places: [{ id: 'sample-place', name: 'Polytunnel' }],
      involvements: [{ id: 'sample-going', node: 'sample-event', agent: ME, kind: 'going' }],
    },
    listPart('events', 'event', eventRow('event'), EVENT_QUERIES, { gap: '300' }),
  ),
  part(
    'message-group',
    'Message group',
    'Chat messages grouped by sender, with quoted replies, pictures, files, reactions and a thread link; a mention of the reader is lit.',
    ['CollectionBlock', 'ImageBlock', 'FileBlock', 'Signal', 'SignalType', 'RoleGrant', 'Role'],
    {
      ...PEOPLE_SAMPLE,
      ...SIGNAL_SAMPLE,
      messages: [
        {
          id: 'sample-message',
          author: ROSA,
          createdAt: '2026-12-11T10:02:00.000Z',
          textContent: '@Iris the cold frame lid would be perfect for the seedling bench.',
          mentions: [ME],
          children: [],
          signals: [],
        },
        {
          id: 'sample-message-2',
          author: ROSA,
          createdAt: '2026-12-11T10:03:00.000Z',
          textContent: 'Also: whoever left the jar of chilli jam on the bench, you are a hero.',
          mentions: [],
          children: [],
          signals: [],
        },
      ],
    },
    listPart(
      'messages',
      'message',
      messageGroup(),
      {
        ...PEOPLE_QUERIES,
        ...SIGNAL_QUERIES,
        messages: {
          entity: 'CollectionBlock',
          where: { kind: 'message' },
          include: {
            children: true,
            signals: true,
            responses: { select: ['id'] },
            $threadCount: { from: 'thread', count: true },
            $threadPeople: { from: 'thread' },
          },
          order: { createdAt: 'asc' },
        },
      },
      {},
    ),
  ),
  part(
    'member-card',
    'Member card',
    'A member: face with presence, name, handle and pronouns, role, a line of their bio, their plot and what they grow.',
    ['Gardener', 'RoleGrant', 'Role'],
    PEOPLE_SAMPLE,
    listPart('gardeners', 'g', memberCard('g.agent'), PEOPLE_QUERIES, { gap: '300' }),
  ),
  part(
    'notification-row',
    'Notification row',
    'One notification: who did what to which thing, a line of it and when; unread ones tinted and marked.',
    ['Notice'],
    {
      notices: [
        {
          id: 'sample-notice',
          kind: 'mention',
          recipient: ME,
          actors: ROSA,
          text: 'mentioned you in',
          target: '#plot-swaps',
          snippet: '@Iris the cold frame lid…',
          page: 'chat',
          read: false,
          createdAt: '2026-12-11T10:02:00.000Z',
        },
      ],
    },
    listPart(
      'notices',
      'notice',
      noticeRow('notice'),
      { notices: { entity: 'Notice', order: { createdAt: 'desc' } } },
      {},
    ),
  ),
];

export type { Expr };
