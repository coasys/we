/**
 * What Hollyhock Commons is made of: WE's own kinds wherever WE has one, and three small shapes of
 * the space's own where it has none.
 *
 * | The mock's record | As WE holds it |
 * | --- | --- |
 * | Member | the person's profile (name, handle, bio, picture) + a `RoleGrant` of one of the space's `Role`s + a `Gardener` (plot, pronouns, status, what they grow, their tallies) |
 * | Topic | a `Topic`, which a post or an event is `about` through a `Relationship` |
 * | Post | a `CollectionBlock` of kind `post`, its body in `textContent`, its media as children: `ImageBlock`s, a `LinkBlock`, a `Poll` (the polls module) or an `EmbedBlock` naming an event |
 * | Pinned | a `SpaceLandmark` named `pinned` |
 * | Reaction | a `Signal` of one of the space's `SignalType`s, one per person — the emoji is the type's icon |
 * | Reply | a `CollectionBlock` of kind `reply` in its parent's `responses` and its subject's `thread` |
 * | Channel / DM | a `CollectionBlock` of kind `channel` / `dm`, its messages its children; a DM's people its `participants` |
 * | Message | a `CollectionBlock` of kind `message`; an attachment a `FileBlock` or `ImageBlock` child; a mention a `mentions` link; a quoted reply a response to the message it quotes; a thread reply a `reply` in its root's thread |
 * | Event | a `CollectionBlock` of kind `event` composed of an `EventBlock` (when, where — a `LocationBlock`), an `ImageBlock` cover and a `TaskBlock` per thing to bring; hosts and RSVPs are `Involvement`s of the space's `InvolvementType`s |
 * | Event comment | a `reply` in the event's thread |
 * | Notification | a `Notice` — WE has no inbox of its own (see GAPS.md) |
 * | Space season | an `Almanac` |
 */
import type { FixtureAgent, FixturePresence, FixtureRecord, FixtureSignalType } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';
import { photo, portrait, rng } from './art.ts';
import {
  channels,
  dms,
  eventComments,
  events,
  type Member,
  members,
  messages,
  notifications,
  posts,
  type Reaction,
  replies,
  roles,
  space,
  topics,
} from './data.ts';

/** The cartridge's id, which is also what the preview names the sample's ids after. */
export const ID = 'hollyhock';

// ------------------------------------------------------------------------------------- shapes

export const gardenerShape = shape('Gardener', {
  icon: 'plant',
  description: 'A member as the garden knows them: their plot, what they grow, and how they are doing.',
  hint: 'A member of the garden: the plot they hold, their pronouns, a status line and what they grow.',
  title: 'agent',
  summary: 'status',
  properties: {
    agent: { type: 'string', required: true, identity: true },
    plot: { type: 'number' },
    pronouns: { type: 'string' },
    status: { type: 'string' },
    grows: { type: 'string' },
    joined: { type: 'string' },
    posts: { type: 'number', default: 0 },
    replies: { type: 'number', default: 0 },
    events: { type: 'number', default: 0 },
    swaps: { type: 'number', default: 0 },
  },
});

export const almanacShape = shape('Almanac', {
  icon: 'sun-horizon',
  description: 'The garden’s week: the season, the light, the frost and what to sow now.',
  hint: 'One week in the garden: its number, the season, sunrise and sunset, a frost warning and what to sow.',
  title: 'season',
  summary: 'frost',
  properties: {
    week: { type: 'number', required: true },
    season: { type: 'string' },
    sunrise: { type: 'string' },
    sunset: { type: 'string' },
    frost: { type: 'string' },
    sow: { type: 'string', control: 'textarea' },
  },
});

export const noticeShape = shape('Notice', {
  icon: 'bell',
  description: 'Something that happened that a member should hear about.',
  hint: 'A notification for one member: who did what to which thing, and whether it has been read.',
  title: 'text',
  summary: 'snippet',
  properties: {
    kind: {
      type: 'string',
      options: ['mention', 'reply', 'reaction', 'event', 'join', 'poll', 'role'],
      default: 'mention',
    },
    recipient: { type: 'string' },
    actors: { type: 'string' },
    emoji: { type: 'string' },
    text: { type: 'string', required: true },
    target: { type: 'string' },
    snippet: { type: 'string' },
    page: { type: 'string' },
    record: { type: 'string' },
    read: { type: 'boolean', default: false },
  },
});

