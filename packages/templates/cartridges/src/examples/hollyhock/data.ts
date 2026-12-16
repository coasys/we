/**
 * The mock's records, as it wrote them (design-targets/social/mock/js/data.js): the content the
 * sample is built from. `model.ts` turns them into WE records; nothing here is a WE shape.
 *
 * "Now" in the mock is 2026-12-11T10:24.
 */
export interface Reaction {
  e: string;
  n: number;
  mine?: boolean;
}
export interface Member {
  id: string;
  name: string;
  handle: string;
  pronouns: string;
  role: string;
  plot: number;
  joined: string;
  presence: 'online' | 'away' | 'offline';
  status?: string;
  bio: string;
  grows: string[];
  stats: { posts: number; replies: number; events: number; swaps: number };
  look: { style?: number; skin?: string; hair?: string };
}
export interface Post {
  id: string;
  kind: 'text' | 'gallery' | 'link' | 'poll' | 'event';
  authorId: string;
  at: string;
  topic: string;
  pinned?: boolean;
  title?: string;
  body: string;
  images?: { scene: string; seed: number; alt: string }[];
  link?: { url: string; site: string; title: string; description: string; scene: string; seed: number };
  poll?: { options: { id: string; label: string; votes: number }[]; myVote: string; closes: string; multi: boolean };
  eventId?: string;
  reactions: Reaction[];
  replyCount: number;
  repliers: string[];
}
export interface Reply {
  id: string;
  postId?: string;
  eventId?: string;
  parentId?: string | null;
  authorId: string;
  at: string;
  body: string;
  reactions?: Reaction[];
}
export interface Channel {
  id: string;
  name: string;
  topic: string;
  unread: number;
  mentions: number;
  members: number;
  muted?: boolean;
  empty?: boolean;
}
export interface Message {
  id: string;
  conversationId?: string;
  threadOf?: string;
  authorId: string;
  at: string;
  body: string;
  reactions?: Reaction[];
  replyTo?: string;
  attachments?: (
    { kind: 'image'; scene: string; seed: number; alt: string } | { kind: 'file'; name: string; size: string }
  )[];
  thread?: { count: number; last: string; people: string[] };
  mention?: string;
  unreadFrom?: boolean;
}
export interface Notification {
  id: string;
  kind: string;
  actorIds: string[];
  emoji?: string;
  at: string;
  read: boolean;
  text: string;
  target: string;
  snippet?: string;
  href: string;
}
export interface GardenEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  place: string;
  topic: string;
  hostIds: string[];
  art: string;
  seed: number;
  rsvp: 'going' | 'maybe' | 'no' | null;
  going: string[];
  maybe: string[];
  capacity: number | null;
  past?: boolean;
  summary?: string;
  description?: string;
  bring?: string[];
}

export const space = {
  id: 'hollyhock',
  name: 'Hollyhock Commons',
  tagline: 'A community garden collective on Alder Street',
  founded: '2019',
  memberCount: 148,
  onlineCount: 12,
  season: {
    week: 50,
    label: 'Early winter',
    sunrise: '07:58',
    sunset: '15:53',
    frost: 'Hard frost likely tonight, −4°',
    sow: ['Garlic (last call)', 'Broad beans under cloth', 'Microgreens indoors'],
  },
};

