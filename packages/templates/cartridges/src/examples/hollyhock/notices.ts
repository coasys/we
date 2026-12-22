/**
 * What somebody should hear about, worked out from what is already in the space: an answer to
 * something they wrote, a message naming them, an answer to an event they are hosting.
 *
 * Nothing here is a record. A notification is a question whose answers have a newest the reader has
 * not got to — so the page asks the question, and one read marker says how far they have looked. It
 * costs the space nothing to have them, nobody can write one to somebody else, and one is gone as
 * soon as what it was about is.
 *
 * The four reads are small on purpose, because the sidebar holds them open on every page for its
 * count: the newest few of each, and only the fields a row draws. So an answer to something further
 * back than {@link MINE_READ} things the reader wrote goes unmentioned.
 */
import type { SchemaNode } from '@we/schema-shared';

import { $, avatar, CHANNELS, col, go, icon, press, profile, row, t, when } from './ui.ts';

const MINE_READ = 60;
const ANSWERS_READ = 30;
const MESSAGES_READ = 100;
const RSVPS_READ = 40;

/** What a row says about where something was said: the post, the event, or the message and its channel. */
const SUBJECT = { select: ['kind', 'title', 'textContent', 'partOf'] };

export const NOTICE_QUERIES = {
  mine: {
    entity: 'CollectionBlock',
    // By author alone, which a backend answers from its newest few; a kind beside it reads them all.
    where: { author: $('identity.ownDids') },
    select: ['kind', 'title'],
    order: { createdAt: 'desc' },
    limit: MINE_READ,
  },
  answers: {
    entity: 'CollectionBlock',
    where: { author: { not: $('concat(identity.ownDids, identity.mutedDids)') } },
    scope: { anchor: 'CollectionBlock', via: 'responses', anchorId: $('local.mine.map(m, m.id)') },
    select: ['author', 'createdAt', 'textContent', 'respondsTo'],
    include: { inThread: SUBJECT },
    order: { createdAt: 'desc' },
    limit: ANSWERS_READ,
    when: $('count(local.mine) > 0'),
  },
  // Every recent message and post, narrowed to the ones naming the reader here: a backend is not asked to
  // match on what a list of mentions holds.
  said: {
    entity: 'CollectionBlock',
    where: { kind: ['post', 'message'] },
    select: ['kind', 'title', 'author', 'createdAt', 'textContent', 'mentions', 'partOf'],
    order: { createdAt: 'desc' },
    limit: MESSAGES_READ,
  },
  channels: CHANNELS,
  rsvps: {
    entity: 'Involvement',
    where: { kind: ['going', 'maybe'] },
    select: ['agent', 'kind', 'node', 'createdAt'],
    order: { createdAt: 'desc' },
    limit: RSVPS_READ,
  },
};

/** An answer to something the reader wrote, and the thread it is in: a post's, an event's or a message's. */
const ANSWERS = `local.answers.map(a, { id: a.id, kind: 'reply', at: a.createdAt, author: a.author, snippet: a.textContent, on: a.inThread })`;

/** A message or post naming the reader, less the answers already listed. */
const MENTIONS = `local.said
  .filter(s, s.mentions.exists(d, d in identity.ownDids) && !(s.author in identity.ownDids) && !(s.author in identity.mutedDids))
  .filter(s, !local.answers.exists(a, a.id == s.id))
  .map(s, { id: s.id, kind: 'mention', at: s.createdAt, author: s.author, snippet: s.textContent, on: s })`;

/** Somebody saying they are coming to an event the reader started. */
const RSVPS = `local.rsvps
  .filter(r, !(r.agent in identity.ownDids) && local.mine.exists(m, m.kind == 'event' && m.id == r.node))
  .map(r, { id: r.id, kind: r.kind, at: r.createdAt, author: r.agent, snippet: '', on: find(local.mine, { id: r.node }) })`;

/** Everything to hear about, newest first. */
export const NOTICES = `sortBy(concat(${ANSWERS}, ${MENTIONS}, ${RSVPS}), 'at', 'desc')`.replace(/\n\s*/g, ' ');

/**
 * What the reader's marker for this is kept under: the space's own collection, and a word for what of
 * it was read. A marker on the collection alone already means its messages.
 */