// ------------------------------------------------------------------------------------- people

/** The person signed in to the preview is Iris: the mock's "me". */
export const ME_DID = 'did:preview:me';
export const did = (memberId: string) => (memberId === 'iris' ? ME_DID : `did:hollyhock:${memberId}`);
const at = (local: string) => `${local.length === 16 ? `${local}:00` : local}.000Z`;

const memberAgents: FixtureAgent[] = members.map((m: Member) => {
  const [firstName, ...rest] = m.name.split(' ');
  return {
    did: did(m.id),
    firstName: firstName,
    lastName: rest.join(' '),
    handle: m.handle,
    bio: m.bio,
    avatar: portrait(m.id, m.name, m.look),
  };
});

/*
  The rest of the 148: members who read more than they write. They are real people to the sample —
  a reaction counted 26 is 26 people, and a poll with 85 votes has 85 voters — so every count on
  screen is one WE worked out rather than a number somebody typed.
*/
const FIRST = [
  'Abi',
  'Arlo',
  'Bram',
  'Cass',
  'Dev',
  'Edie',
  'Fen',
  'Gita',
  'Hal',
  'Ivo',
  'Jess',
  'Kit',
  'Lou',
  'Mae',
  'Nell',
  'Oren',
  'Pip',
  'Quin',
  'Rae',
  'Sol',
  'Tam',
  'Uma',
  'Vic',
  'Wren',
  'Yas',
  'Zed',
  'Alma',
  'Bex',
];
const LAST = [
  'Ash',
  'Brook',
  'Cole',
  'Dale',
  'Ellis',
  'Ford',
  'Grey',
  'Hart',
  'Ives',
  'Lane',
  'Moss',
  'Nash',
  'Orr',
  'Penn',
  'Reed',
  'Shaw',
  'Vale',
  'Wade',
];
const neighbours: FixtureAgent[] = Array.from({ length: space.memberCount - members.length }, (_, i) => {
  const firstName = FIRST[i % FIRST.length];
  const lastName = LAST[(i * 7 + Math.floor(i / FIRST.length)) % LAST.length];
  return {
    did: `did:hollyhock:n${String(i + 1).padStart(3, '0')}`,
    firstName,
    lastName,
    handle: `${firstName}${lastName}`.toLowerCase(),
  };
});

export const agents: FixtureAgent[] = [...memberAgents, ...neighbours];

/** Who is in the garden now. Presence is live, not a record; the preview seeds it beside the sample. */
export const presence: FixturePresence[] = members
  .filter((m) => m.presence !== 'offline' && m.id !== 'iris')
  .map((m) => ({ did: did(m.id) }));

// ------------------------------------------------------------------------------------- vocabulary

const EMOJI: Record<string, [slug: string, name: string]> = {
  '🙏': ['thanks', 'Thanks'],
  '❄️': ['frost', 'Frost'],
  '🥬': ['greens', 'Greens'],
  '😍': ['love', 'Love it'],
  '🌅': ['sunset', 'Sunset'],
  '🌱': ['sprout', 'Sprout'],
  '🕯️': ['candle', 'Candle'],
  '🍲': ['soup', 'Soup'],
  '🙌': ['hooray', 'Hooray'],
  '🛠️': ['tools', 'Tools'],
  '👍': ['yes', 'Yes'],
  '👋': ['wave', 'Wave'],
  '💚': ['heart', 'Green heart'],
  '🐝': ['bee', 'Bee'],
  '🎉': ['party', 'Party'],
  '💧': ['water', 'Water'],
  '😂': ['laugh', 'Laugh'],
  '💯': ['hundred', 'Exactly'],
  '❤️': ['love-red', 'Heart'],
  '👀': ['eyes', 'Eyes'],
  '🔥': ['fire', 'Fire'],
  '🙋': ['me', 'Me please'],
  '🌶️': ['chilli', 'Chilli'],
  '🍎': ['apple', 'Apple'],
  '➕': ['plus-one', 'Plus one'],
  '🏮': ['lantern', 'Lantern'],
  '😋': ['yum', 'Yum'],
};