// role: steward | organiser | member | new
export const members: Member[] = [
  {
    id: 'iris',
    name: 'Iris Navarro',
    handle: 'iris',
    pronouns: 'she/her',
    role: 'member',
    plot: 7,
    joined: '2022-04-02',
    presence: 'online',
    status: 'In the polytunnel',
    bio: 'Sweet peas, stubborn tomatoes and a compost heap with opinions. I run the Saturday tea urn.',
    grows: ['Sweet peas', 'Tomatoes', 'Herbs'],
    stats: { posts: 64, replies: 311, events: 4, swaps: 18 },
    look: { style: 1 },
  },
  {
    id: 'rosa',
    name: 'Rosa Delgado',
    handle: 'rosa',
    pronouns: 'she/her',
    role: 'steward',
    plot: 1,
    joined: '2019-03-14',
    presence: 'online',
    status: 'Checking the frost cloth',
    bio: 'Co-founder. Ex-school-cook, current soil nerd. Ask me about no-dig beds or the time the council tried to pave us over.',
    grows: ['No-dig beds', 'Squash', 'Chillies'],
    stats: { posts: 212, replies: 1408, events: 31, swaps: 47 },
    look: { style: 2, skin: '#b07850', hair: '#2b211c' },
  },
  {
    id: 'kofi',
    name: 'Kofi Mensah',
    handle: 'kofi',
    pronouns: 'he/him',
    role: 'organiser',
    plot: 3,
    joined: '2019-06-01',
    presence: 'online',
    status: 'Shed duty',
    bio: 'Keeps the tool shed honest. Sharpening, oiling, and gently reminding people to return the loppers.',
    grows: ['Tools', 'Callaloo', 'Okra'],
    stats: { posts: 98, replies: 520, events: 12, swaps: 9 },
    look: { style: 4, skin: '#5e3c28' },
  },
  {
    id: 'hana',
    name: 'Hana Sato',
    handle: 'hana',
    pronouns: 'she/her',
    role: 'organiser',
    plot: 11,
    joined: '2020-02-20',
    presence: 'away',
    status: 'Sorting seeds',
    bio: 'Seed librarian. Saving open-pollinated varieties one paper envelope at a time.',
    grows: ['Seed saving', 'Shiso', 'Beans'],
    stats: { posts: 77, replies: 402, events: 9, swaps: 112 },
    look: { style: 5, skin: '#f3d2b8', hair: '#1d1d24' },
  },
  {
    id: 'theo',
    name: 'Theo Brennan',
    handle: 'theo',
    pronouns: 'he/him',
    role: 'member',
    plot: 15,
    joined: '2021-05-09',
    presence: 'offline',
    bio: 'Beekeeper. Two hives, eighty thousand housemates.',
    grows: ['Bees', 'Phacelia', 'Lavender'],
    stats: { posts: 41, replies: 133, events: 3, swaps: 6 },
    look: { style: 0, skin: '#e8b994', hair: '#b67a3d' },
  },
  {
    id: 'priya',
    name: 'Priya Raman',
    handle: 'priya',
    pronouns: 'she/her',
    role: 'steward',
    plot: 4,
    joined: '2019-09-30',
    presence: 'online',
    status: 'Budget spreadsheet',
    bio: 'Treasurer, grant writer, grower of improbable amounts of coriander.',
    grows: ['Coriander', 'Brassicas', 'Grants'],
    stats: { posts: 58, replies: 289, events: 7, swaps: 14 },
    look: { style: 1, skin: '#d29b72', hair: '#2b211c' },
  },
  {
    id: 'ines',
    name: 'Inès Moreau',
    handle: 'ines',
    pronouns: 'she/her',
    role: 'member',
    plot: 9,
    joined: '2023-03-11',
    presence: 'offline',
    bio: 'Illustrator. Draws the garden when she should be weeding it.',
    grows: ['Dahlias', 'Cut flowers'],
    stats: { posts: 29, replies: 88, events: 1, swaps: 11 },
    look: { style: 3, skin: '#f3d2b8', hair: '#6b2f2a' },
  },
  {
    id: 'sam',
    name: 'Sam Whitfield',
    handle: 'sam',
    pronouns: 'they/them',
    role: 'new',
    plot: 22,
    joined: '2026-12-02',
    presence: 'online',
    status: 'Learning everything',
    bio: 'Just got plot 22! Total beginner, very enthusiastic, will water anything.',
    grows: ['Beginner'],
    stats: { posts: 2, replies: 9, events: 0, swaps: 0 },
    look: { style: 0, skin: '#e8b994', hair: '#d9b37a' },
  },
  {
    id: 'lena',
    name: 'Lena Vogel',
    handle: 'lena',
    pronouns: 'she/her',
    role: 'organiser',
    plot: 6,
    joined: '2020-07-18',
    presence: 'online',
    status: 'Potluck planning',
    bio: 'Events and gatherings. If there is a long table and soup, I probably organised it.',
    grows: ['Potatoes', 'Events', 'Soup'],
    stats: { posts: 86, replies: 374, events: 26, swaps: 5 },
    look: { style: 2, skin: '#f3d2b8', hair: '#b67a3d' },
  },
  {
    id: 'marcus',
    name: 'Marcus Bell',
    handle: 'marcus',
    pronouns: 'he/him',
    role: 'member',
    plot: 18,
    joined: '2021-01-23',
    presence: 'away',
    bio: 'Compost crew lead. Hot composting at 65°C or bust.',
    grows: ['Compost', 'Leeks'],
    stats: { posts: 37, replies: 160, events: 5, swaps: 3 },
    look: { style: 5, skin: '#8a5a3a', hair: '#1d1d24' },
  },
  {
    id: 'ada',
    name: 'Ada Kowalski',
    handle: 'ada',
    pronouns: 'she/her',
    role: 'member',
    plot: 12,
    joined: '2022-08-05',
    presence: 'offline',
    bio: 'Runs Little Sprouts, the Saturday kids club. Professional worm-finder.',
    grows: ['Kids club', 'Strawberries'],
    stats: { posts: 33, replies: 97, events: 14, swaps: 2 },
    look: { style: 1, skin: '#f3d2b8', hair: '#d9b37a' },
  },
  {
    id: 'jun',
    name: 'Jun Park',
    handle: 'jun',
    pronouns: 'he/him',
    role: 'member',
    plot: 20,
    joined: '2023-06-12',
    presence: 'online',
    status: 'Out with the camera',
    bio: 'Photographs the garden through the year. Grows chillies too hot for anyone.',
    grows: ['Photography', 'Chillies'],
    stats: { posts: 51, replies: 120, events: 2, swaps: 4 },
    look: { style: 0, skin: '#e8b994', hair: '#1d1d24' },
  },
  {
    id: 'olu',
    name: 'Olu Adeyemi',
    handle: 'olu',
    pronouns: 'he/him',
    role: 'member',
    plot: 16,
    joined: '2022-11-01',
    presence: 'offline',
    bio: 'Builds raised beds out of anything. Currently: old scaffold boards.',
    grows: ['Building', 'Peppers'],
    stats: { posts: 19, replies: 64, events: 2, swaps: 7 },
    look: { style: 4, skin: '#5e3c28' },
  },
  {
    id: 'bea',
    name: 'Bea Lindqvist',
    handle: 'bea',
    pronouns: 'she/her',
    role: 'new',
    plot: 23,
    joined: '2026-11-26',
    presence: 'offline',
    bio: 'Moved from Malmö in the autumn. Missing my allotment, glad to find this one.',
    grows: ['Rhubarb', 'Berries'],
    stats: { posts: 1, replies: 4, events: 1, swaps: 0 },
    look: { style: 1, skin: '#f3d2b8', hair: '#d9b37a' },
  },
  {
    id: 'tomas',
    name: 'Tomás Ruiz',
    handle: 'tomas',
    pronouns: 'he/him',
    role: 'member',
    plot: 10,
    joined: '2021-04-17',
    presence: 'offline',
    bio: 'Fruit trees and grafting. Patient by necessity.',
    grows: ['Fruit trees', 'Grafting'],
    stats: { posts: 22, replies: 71, events: 4, swaps: 9 },
    look: { style: 5, skin: '#d29b72', hair: '#4a3122' },
  },
  {
    id: 'noor',
    name: 'Noor Haddad',
    handle: 'noor',
    pronouns: 'she/her',
    role: 'member',
    plot: 14,
    joined: '2024-02-08',
    presence: 'away',
    bio: 'Herbalist in training. Za’atar, sumac and a lot of mint in pots.',
    grows: ['Herbs', 'Mint'],
    stats: { posts: 17, replies: 59, events: 2, swaps: 13 },
    look: { style: 3, skin: '#d29b72', hair: '#2b211c' },
  },
  {
    id: 'gus',
    name: 'Gus Hale',
    handle: 'gus',
    pronouns: 'he/him',
    role: 'member',
    plot: 2,
    joined: '2019-03-14',
    presence: 'offline',
    bio: 'Been growing leeks on this land since before it was a garden. Eighty-one and still the first one in.',
    grows: ['Leeks', 'Onions', 'Stories'],
    stats: { posts: 12, replies: 230, events: 0, swaps: 21 },
    look: { style: 5, skin: '#f3d2b8', hair: '#9a9a9a' },
  },
];
export const me = 'iris';