export const NOTICES_NODE = "spaceSettings.currentSpace.root + '/notifications'";
const MARKER = `find(identity.readMarkers, { nodeId: ${NOTICES_NODE} })`;
/** How far the reader has looked, as an instant; 0 is before any of them. */
export const SEEN = `(${MARKER} ? time(${MARKER}.lastReadAt) : 0)`;
export const UNSEEN = `${NOTICES}.filter(n, time(n.at) > ${SEEN})`;

export const markSeen = { $invoke: 'identity.markRead', args: [$(NOTICES_NODE)] };

/**
 * Opening the page: looking is what marks them read, so the count goes; `since` carries how far the
 * reader had got before, for the page to go on showing which were new.
 */
export const openNotices = [
  {
    $invoke: 'navigation.navigate',
    args: ['~/notifications', $(`{ query: { since: ${MARKER} ? ${MARKER}.lastReadAt : '0' } }`)],
  },
  markSeen,
];

// ============================================================================ a row

const LOOK = `{ reply: 'chat-circle', mention: 'at', going: 'calendar-check', maybe: 'calendar-blank' }`;
const TONE = `{ reply: 'blue', mention: 'warning', going: 'accent', maybe: 'orange' }`;

/** What it was about, in a few words: a title, the channel, or how the post begins. */
const about = (n: string) =>
  `(${n}.on.kind == 'message' ? '#' + (find(local.channels, { id: ${n}.on.partOf }).title ?? '') : ${n}.on.title ? ${n}.on.title : '“' + join(slice(split(${n}.on.textContent ?? '', ' '), 0, 6), ' ') + (count(split(${n}.on.textContent ?? '', ' ')) > 6 ? '…”' : '”'))`;

const said = (n: string) =>
  `${n}.kind == 'reply' ? 'replied to you' + (${n}.on.kind == 'message' ? ' in' : ' on') : ${n}.kind == 'mention' ? 'mentioned you in' : ${n}.kind == 'going' ? 'is going to' : 'might come to'`;

/** One notification: who, what they did, a line of it and when; a dot on one not seen before. */
export function noticeRow(n = 'notice', unseen = `time(${n}.at) > ${SEEN}`): SchemaNode {
  return press(
    go(
      $(`{ post: '~/home', event: '~/events', message: '~/chat' }[${n}.on.kind] ?? '~/home'`),
      `${n}.on.kind == 'message' ? (${n}.kind == 'reply' ? { id: ${n}.on.partOf, thread: ${n}.on.id } : { id: ${n}.on.partOf }) : ${n}.on.kind == 'event' ? { id: ${n}.on.id } : { post: ${n}.on.id }`,
    ),
    {
      width: '100%',
      gap: 'group',
      /* pinned: notice row's own inset, wider than an item */ px: '500',
      py: '400',
      ay: 'start',
      bg: $(`${unseen} ? 'surface-raised' : 'transparent'`),
      borderBottom: '1px solid border',
      hoverProps: { bg: 'surface-hover' },
    },
    [
      col(
        { position: 'relative', flex: '0 0 auto' },
        avatar(`${n}.author`, 'md'),
        row(
          {
            position: 'absolute',
            right: '-100',
            bottom: '-100',
            width: '20px',
            height: '20px',
            r: 'full',
            ax: 'center',
            ay: 'center',
            border: '200 solid surface',
            bg: $(`${TONE}[${n}.kind]`),
          },
          icon($(`${LOOK}[${n}.kind]`), { size: '250', weight: 'bold', color: 'white' }),
        ),
      ),
      col(
        { flex: '1', minWidth: '0', gap: 'tight', ax: 'start' },
        t(
          { fontSize: '300', textAlign: 'left', lineHeight: 'snug' },
          t({ inline: true, fontWeight: 'semibold' }, $(`${profile(`${n}.author`)}.name`)),
          ' ',
          t({ inline: true, color: 'text-muted' }, $(said(n))),
          ' ',
          t({ inline: true, fontWeight: 'semibold' }, $(about(n))),
        ),
        when(
          `${n}.snippet`,
          t({ fontSize: '200', color: 'text-muted', truncate: true, maxWidth: '100%' }, $(`${n}.snippet`)),
        ),
        {
          type: 'we-timestamp',
          props: { value: $(`${n}.at`), relative: true, fontSize: '100', color: 'text-faint' },
        },
      ),
      when(unseen, row({ width: '8px', height: '8px', r: 'full', bg: 'warning', mt: '200', flex: '0 0 auto' })),
    ],
  );
}