/** The space's reactions: each emoji the mock uses is one of this community's signal types. */
export const signalTypes: FixtureSignalType[] = Object.entries(EMOJI).map(([icon, [slug, name]]) => ({
  name,
  slug,
  icon,
  mode: 'toggle',
}));

const signalTypeId = (slug: string) => `${ID}-signal-${slug}`;

// ------------------------------------------------------------------------------------- records

const records: FixtureRecord[] = [];
const add = (record: FixtureRecord) => {
  records.push(record);
  return record.id;
};
const rid = (id: string) => `hh-${id}`;
const ROOT = rid('root');
const everyoneButMe = agents.map((a) => a.did).filter((d) => d !== ME_DID);

/** People for a count: the viewer when it is theirs, then others drawn the same way every load. */
function people(seed: string, count: number, mine = false, first: string[] = []): string[] {
  const r = rng(seed);
  const pool = [...everyoneButMe].sort(() => r() - 0.5);
  const chosen = [...(mine ? [ME_DID] : []), ...first.map(did).filter((d) => d !== ME_DID)];
  for (const d of pool) {
    if (chosen.length >= count) break;
    if (!chosen.includes(d)) chosen.push(d);
  }
  return chosen.slice(0, count);
}

/** A record's reactions as one `Signal` per person. */
function signalsFor(recordId: string, reactions: Reaction[] = []): string[] {
  return reactions.flatMap((reaction) => {
    const [slug] = EMOJI[reaction.e];
    return people(`${recordId}${slug}`, reaction.n, reaction.mine).map((author, i) =>
      add({
        entity: 'Signal',
        id: `${recordId}-${slug}-${i}`,
        fields: { signalTypeId: signalTypeId(slug), value: 1 },
        author,
      }),
    );
  });
}

// The space's vocabulary: roles, topics, the connection a post has to its topic, and RSVPs.

for (const [slug, role] of Object.entries(roles)) {
  add({ entity: 'Role', id: rid(`role-${slug}`), fields: { slug, name: role.label, description: role.blurb } });
}
for (const m of members) {
  add({
    entity: 'RoleGrant',
    id: rid(`grant-${m.id}`),
    fields: { role: m.role, agent: did(m.id) },
    author: did('rosa'),
    createdAt: at(`${m.joined}T09:00`),
  });
  add({
    entity: 'Gardener',
    id: rid(`gardener-${m.id}`),
    fields: {
      agent: did(m.id),
      plot: m.plot,
      pronouns: m.pronouns,
      ...(m.status ? { status: m.status } : {}),
      grows: m.grows.join(', '),
      joined: m.joined,
      ...m.stats,
    },
    author: did(m.id),
    createdAt: at(`${m.joined}T09:00`),
  });
}

/** A topic's colour is a palette family; the accent's is the theme's own. */
for (const [key, topic] of Object.entries(topics)) {
  add({ entity: 'Topic', id: rid(`topic-${key}`), fields: { name: topic.label, color: topic.tone } });
}
const ABOUT = add({
  entity: 'RelationshipType',
  id: rid('about'),
  fields: { name: 'About', slug: 'about', inverseName: 'Talked about in', directed: true, icon: 'tag' },
});
const about = (recordId: string, topic: string) =>
  add({
    entity: 'Relationship',
    id: `${recordId}-about`,
    fields: { relationshipTypeId: ABOUT, label: 'About', sourceType: 'CollectionBlock', targetType: 'Topic' },
    relations: { source: recordId, target: rid(`topic-${topic}`) },
  });