export const roles: Record<string, { label: string; tone: string; blurb: string }> = {
  steward: { label: 'Steward', tone: 'accent', blurb: 'Holds the keys and the bank account' },
  organiser: { label: 'Organiser', tone: 'orange', blurb: 'Runs a crew or a regular event' },
  member: { label: 'Member', tone: 'neutral', blurb: 'Has a plot or a share' },
  new: { label: 'New', tone: 'purple', blurb: 'Joined in the last month' },
};

// other spaces people belong to (for "mutual spaces")
export const otherSpaces = [
  { id: 'alder', name: 'Alder St Neighbours', glyph: 'A', tone: 'blue', members: 412 },
  { id: 'seedsavers', name: 'Riverside Seed Savers', glyph: 'R', tone: 'orange', members: 86 },
  { id: 'coop', name: 'Eastside Food Co-op', glyph: 'E', tone: 'pink', members: 230 },
  { id: 'bikes', name: 'Bike Kitchen', glyph: 'B', tone: 'teal', members: 64 },
];
export const memberSpaces: Record<string, string[]> = {
  iris: ['alder', 'seedsavers', 'coop', 'bikes'],
  rosa: ['alder', 'seedsavers', 'coop'],
  kofi: ['alder', 'bikes'],
  hana: ['seedsavers'],
  lena: ['alder', 'coop'],
};

// topic: a light tag shared by posts and events
export const topics: Record<string, { label: string; tone: string }> = {
  frost: { label: 'Frost watch', tone: 'blue' },
  swap: { label: 'Seed swap', tone: 'orange' },
  gathering: { label: 'Gathering', tone: 'pink' },
  tools: { label: 'Tools', tone: 'teal' },
  welcome: { label: 'Welcome', tone: 'purple' },
  bees: { label: 'Bees', tone: 'yellow' },
  photos: { label: 'Photos', tone: 'accent' },
  money: { label: 'Commons fund', tone: 'teal' },
};

// kind: text | gallery | link | poll | event
export const posts: Post[] = [
  {
    id: 'p1',
    kind: 'text',
    authorId: 'rosa',
    at: '2026-12-11T08:12',
    topic: 'frost',
    pinned: true,
    title: 'Hard frost tonight — cover your brassicas',
    body: 'Forecast says −4° by 2am. The frost cloth is in the long box by the shed, take what you need and leave a note on the clipboard.\n\nIf you can’t get down today, reply here with your plot number and one of us will tuck it in for you.',
    reactions: [
      { e: '🙏', n: 18, mine: true },
      { e: '❄️', n: 7 },
      { e: '🥬', n: 4 },
    ],
    replyCount: 14,
    repliers: ['kofi', 'gus', 'sam', 'marcus'],
  },
  {
    id: 'p2',
    kind: 'gallery',
    authorId: 'jun',
    at: '2026-12-10T16:40',
    topic: 'photos',
    body: 'Last light on the winter beds yesterday. The straw mulch on Gus’s leeks looked like gold for about four minutes.',
    images: [
      { scene: 'beds', seed: 2, alt: 'Raised beds mulched with straw at sunset' },
      { scene: 'frost', seed: 5, alt: 'Frosted kale leaves' },
      { scene: 'hive', seed: 3, alt: 'Two hives wrapped for winter' },
      { scene: 'bloom', seed: 9, alt: 'Hollyhocks in summer' },
    ],
    reactions: [
      { e: '😍', n: 23 },
      { e: '🌅', n: 9, mine: true },
    ],
    replyCount: 6,
    repliers: ['gus', 'ines', 'rosa'],
  },
  {
    id: 'p3',
    kind: 'poll',
    authorId: 'hana',
    at: '2026-12-10T11:05',
    topic: 'swap',
    body: 'Seed library order for spring. We have budget for three new open-pollinated varieties — which should we stock?',
    poll: {
      options: [
        { id: 'a', label: 'Cherokee Purple tomato', votes: 31 },
        { id: 'b', label: 'Painted Lady runner bean', votes: 24 },
        { id: 'c', label: 'Crown Prince squash', votes: 19 },
        { id: 'd', label: 'Shishito pepper', votes: 11 },
      ],
      myVote: 'a',
      closes: '2026-12-14T20:00',
      multi: false,
    },
    reactions: [{ e: '🌱', n: 12 }],
    replyCount: 21,
    repliers: ['priya', 'noor', 'tomas', 'olu'],
  },
  {
    id: 'p4',
    kind: 'event',
    authorId: 'lena',
    at: '2026-12-09T19:30',
    topic: 'gathering',
    body: 'Solstice potluck is on! Bring a dish, a lantern if you have one, and someone who has never been to the garden.',
    eventId: 'e4',
    reactions: [
      { e: '🕯️', n: 15 },
      { e: '🍲', n: 11, mine: true },
      { e: '🙌', n: 6 },
    ],
    replyCount: 9,
    repliers: ['ada', 'bea', 'kofi'],
  },
  {
    id: 'p5',
    kind: 'link',
    authorId: 'kofi',
    at: '2026-12-09T09:14',
    topic: 'tools',
    body: 'Before the tool amnesty on the 28th: this is the clearest guide to sharpening and oiling I’ve found. The bit on linseed oil is worth reading twice.',
    link: {
      url: 'fieldnotes.garden/care/winter-tool-care',
      site: 'Field Notes',
      title: 'Winter tool care: sharpen, clean, oil, rest',
      description:
        'A step-by-step guide to bringing spades, hoes and secateurs through the cold months, with a note on which oils actually help.',
      scene: 'tools',
      seed: 4,
    },
    reactions: [
      { e: '🛠️', n: 8 },
      { e: '👍', n: 5 },
    ],
    replyCount: 3,
    repliers: ['olu', 'gus'],
  },
  {
    id: 'p6',
    kind: 'text',
    authorId: 'sam',
    at: '2026-12-08T14:02',
    topic: 'welcome',
    body: 'Hi everyone 👋 I’ve just taken on plot 22 (the one with the very confident bramble). Complete beginner. What’s the one thing you wish you’d known in your first winter?',
    reactions: [
      { e: '👋', n: 26 },
      { e: '💚', n: 14, mine: true },
    ],
    replyCount: 18,
    repliers: ['rosa', 'gus', 'noor', 'iris'],
  },
  {
    id: 'p7',
    kind: 'gallery',
    authorId: 'theo',
    at: '2026-12-07T12:20',
    topic: 'bees',
    body: 'Hives are wrapped and the mouse guards are on. Both colonies were humming when I checked. See you in March, girls.',
    images: [{ scene: 'hive', seed: 7, alt: 'Beehives with snow on the roofs' }],
    reactions: [{ e: '🐝', n: 19 }],
    replyCount: 4,
    repliers: ['ada', 'lena'],
  },
  {
    id: 'p8',
    kind: 'text',
    authorId: 'priya',
    at: '2026-12-06T10:00',
    topic: 'money',
    body: 'Commons fund update: we raised £1,240 at the harvest fair. That covers the new water butts and the polytunnel cover, with £310 left for the seed library. Full breakdown is pinned in #general.',
    reactions: [
      { e: '🎉', n: 22 },
      { e: '💧', n: 6 },
    ],
    replyCount: 5,
    repliers: ['rosa', 'kofi'],
  },
];