const INVOLVEMENT_KINDS = [
  { slug: 'host', name: 'Host', semantic: 'responsible', reflexive: false, icon: 'star' },
  { slug: 'going', name: 'Going', semantic: 'committed', reflexive: true, icon: 'check' },
  { slug: 'maybe', name: 'Maybe', semantic: 'interested', reflexive: true, icon: 'question' },
  { slug: 'not-going', name: 'Can’t go', semantic: 'declined', reflexive: true, icon: 'x' },
];
for (const kind of INVOLVEMENT_KINDS) {
  add({ entity: 'InvolvementType', id: rid(`kind-${kind.slug}`), fields: { ...kind, appliesTo: ['CollectionBlock'] } });
}
const involve = (node: string, agent: string, kind: string, author = agent) =>
  add({
    entity: 'Involvement',
    id: `${node}-${kind}-${agent.split(':').pop()}`,
    fields: { agent, kind },
    author,
    relations: { node },
  });

// The space's week.
add({
  entity: 'Almanac',
  id: rid('almanac'),
  fields: {
    week: space.season.week,
    season: space.season.label,
    sunrise: space.season.sunrise,
    sunset: space.season.sunset,
    frost: space.season.frost,
    sow: space.season.sow.join('\n'),
  },
  author: did('rosa'),
  createdAt: at('2026-12-07T07:00'),
});

// ---- events (before posts: a post can embed one)

const places = new Map<string, string>();
const place = (name: string) => {
  if (!places.has(name)) {
    places.set(name, add({ entity: 'LocationBlock', id: rid(`place-${places.size + 1}`), fields: { name } }));
  }
  return places.get(name)!;
};

const eventIds: string[] = [];
for (const e of events) {
  const id = rid(e.id);
  const host = did(e.hostIds[0]);
  const createdAt = at('2026-11-20T10:00');
  const when = add({
    entity: 'EventBlock',
    id: `${id}-when`,
    fields: {
      title: e.title,
      startDate: at(e.start),
      endDate: at(e.end),
      ...(e.summary ? { description: e.summary } : {}),
    },
    author: host,
    createdAt,
    relations: { location: place(e.place) },
  });
  const cover = add({
    entity: 'ImageBlock',
    id: `${id}-cover`,
    fields: { src: photo(e.art, e.seed, 720, 360), altText: e.title, width: 720, height: 360 },
    author: host,
    createdAt,
  });
  const bring = (e.bring ?? []).map((item, i) =>
    add({
      entity: 'TaskBlock',
      id: `${id}-bring-${i + 1}`,
      fields: { title: item, status: 'todo', priority: 'low' },
      author: host,
      createdAt,
    }),
  );
  const comments = eventComments
    .filter((c) => c.eventId === e.id)
    .map((c) =>
      add({
        entity: 'CollectionBlock',
        id: rid(c.id),
        fields: { kind: 'reply', mode: 'document', textContent: c.body },
        author: did(c.authorId),
        createdAt: at(c.at),
        relations: { signals: signalsFor(rid(c.id), c.reactions) },
      }),
    );
  add({
    entity: 'CollectionBlock',
    id,
    fields: { kind: 'event', mode: 'document', title: e.title, textContent: e.description ?? e.summary ?? '' },
    author: host,
    createdAt,
    relations: { children: [when, cover, ...bring], responses: comments, thread: comments },
  });
  about(id, e.topic);
  for (const h of e.hostIds) involve(id, did(h), 'host', host);
  for (const m of e.going) involve(id, did(m), 'going');
  for (const m of e.maybe) involve(id, did(m), 'maybe');
  eventIds.push(id);
}

// ---- posts and their replies

/** Short answers, so every post that says people replied has somebody there. */
const MORE_REPLIES: Record<string, string[]> = {
  p2: [
    'Four minutes of gold and forty years of leeks.',
    'Can I paint this one? The light on the straw is exactly right.',
    'Framing this for the shed wall.',
  ],
  p3: [
    'Budget covers all three if we skip the fancy envelopes.',
    'Shishito, for the pepper people!',
    'Crown Prince stores all winter. Practical vote.',
    'Cherokee Purple or bust.',
  ],
  p4: ['Little Sprouts are making lanterns for the path!', 'Counting the days.', 'I’ll bring the fire bowl.'],
  p5: ['Linseed on the handles too — they last decades.', 'My spade is older than this website.'],
  p6: [
    'Mulch everything, and don’t fight the bramble until spring.',
    'The first winter you mostly learn where the wind goes.',
    'Mint goes in pots. Trust me.',
    'Welcome! Come for tea at the urn on Saturday.',
  ],
  p7: ['The kids want to visit the bees in March!', 'Bee party in spring?'],
  p8: ['Thank you, Priya — and everyone who baked.', 'Water butts go in this weekend.'],
};