// replies form a tree through parentId (null = top level)
export const replies: Reply[] = [
  {
    id: 'r1',
    postId: 'p1',
    parentId: null,
    authorId: 'gus',
    at: '2026-12-11T08:31',
    body: 'Leeks will be fine, they’ve seen worse. Fleece the chard though, it sulks.',
    reactions: [
      { e: '😂', n: 9 },
      { e: '💯', n: 3 },
    ],
  },
  {
    id: 'r2',
    postId: 'p1',
    parentId: 'r1',
    authorId: 'sam',
    at: '2026-12-11T08:44',
    body: '“It sulks” is extremely helpful, thank you. Does chard come back if it does get frosted?',
    reactions: [{ e: '❤️', n: 2 }],
  },
  {
    id: 'r3',
    postId: 'p1',
    parentId: 'r2',
    authorId: 'rosa',
    at: '2026-12-11T08:52',
    body: 'Usually yes — the outer leaves go limp, the crown regrows. Cut back the mushy ones once it thaws.',
    reactions: [{ e: '🙏', n: 4, mine: true }],
  },
  {
    id: 'r4',
    postId: 'p1',
    parentId: 'r2',
    authorId: 'noor',
    at: '2026-12-11T09:03',
    body: 'Mine came back stronger last year. Cold sweetens it too.',
    reactions: [],
  },
  {
    id: 'r5',
    postId: 'p1',
    parentId: null,
    authorId: 'marcus',
    at: '2026-12-11T09:10',
    body: 'Plot 18 please if anyone’s passing — I’m stuck at work till 6. Cloth is already folded on the bench.',
    reactions: [{ e: '👍', n: 2 }],
  },
  {
    id: 'r6',
    postId: 'p1',
    parentId: 'r5',
    authorId: 'kofi',
    at: '2026-12-11T09:16',
    body: 'Got you. I’m at the shed till 4 anyway.',
    reactions: [{ e: '🙌', n: 5 }],
  },
  {
    id: 'r7',
    postId: 'p1',
    parentId: null,
    authorId: 'priya',
    at: '2026-12-11T09:40',
    body: 'Reminder that the stand-pipe is off from today until March, so fill cans from the butts.',
    reactions: [{ e: '💧', n: 3 }],
  },
];

export const channels: Channel[] = [
  {
    id: 'general',
    name: 'general',
    topic: 'Garden-wide news and anything that doesn’t fit elsewhere',
    unread: 0,
    mentions: 0,
    members: 148,
  },
  {
    id: 'plot-swaps',
    name: 'plot-swaps',
    topic: 'Swap seedlings, cuttings, gluts and favours',
    unread: 6,
    mentions: 1,
    members: 92,
  },
  {
    id: 'harvest-share',
    name: 'harvest-share',
    topic: 'Too many courgettes? Post them here.',
    unread: 2,
    mentions: 0,
    members: 104,
  },
  {
    id: 'tools-and-shed',
    name: 'tools-and-shed',
    topic: 'Bookings, repairs and the eternal loppers question',
    unread: 0,
    mentions: 0,
    members: 61,
  },
  {
    id: 'seed-library',
    name: 'seed-library',
    topic: 'Borrow, return and save seed',
    unread: 0,
    mentions: 0,
    members: 77,
  },
  {
    id: 'compost-crew',
    name: 'compost-crew',
    topic: 'Turning rota and temperature logs',
    unread: 0,
    mentions: 0,
    members: 14,
    empty: true,
  },
  {
    id: 'little-sprouts',
    name: 'little-sprouts',
    topic: 'Saturday kids club',
    unread: 0,
    mentions: 0,
    members: 23,
    muted: true,
  },
];

export const dms = [
  { id: 'dm-rosa', memberIds: ['rosa'], unread: 2 },
  { id: 'dm-kofi', memberIds: ['kofi'], unread: 0 },
  { id: 'dm-hana-lena', memberIds: ['hana', 'lena'], unread: 0 },
  { id: 'dm-sam', memberIds: ['sam'], unread: 0 },
];