const postIds: string[] = [];
for (const p of posts) {
  const id = rid(p.id);
  const author = did(p.authorId);
  const createdAt = at(p.at);
  const children: string[] = [];
  (p.images ?? []).forEach((image, i) =>
    children.push(
      add({
        entity: 'ImageBlock',
        id: `${id}-image-${i + 1}`,
        fields: { src: photo(image.scene, image.seed), altText: image.alt, width: 800, height: 520 },
        author,
        createdAt,
      }),
    ),
  );
  if (p.link) {
    children.push(
      add({
        entity: 'LinkBlock',
        id: `${id}-link`,
        fields: {
          url: `https://${p.link.url}`,
          title: p.link.title,
          description: p.link.description,
          thumbnail: photo(p.link.scene, p.link.seed, 264, 264),
        },
        author,
        createdAt,
      }),
    );
  }
  if (p.poll) {
    const poll = add({
      entity: 'Poll',
      id: `${id}-poll`,
      fields: { question: p.body, options: p.poll.options.map((o) => o.label).join(','), closed: false },
      author,
      createdAt,
    });
    children.push(poll);
    let voters = people(
      `${id}-votes`,
      p.poll.options.reduce((sum, o) => sum + o.votes, 0),
      false,
    ).filter((d) => d !== ME_DID);
    for (const option of p.poll.options) {
      const mine = option.id === p.poll.myVote;
      const these = [...(mine ? [ME_DID] : []), ...voters.slice(0, option.votes - (mine ? 1 : 0))];
      voters = voters.slice(option.votes - (mine ? 1 : 0));
      these.forEach((voter, i) =>
        add({
          entity: 'Vote',
          id: `${poll}-${option.id}-${i}`,
          fields: { pollId: poll, option: option.label },
          author: voter,
          createdAt: at(p.at),
        }),
      );
    }
  }
  if (p.eventId) {
    const event = events.find((e) => e.id === p.eventId)!;
    children.push(
      add({
        entity: 'EmbedBlock',
        id: `${id}-event`,
        fields: { target: rid(event.id), targetType: 'CollectionBlock', label: event.title, displayMode: 'card' },
        author,
        createdAt,
      }),
    );
  }

  // Replies: the mock's tree for the pinned post, a few short ones elsewhere.
  const tree = replies.filter((r) => r.postId === p.id);
  const extra = (MORE_REPLIES[p.id] ?? []).map((body, i) => ({
    id: `${p.id}-r${i + 1}`,
    parentId: null,
    authorId: p.repliers[i % p.repliers.length],
    at: new Date(new Date(createdAt).getTime() + (i + 1) * 47 * 60000).toISOString().slice(0, 16),
    body,
    reactions: [] as Reaction[],
  }));
  const all = [...tree, ...extra];
  for (const r of all) {
    add({
      entity: 'CollectionBlock',
      id: rid(r.id),
      fields: { kind: 'reply', mode: 'document', textContent: r.body },
      author: did(r.authorId),
      createdAt: at(r.at),
      relations: {
        signals: signalsFor(rid(r.id), r.reactions),
        responses: all.filter((c) => c.parentId === r.id).map((c) => rid(c.id)),
      },
    });
  }

  add({
    entity: 'CollectionBlock',
    id,
    fields: { kind: 'post', mode: 'document', ...(p.title ? { title: p.title } : {}), textContent: p.body },
    author,
    createdAt,
    relations: {
      children,
      signals: signalsFor(id, p.reactions),
      responses: all.filter((r) => !r.parentId).map((r) => rid(r.id)),
      thread: all.map((r) => rid(r.id)),
    },
  });
  about(id, p.topic);
  if (p.pinned) {
    add({ entity: 'SpaceLandmark', id: `${id}-pinned`, fields: { name: 'pinned' }, relations: { node: id } });
  }
  postIds.push(id);
}

// ---- conversations

const conversationIds: string[] = [];
const messageRecord = (m: (typeof messages)[number], kind: 'message' | 'reply') => {
  const id = rid(m.id);
  const author = did(m.authorId);
  const createdAt = at(m.at);
  const children = (m.attachments ?? []).map((a, i) =>
    a.kind === 'image'
      ? add({
          entity: 'ImageBlock',
          id: `${id}-image-${i + 1}`,
          fields: { src: photo(a.scene, a.seed, 760, 506), altText: a.alt, width: 760, height: 506 },
          author,
          createdAt,
        })
      : add({
          entity: 'FileBlock',
          id: `${id}-file-${i + 1}`,
          fields: {
            name: a.name,
            title: a.name,
            url: `#${a.name}`,
            mimeType: 'application/pdf',
            size: Math.round(parseFloat(a.size) * 1024),
          },
          author,
          createdAt,
        }),
  );
  const answers = messages.filter((t) => t.threadOf === m.id || t.replyTo === m.id).map((t) => rid(t.id));
  const inThread = messages.filter((t) => t.threadOf === m.id).map((t) => rid(t.id));
  return add({
    entity: 'CollectionBlock',
    id,
    fields: { kind, mode: 'document', textContent: m.body },
    author,
    createdAt,
    relations: {
      children,
      signals: signalsFor(id, m.reactions),
      responses: answers,
      thread: inThread,
      ...(m.mention ? { mentions: [did(m.mention)] } : {}),
    },
  });
};

// Answers first: a quoted reply and a thread reply both have to exist before what they answer links them.
for (const m of messages.filter((m) => m.threadOf)) messageRecord(m, 'reply');
const quoted = new Map(messages.filter((m) => m.replyTo).map((m) => [m.id, messageRecord(m, 'message')]));
const said = (conversation: string) =>
  messages.filter((m) => m.conversationId === conversation).map((m) => quoted.get(m.id) ?? messageRecord(m, 'message'));

for (const c of channels) {
  conversationIds.push(
    add({
      entity: 'CollectionBlock',
      id: rid(`channel-${c.id}`),
      fields: { kind: 'channel', mode: 'feed', title: c.name, description: c.topic },
      author: did('rosa'),
      createdAt: at('2019-03-14T09:00'),
      relations: { children: said(c.id) },
    }),
  );
}
for (const d of dms) {
  conversationIds.push(
    add({
      entity: 'CollectionBlock',
      id: rid(d.id),
      fields: { kind: 'dm', mode: 'feed' },
      author: ME_DID,
      createdAt: at('2025-05-01T09:00'),
      relations: { children: said(d.id), participants: [ME_DID, ...d.memberIds.map(did)] },
    }),
  );
}

// ---- notices

const NOTICE_PAGE: Record<string, [page: string, record?: (rest: string) => string]> = {
  chat: ['chat', (rest) => rid(`channel-${rest}`)],
  post: ['home', (rest) => rid(rest)],
  event: ['events', (rest) => rid(rest)],
  members: ['members'],
  profile: ['profile', (rest) => rid(`gardener-${rest}`)],
};
for (const notice of notifications) {
  const [route, rest = ''] = notice.href.slice(2).split('/');
  const [page, record] = NOTICE_PAGE[route];
  add({
    entity: 'Notice',
    id: rid(notice.id),
    fields: {
      kind: notice.kind,
      recipient: ME_DID,
      actors: notice.actorIds.map(did).join(','),
      ...(notice.emoji ? { emoji: notice.emoji } : {}),
      text: notice.text,
      ...(notice.target ? { target: notice.target } : {}),
      ...(notice.snippet ? { snippet: notice.snippet } : {}),
      page,
      ...(record && rest ? { record: record(rest) } : {}),
      read: notice.read,
    },
    author: did(notice.actorIds[0]),
    createdAt: at(notice.at),
  });
}

// ---- the space's own collection, which everything top-level hangs off

add({
  entity: 'CollectionBlock',
  id: ROOT,
  fields: { kind: 'space', mode: 'feed', title: space.name },
  author: did('rosa'),
  createdAt: at('2019-03-14T09:00'),
  relations: { children: [...postIds, ...eventIds, ...conversationIds] },
});

export { records, ROOT };