// messages: conversationId = channel id or dm id; replyTo quotes another message
export const messages: Message[] = [
  {
    id: 'm1',
    conversationId: 'plot-swaps',
    authorId: 'noor',
    at: '2026-12-10T17:02',
    body: 'Anyone want mint? I divided the big pot and now have… eleven pots of mint.',
    reactions: [{ e: '😂', n: 6 }],
  },
  {
    id: 'm2',
    conversationId: 'plot-swaps',
    authorId: 'noor',
    at: '2026-12-10T17:03',
    body: 'Spearmint, apple mint and one I think is chocolate mint. Free to a good home (in a container, please, for everyone’s sake).',
  },
  {
    id: 'm3',
    conversationId: 'plot-swaps',
    authorId: 'tomas',
    at: '2026-12-10T17:20',
    body: 'I’ll take two. Can swap for some rooted fig cuttings if anyone wants those?',
    reactions: [{ e: '👀', n: 3 }],
  },
  {
    id: 'm4',
    conversationId: 'plot-swaps',
    authorId: 'iris',
    at: '2026-12-10T18:05',
    body: 'Fig cuttings yes please! I have a spare cold frame lid if that’s useful to anyone.',
  },
  {
    id: 'm5',
    conversationId: 'plot-swaps',
    authorId: 'hana',
    at: '2026-12-11T08:40',
    body: 'Morning! Updated swap list for the seed library is up — anything with a star is surplus, take freely.',
    attachments: [{ kind: 'file', name: 'Seed swap list — winter 2026.pdf', size: '184 KB' }],
    thread: { count: 4, last: '2026-12-11T09:55', people: ['rosa', 'olu', 'bea'] },
  },
  {
    id: 'm6',
    conversationId: 'plot-swaps',
    authorId: 'olu',
    at: '2026-12-11T09:12',
    body: 'Built a cold frame out of the old shed windows. Free to whoever needs one more than me, I somehow have three.',
    attachments: [{ kind: 'image', scene: 'coldframe', seed: 4, alt: 'Cold frame made of old windows' }],
    reactions: [
      { e: '🔥', n: 7 },
      { e: '🙋', n: 2, mine: true },
    ],
    unreadFrom: true,
  },
  {
    id: 'm7',
    conversationId: 'plot-swaps',
    authorId: 'olu',
    at: '2026-12-11T09:13',
    body: 'It’s heavy, bring a friend.',
  },
  {
    id: 'm8',
    conversationId: 'plot-swaps',
    authorId: 'bea',
    at: '2026-12-11T09:31',
    replyTo: 'm3',
    body: 'Tomás, would you have a fig cutting spare for a newcomer? I can trade rhubarb crowns in spring.',
    reactions: [{ e: '💚', n: 4 }],
  },
  {
    id: 'm9',
    conversationId: 'plot-swaps',
    authorId: 'tomas',
    at: '2026-12-11T09:48',
    body: 'Absolutely. I’ll leave one labelled on the swap shelf tomorrow.',
  },
  {
    id: 'm10',
    conversationId: 'plot-swaps',
    authorId: 'rosa',
    at: '2026-12-11T10:02',
    body: '@Iris the cold frame lid would be perfect for the seedling bench, can I grab it Sunday after the workshop?',
    mention: 'iris',
    reactions: [{ e: '👍', n: 1 }],
  },
  {
    id: 'm11',
    conversationId: 'plot-swaps',
    authorId: 'rosa',
    at: '2026-12-11T10:03',
    body: 'Also: whoever left the jar of chilli jam on the bench, you are a hero.',
    reactions: [{ e: '🌶️', n: 5 }],
  },
  // thread on m5
  {
    id: 't1',
    threadOf: 'm5',
    authorId: 'rosa',
    at: '2026-12-11T08:58',
    body: 'Thank you Hana! Are the Crown Prince squash in yet?',
  },
  {
    id: 't2',
    threadOf: 'm5',
    authorId: 'hana',
    at: '2026-12-11T09:06',
    body: 'Not yet — they arrive with the spring order. Saved Uchiki Kuri are in though.',
  },
  {
    id: 't3',
    threadOf: 'm5',
    authorId: 'olu',
    at: '2026-12-11T09:40',
    body: 'Taking the starred sweetcorn if no one minds.',
  },
  {
    id: 't4',
    threadOf: 'm5',
    authorId: 'bea',
    at: '2026-12-11T09:55',
    body: 'Is there a way to request varieties for next year?',
    reactions: [{ e: '➕', n: 3 }],
  },
  // DM with Rosa
  {
    id: 'd1',
    conversationId: 'dm-rosa',
    authorId: 'rosa',
    at: '2026-12-10T20:14',
    body: 'Hey, would you be up for co-hosting the solstice tea table with me? Lena’s got food covered.',
  },
  {
    id: 'd2',
    conversationId: 'dm-rosa',
    authorId: 'iris',
    at: '2026-12-10T20:40',
    body: 'Yes! I can bring the big urn and the spiced apple thing again.',
  },
  {
    id: 'd3',
    conversationId: 'dm-rosa',
    authorId: 'rosa',
    at: '2026-12-10T20:41',
    body: 'The spiced apple thing is the reason half of them come 😄',
    reactions: [{ e: '🍎', n: 1 }],
  },
  {
    id: 'd4',
    conversationId: 'dm-rosa',
    authorId: 'rosa',
    at: '2026-12-11T09:58',
    body: 'Here’s the layout Lena sketched — tea goes by the polytunnel door so it’s out of the wind.',
    attachments: [{ kind: 'image', scene: 'potluck', seed: 2, alt: 'Sketch of the potluck table layout' }],
  },
  {
    id: 'd5',
    conversationId: 'dm-rosa',
    authorId: 'rosa',
    at: '2026-12-11T09:59',
    body: 'Can you grab the lantern box from the shed loft on Sunday?',
  },
];
export const typing: Record<string, string[]> = { 'plot-swaps': ['kofi', 'ada'], 'dm-rosa': ['rosa'] };

// notification kinds: reaction | reply | mention | event | join | poll | role
export const notifications: Notification[] = [
  {
    id: 'n1',
    kind: 'mention',
    actorIds: ['rosa'],
    at: '2026-12-11T10:02',
    read: false,
    text: 'mentioned you in',
    target: '#plot-swaps',
    snippet: '@Iris the cold frame lid would be perfect for the seedling bench…',
    href: '#/chat/plot-swaps',
  },
  {
    id: 'n2',
    kind: 'reply',
    actorIds: ['gus', 'noor', 'rosa'],
    at: '2026-12-11T09:20',
    read: false,
    text: 'replied to your answer on',
    target: 'Sam’s welcome post',
    snippet: 'Gus: “The first winter you mostly learn where the wind goes.”',
    href: '#/post/p6',
  },
  {
    id: 'n3',
    kind: 'reaction',
    actorIds: ['lena', 'ada', 'kofi', 'bea', 'jun', 'hana', 'theo', 'priya'],
    emoji: '💚',
    at: '2026-12-11T08:15',
    read: false,
    text: 'reacted to your reply on',
    target: 'Sam’s welcome post',
    href: '#/post/p6',
  },
  {
    id: 'n4',
    kind: 'event',
    actorIds: ['lena'],
    at: '2026-12-11T07:30',
    read: false,
    text: 'Reminder:',
    target: 'Wreath-making workshop is this Sunday',
    snippet: 'You’re going · Sun 13 Dec, 10:30 · Polytunnel',
    href: '#/event/e1',
  },
  {
    id: 'n5',
    kind: 'poll',
    actorIds: ['hana'],
    at: '2026-12-10T21:00',
    read: true,
    text: 'Your vote is leading in',
    target: 'Seed library order for spring',
    snippet: 'Cherokee Purple tomato · 36%',
    href: '#/post/p3',
  },
  {
    id: 'n6',
    kind: 'join',
    actorIds: ['bea', 'sam'],
    at: '2026-12-09T12:00',
    read: true,
    text: 'joined Hollyhock Commons',
    target: '',
    snippet: 'Say hello — both are new to growing here.',
    href: '#/members',
  },
  {
    id: 'n7',
    kind: 'reaction',
    actorIds: ['rosa', 'priya'],
    emoji: '🙏',
    at: '2026-12-08T18:40',
    read: true,
    text: 'reacted to your post in',
    target: '#harvest-share',
    href: '#/chat/harvest-share',
  },
  {
    id: 'n8',
    kind: 'reply',
    actorIds: ['tomas'],
    at: '2026-12-08T09:11',
    read: true,
    text: 'replied in',
    target: '#plot-swaps',
    snippet: '“I’ll leave a fig cutting on the swap shelf for you.”',
    href: '#/chat/plot-swaps',
  },
  {
    id: 'n9',
    kind: 'event',
    actorIds: ['rosa'],
    at: '2026-12-03T16:00',
    read: true,
    text: 'invited you to co-host',
    target: 'Winter Solstice Potluck',
    snippet: '',
    href: '#/event/e4',
  },
  {
    id: 'n10',
    kind: 'role',
    actorIds: ['priya'],
    at: '2026-11-28T10:00',
    read: true,
    text: 'thanked you for',
    target: 'running the tea urn at the harvest fair',
    snippet: '“Raised £86 on tea alone.”',
    href: '#/profile/priya',
  },
];

// events: rsvp is MY answer; attendees by answer
export const events: GardenEvent[] = [
  {
    id: 'e0',
    title: 'Garlic planting morning',
    start: '2026-12-06T10:00',
    end: '2026-12-06T12:30',
    place: 'Beds 1–6',
    topic: 'gathering',
    hostIds: ['rosa'],
    art: 'beds',
    seed: 11,
    rsvp: 'going',
    going: ['rosa', 'gus', 'iris', 'kofi', 'sam', 'marcus', 'noor'],
    maybe: [],
    capacity: null,
    past: true,
    summary: 'Seven of us, two hundred cloves.',
  },
  {
    id: 'e1',
    title: 'Wreath-making workshop',
    start: '2026-12-13T10:30',
    end: '2026-12-13T13:00',
    place: 'Polytunnel',
    topic: 'gathering',
    hostIds: ['ines', 'lena'],
    art: 'wreath',
    seed: 3,
    rsvp: 'going',
    going: ['ines', 'lena', 'iris', 'ada', 'bea', 'noor', 'hana', 'priya', 'jun'],
    maybe: ['sam', 'tomas'],
    capacity: 14,
    description:
      'Inès will show us how to build a wreath from what the garden gives in December: holly from the hedge, ivy, rosehips, dried hydrangea heads and whatever the yew can spare.\n\nWire, frames and secateurs are provided. Hot drinks from the urn. Children welcome with a grown-up.',
    bring: ['Gloves', 'Ribbon or twine if you have it', 'Anything dried from your plot'],
  },
  {
    id: 'e2',
    title: 'Compost turning',
    start: '2026-12-14T09:00',
    end: '2026-12-14T11:00',
    place: 'Compost bays',
    topic: 'tools',
    hostIds: ['marcus'],
    art: 'compost',
    seed: 2,
    rsvp: null,
    going: ['marcus', 'olu', 'gus'],
    maybe: ['kofi'],
    capacity: null,
    description: 'Bay 2 into bay 3. Forks provided. It is warmer in there than you think.',
    bring: ['Boots'],
  },
  {
    id: 'e3',
    title: 'Seed library sorting night',
    start: '2026-12-17T18:30',
    end: '2026-12-17T20:30',
    place: 'Community room, Alder St',
    topic: 'swap',
    hostIds: ['hana'],
    art: 'seeds',
    seed: 6,
    rsvp: 'maybe',
    going: ['hana', 'noor', 'tomas', 'bea'],
    maybe: ['iris', 'priya'],
    capacity: 12,
    description: 'Re-envelope, label and catalogue this year’s saved seed. Tea and biscuits.',
    bring: ['A pen that works'],
  },
  {
    id: 'e4',
    title: 'Winter Solstice Potluck',
    start: '2026-12-21T16:00',
    end: '2026-12-21T19:30',
    place: 'The long table, by the polytunnel',
    topic: 'gathering',
    hostIds: ['lena', 'rosa'],
    art: 'potluck',
    seed: 2,
    rsvp: 'going',
    going: [
      'lena',
      'rosa',
      'iris',
      'kofi',
      'ada',
      'bea',
      'sam',
      'gus',
      'priya',
      'jun',
      'noor',
      'hana',
      'olu',
      'marcus',
      'ines',
      'tomas',
    ],
    maybe: ['theo'],
    capacity: null,
    description:
      'The longest night, the longest table. Bring a dish to share and a lantern if you have one. We light the path at sunset (15:53) and eat when the soup is ready.\n\nThere will be a fire bowl, mulled apple juice, and Gus has promised the story about the 1987 storm.',
    bring: ['A dish to share (label allergens)', 'A lantern or jar light', 'Your own bowl and spoon'],
  },
  {
    id: 'e5',
    title: 'Tool amnesty & sharpening',
    start: '2026-12-28T11:00',
    end: '2026-12-28T14:00',
    place: 'Tool shed',
    topic: 'tools',
    hostIds: ['kofi'],
    art: 'tools',
    seed: 4,
    rsvp: null,
    going: ['kofi', 'olu', 'gus', 'tomas'],
    maybe: ['marcus'],
    capacity: null,
    description: 'Return anything you borrowed, no questions asked. Then we sharpen and oil everything.',
    bring: ['Borrowed tools', 'Rags'],
  },
  {
    id: 'e6',
    title: 'Spring planning: seed catalogues',
    start: '2027-01-04T19:00',
    end: '2027-01-04T21:00',
    place: 'Online + community room',
    topic: 'swap',
    hostIds: ['hana', 'priya'],
    art: 'seeds',
    seed: 9,
    rsvp: null,
    going: ['hana', 'priya', 'rosa'],
    maybe: [],
    capacity: null,
    description: 'Plan the shared order.',
    bring: [],
  },
  {
    id: 'e7',
    title: 'Fruit tree pruning workshop',
    start: '2027-01-10T10:00',
    end: '2027-01-10T12:00',
    place: 'The orchard corner',
    topic: 'tools',
    hostIds: ['tomas'],
    art: 'bloom',
    seed: 3,
    rsvp: null,
    going: ['tomas', 'gus'],
    maybe: ['iris'],
    capacity: 10,
    description: 'Winter pruning for apples and pears.',
    bring: ['Secateurs'],
  },
  {
    id: 'e8',
    title: 'Annual gathering',
    start: '2027-01-17T14:00',
    end: '2027-01-17T16:30',
    place: 'Community room, Alder St',
    topic: 'money',
    hostIds: ['rosa', 'priya'],
    art: 'harvest',
    seed: 5,
    rsvp: null,
    going: ['rosa', 'priya', 'kofi', 'lena'],
    maybe: [],
    capacity: null,
    description: 'Accounts, plot allocations and electing stewards.',
    bring: [],
  },
];

export const eventComments: Reply[] = [
  {
    id: 'ec1',
    eventId: 'e4',
    authorId: 'ada',
    at: '2026-12-10T08:00',
    body: 'Little Sprouts are making paper lanterns this Saturday for the path!',
    reactions: [{ e: '🏮', n: 8 }],
  },
  {
    id: 'ec2',
    eventId: 'e4',
    authorId: 'bea',
    at: '2026-12-10T12:30',
    body: 'Can I bring kanelbullar? It’s not a solstice without them where I’m from.',
    reactions: [{ e: '😋', n: 11 }],
  },
  {
    id: 'ec3',
    eventId: 'e4',
    authorId: 'lena',
    at: '2026-12-10T12:41',
    body: 'Bea, that is a yes from the entire committee.',
  },
];
