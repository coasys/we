/**
 * Arkhive's kinds of record, its workflows, and the sample tale.
 *
 * How Arkhive's tables map to WE:
 *
 * | Arkhive                     | WE                                                                      |
 * | --------------------------- | ----------------------------------------------------------------------- |
 * | tale                        | the space (name, description); its calendar `mementer` in its settings  |
 * | teller                      | a `Role` with the slug `teller`, granted by `RoleGrant`                 |
 * | zome                        | `Zome`                                                                  |
 * | zome's recording / picture  | an `AudioBlock`, `VideoBlock` or `ImageBlock` the zome holds by relation |
 * | answer (`answers` column)   | a `Zome` in the answered zome's `responses`, and in its thread's root's `thread` |
 * | zome status                 | where the zome stands in the `Offer` workflow                           |
 * | zome edit                   | `ZomeEdit`, through the `Edit` workflow                                 |
 * | round, turn                 | `Round`; a turn is a `Zome` naming its round and turn number            |
 * | chapter                     | `Chapter`                                                               |
 * | card, card feed             | `Card`, `CardFeed`; faces are `ImageBlock`s                             |
 * | holding, opening            | `Holding`, `Opening` — append-only                                      |
 * | keep                        | `Keep`; the keeper is its author                                        |
 *
 * A zome's media is held by a declared relation per kind (`voice`, `film`, `photo`) rather than as
 * `children`: containment is a collection's link, and a zome is a record, not a collection — the
 * same choice as a dispatch's plate in Field Notes. A recording made later is attached with the
 * capture module's `submit: { parent: { id, relation: 'voice' } }`.
 *
 * The sample is generated: invented people, places that are public (Tempelhofer Feld, the TV tower,
 * the Landwehrkanal), painted pictures, synthesised sounds labelled as stand-ins, and one short
 * generated film. Nothing is anybody's recording or photograph.
 */
import { readFileSync } from 'node:fs';

import type { BundleWorkflow } from '@we/schema-shared';
import type { FixtureAgent, FixtureRecord, FixtureRun, FixtureShape } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';

// ------------------------------------------------------------------------------------------ shapes

export const zomeShape = shape('Zome', {
  icon: 'dot-outline',
  description:
    'Something somebody put into the tale: a voice recording, a short film, a photograph or a few words, with when and where it happened.',
  hint: 'One moment in the tale. Answers to it are Zomes in its responses; its kind says which of voice, film, photo or words it holds.',
  title: 'title',
  summary: 'description',
  properties: {
    title: { type: 'string', required: true },
    description: { type: 'string', control: 'textarea' },
    kind: { type: 'string', options: ['voice', 'video', 'photo', 'words'], default: 'words', required: true },
    // The words of a words zome.
    written: { type: 'string', control: 'textarea' },
    transcript: { type: 'string', control: 'textarea' },
    // When it happened, which is not when it was put in. Absent, it happened when it was put in
    // (`createdAt`): an answer written straight away needs no date of its own.
    eventAt: { type: 'datetime' },
    // When the time came from the recording itself (a photo's capture time) rather than a person.
    eventAtAuto: { type: 'boolean', default: false },
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    placeName: { type: 'string' },
    // How far off the place may be, in metres: 0 for exact, more for an area.
    placePrecision: { type: 'number', default: 0 },
    placeSource: { type: 'string', options: ['recording', 'device', 'chosen'], default: 'chosen' },
    durationMs: { type: 'number', default: 0 },
    // An ask: the zome invites answers, on these terms.
    ask: { type: 'boolean', default: false },
    askKinds: { type: 'json' },
    askMaxMs: { type: 'number' },
    askUntil: { type: 'datetime' },
    // How long an ask stays open from when it is put in, when no end date was written.
    askForMs: { type: 'number' },
    // A turn in a round.
    turnNo: { type: 'number' },
  },
  relations: {
    voice: { target: 'AudioBlock', cardinality: 'one' },
    film: { target: 'VideoBlock', cardinality: 'one' },
    photo: { target: 'ImageBlock', cardinality: 'one' },
    round: { target: 'Round', cardinality: 'one' },
  },
});

export const zomeEditShape = shape('ZomeEdit', {
  icon: 'pencil-simple-line',
  description:
    'A change somebody asks for to a zome: what one field said and what it should say. A teller takes it in or returns it.',
  title: 'note',
  properties: {
    field: { type: 'string', required: true },
    before: { type: 'string' },
    after: { type: 'string' },
    note: { type: 'string', control: 'textarea' },
  },
  relations: { zome: { target: 'Zome', cardinality: 'one' } },
});

export const roundShape = shape('Round', {
  icon: 'arrows-clockwise',
  description: 'A game of turns: players answer one another in order, each turn a zome of at most a set length.',
  title: 'name',
  properties: {
    name: { type: 'string', required: true },
    mode: { type: 'string', options: ['turns', 'chorus'], default: 'turns' },
    turnMs: { type: 'number', default: 90000 },
    turnsEach: { type: 'number', default: 1 },
    withStillness: { type: 'boolean', default: false },
    playedAt: { type: 'datetime' },
  },
  relations: { seed: { target: 'Zome', cardinality: 'one' } },
});

export const chapterShape = shape('Chapter', {
  icon: 'book-bookmark',
  description: 'A stretch of the tale with a name, closed when its time is up.',
  title: 'title',
  properties: {
    title: { type: 'string', required: true },
    startsAt: { type: 'datetime', required: true },
    endsAt: { type: 'datetime' },
    closedAt: { type: 'datetime' },
  },
});

export const cardShape = shape('Card', {
  icon: 'cards',
  description:
    'A physical card in the tale, DIN-shaped, with a face on each side; some are numbered in an edition, some are blank until somebody fills one.',
  title: 'name',
  summary: 'notes',
  properties: {
    serial: { type: 'string', required: true, identity: true },
    name: { type: 'string', required: true },
    madeOn: { type: 'datetime' },
    madePrecision: { type: 'string', options: ['day', 'month', 'year'], default: 'day' },
    placeName: { type: 'string' },
    // Where it was made, for its "Made here" map; how far off, in metres, as a zome's place says it.
    latitude: { type: 'number' },
    longitude: { type: 'number' },
    placePrecision: { type: 'number', default: 0 },
    artist: { type: 'string' },
    editionNo: { type: 'number' },
    editionSize: { type: 'number' },
    blank: { type: 'boolean', default: false },
    invites: { type: 'string' },
    notes: { type: 'string', control: 'textarea' },
  },
  relations: {
    front: { target: 'ImageBlock', cardinality: 'one' },
    back: { target: 'ImageBlock', cardinality: 'one' },
    editionOf: { target: 'Card', cardinality: 'one' },
    chapter: { target: 'Chapter', cardinality: 'one' },
  },
});

export const cardFeedShape = shape('CardFeed', {
  icon: 'rss-simple',
  description: 'What a card opens when somebody taps it: one zome, one person’s zomes, or a span of the tale.',
  properties: {
    kind: { type: 'string', options: ['zome', 'person', 'span'], required: true },
    person: { type: 'string' },
    spanFrom: { type: 'datetime' },
    spanTo: { type: 'datetime' },
    until: { type: 'datetime' },
  },
  relations: { card: { target: 'Card', cardinality: 'one' }, zome: { target: 'Zome', cardinality: 'one' } },
});

export const holdingShape = shape('Holding', {
  icon: 'hand',
  description:
    'Who has a card now. Never changed: passing a card on is a new holding, and the latest one says who holds it.',
  properties: { holder: { type: 'string', required: true } },
  relations: { card: { target: 'Card', cardinality: 'one' } },
  appendOnly: true,
});

export const keepShape = shape('Keep', {
  icon: 'bookmark-simple',
  description: 'Somebody keeping a zome: it stays bright for them, and others see who keeps it.',
  relations: { zome: { target: 'Zome', cardinality: 'one' } },
  properties: {},
});

export const openingShape = shape('Opening', {
  icon: 'lock-open',
  description: 'A maker opening their zome to everyone. Never taken back.',
  relations: { zome: { target: 'Zome', cardinality: 'one' } },
  properties: {},
  appendOnly: true,
});

export const shapes: FixtureShape[] = [
  zomeShape,
  zomeEditShape,
  roundShape,
  chapterShape,
  cardShape,
  cardFeedShape,
  holdingShape,
  keepShape,
  openingShape,
];

// --------------------------------------------------------------------------------------- workflows

/** Who counts as a teller: the agents holding the `teller` role. */
const TELLERS = { entity: 'RoleGrant', agentField: 'agent', where: { role: 'teller' } };

/** A zome from draft to the tale: offered by its maker, taken in or returned by a teller. */
export const offerWorkflow: BundleWorkflow = {
  name: 'Offer',
  entities: ['Zome'],
  hint: 'Where a zome stands: kept as a draft, offered to the tale, in the tale, returned to its maker, or taken down.',
  states: [
    { name: 'draft', hint: 'Only its maker sees it.' },
    { name: 'offered', hint: 'Its maker has offered it; a teller has not answered yet.' },
    {
      name: 'intale',
      hint: 'In the tale, where everybody sees it.',
      requires: [{ kind: 'approvals', count: 1, from: TELLERS }],
    },
    {
      name: 'returned',
      hint: 'A teller gave it back to its maker, with a note.',
      requires: [{ kind: 'approvals', count: 1, from: TELLERS }],
    },
    { name: 'gone', hint: 'Taken down by its maker or a teller.' },
  ],
  transitions: [
    { from: 'draft', to: 'offered', name: 'Offer' },
    { from: 'offered', to: 'draft', name: 'Take back' },
    { from: 'offered', to: 'intale', name: 'Take in' },
    { from: 'offered', to: 'returned', name: 'Return' },
    { from: 'returned', to: 'offered', name: 'Offer again' },
    { from: 'intale', to: 'gone', name: 'Take down' },
  ],
};

/** A change to a zome, asked for and taken in or returned by a teller. */
export const editWorkflow: BundleWorkflow = {
  name: 'Edit',
  entities: ['ZomeEdit'],
  hint: 'A change to a zome: asked for, then taken in (the zome shows it) or returned.',
  states: [
    { name: 'proposed', hint: 'Asked for; a teller has not answered.' },
    {
      name: 'accepted',
      hint: 'Taken in: the zome now shows the change.',
      requires: [{ kind: 'approvals', count: 1, from: TELLERS }],
    },
    { name: 'returned', hint: 'Not taken in.', requires: [{ kind: 'approvals', count: 1, from: TELLERS }] },
  ],
  transitions: [
    { from: 'proposed', to: 'accepted', name: 'Take in' },
    { from: 'proposed', to: 'returned', name: 'Return' },
  ],
};

export const workflows: BundleWorkflow[] = [offerWorkflow, editWorkflow];

// ----------------------------------------------------------------------------------------- people

/** The person looking: a player with an answer and an ask waiting. */
export const ME = 'did:preview:me';
const did = (handle: string) => `did:example:arkhive-${handle}`;

/** The players, the teller first. Invented. */
export const PEOPLE = [
  { handle: 'ada', firstName: 'Ada', lastName: 'Kowalczyk', bio: 'Teller. Keeps the tale on Thursdays.' },
  { handle: 'jonas', firstName: 'Jonas', lastName: 'Brenner', bio: 'Records the canal at every hour.' },
  { handle: 'mira', firstName: 'Mira', lastName: 'Okafor', bio: 'Photographs whatever is left on walls.' },
  { handle: 'tomas', firstName: 'Tomás', lastName: 'Lindqvist', bio: 'Brings the cards.' },
  { handle: 'selin', firstName: 'Selin', lastName: 'Aydın', bio: 'Words, mostly at night.' },
  { handle: 'pavel', firstName: 'Pavel', lastName: 'Novák', bio: 'Rounds and the long game.' },
  { handle: 'henrike', firstName: 'Henrike', lastName: 'Voss', bio: 'Kites on the Feld, every spring.' },
] as const;
export type Handle = (typeof PEOPLE)[number]['handle'] | 'me';
export const TELLER = did('ada');
export const who = (handle: Handle) => (handle === 'me' ? ME : did(handle));

export const agents: FixtureAgent[] = PEOPLE.map((p) => ({
  did: did(p.handle),
  firstName: p.firstName,
  lastName: p.lastName,
  handle: p.handle,
  bio: p.bio,
}));

// ------------------------------------------------------------------------------------------ media

const file = (name: string, type: string) =>
  `data:${type};base64,${readFileSync(new URL(`./assets/sample/${name}`, import.meta.url)).toString('base64')}`;

/** The painted stand-ins for photographs, by name. */
const PHOTOS = {
  'tv-tower': 'The TV tower at dusk over the roofs',
  tempelhof: 'Kites over the runway on Tempelhofer Feld',
  canal: 'The Landwehrkanal under the plane trees',
  courtyard: 'A back courtyard with bicycles, windows lit',
  'spree-night': 'The Spree at night, lights on the water',
  snow: 'Snow on a park, bare trees',
  market: 'Striped awnings and fruit at a market hall',
  rooftop: 'Sunrise over roofs and chimneys',
} as const;

/** The synthesised stand-ins for voice recordings: what each is, and how long. */
const SOUNDS = {
  wind: { title: 'Stand-in: synthesised wind', ms: 12000 },
  rain: { title: 'Stand-in: synthesised rain', ms: 10000 },
  ubahn: { title: 'Stand-in: a synthesised low hum', ms: 14000 },
  birds: { title: 'Stand-in: synthesised chirps', ms: 9000 },
  bells: { title: 'Stand-in: synthesised bells', ms: 12000 },
  hum: { title: 'Stand-in: a synthesised hummed tune', ms: 16000 },
} as const;

/** The card faces, DIN-shaped. */
const FACES = {
  rings: 'Green rings on paper',
  stripes: 'Bands of blue, sand and sun around the circumpunct',
  field: 'A sun over a green field',
  moon: 'Moon-blue rings on sand',
  back: 'The circumpunct on sand',
} as const;

// --------------------------------------------------------------------------------------- places

/** Public places in Berlin, with how exactly a zome there says where. */
const PLACES = {
  kanal: { name: 'Landwehrkanal, Kreuzberg', lat: 52.4966, lng: 13.41 },
  feld: { name: 'Tempelhofer Feld', lat: 52.473, lng: 13.401 },
  tower: { name: 'Alexanderplatz, by the TV tower', lat: 52.5208, lng: 13.4094 },
  goerli: { name: 'Görlitzer Park', lat: 52.4964, lng: 13.437 },
  treptow: { name: 'Treptower Park', lat: 52.488, lng: 13.47 },
  mauer: { name: 'Mauerpark', lat: 52.543, lng: 13.402 },
  oberbaum: { name: 'Oberbaumbrücke', lat: 52.5016, lng: 13.4457 },
  tiergarten: { name: 'Tiergarten', lat: 52.5145, lng: 13.3501 },
  markthalle: { name: 'Markthalle Neun', lat: 52.5021, lng: 13.4316 },
  kotti: { name: 'Kottbusser Tor', lat: 52.499, lng: 13.418 },
  island: { name: 'Museum Island', lat: 52.5169, lng: 13.4019 },
  fhain: { name: 'Volkspark Friedrichshain', lat: 52.528, lng: 13.433 },
  hasenheide: { name: 'Hasenheide', lat: 52.484, lng: 13.413 },
  holzmarkt: { name: 'The Spree at Holzmarkt', lat: 52.511, lng: 13.426 },
  teufelsberg: { name: 'Teufelsberg', lat: 52.4977, lng: 13.241 },
  schlachtensee: { name: 'Schlachtensee', lat: 52.44, lng: 13.216 },
} as const;
type Place = keyof typeof PLACES;

// ------------------------------------------------------------------------------------------ zomes

type Standing = 'draft' | 'offered' | 'intale' | 'returned' | 'gone';

interface ZomeSeed {
  id: string;
  title: string;
  by: Handle;
  at: string;
  place: Place;
  /** Metres off; 0 is exact. */
  near?: number;
  kind: 'voice' | 'video' | 'photo' | 'words';
  photo?: keyof typeof PHOTOS;
  sound?: keyof typeof SOUNDS;
  words?: string;
  description?: string;
  transcript?: string;
  /** The zome this one answers. */
  answers?: string;
  standing?: Standing;
  ask?: { kinds: string[]; maxMs: number; until: string };
  round?: string;
  turnNo?: number;
}

/**
 * The tale so far, oldest first: 2020 to this week. Dense in places (spring on the Feld, the winter
 * round) and thin in others, so the tables of piles have tall piles and empty days.
 */
export const ZOMES: ZomeSeed[] = [
  {
    id: 'first-light',
    title: 'First light of the tale',
    by: 'ada',
    at: '2020-01-01T08:12',
    place: 'tower',
    kind: 'photo',
    photo: 'rooftop',
    description: 'The morning we began. The roofs went orange one after another.',
  },
  {
    id: 'rules',
    title: 'How we play',
    by: 'ada',
    at: '2020-01-01T11:00',
    place: 'kotti',
    near: 400,
    kind: 'words',
    words:
      'Put in what happened, where it happened. Answer each other. Keep what you want to stay bright. A teller takes zomes into the tale.',
  },
  {
    id: 'canal-hour',
    title: 'The canal at four',
    by: 'jonas',
    at: '2020-02-14T16:00',
    place: 'kanal',
    kind: 'voice',
    sound: 'wind',
    transcript: '(A stand-in recording: wind, no speech.)',
  },
  {
    id: 'kites-2020',
    title: 'Kites, the first warm day',
    by: 'henrike',
    at: '2020-04-11T15:30',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    description: 'Everybody had the same idea.',
  },
  {
    id: 'empty-streets',
    title: 'Nobody on Oranienstraße',
    by: 'selin',
    at: '2020-04-19T23:40',
    place: 'kotti',
    near: 300,
    kind: 'words',
    words: 'The street was so quiet I could hear the traffic lights click over. Green for nobody.',
  },
  {
    id: 'balcony-bells',
    title: 'Bells from three churches',
    by: 'pavel',
    at: '2020-05-03T12:00',
    place: 'fhain',
    near: 800,
    kind: 'voice',
    sound: 'bells',
  },
  {
    id: 'market-reopens',
    title: 'The market hall opens again',
    by: 'mira',
    at: '2020-06-06T10:20',
    place: 'markthalle',
    kind: 'photo',
    photo: 'market',
  },
  {
    id: 'night-swim',
    title: 'Night swim',
    by: 'tomas',
    at: '2020-08-08T22:15',
    place: 'schlachtensee',
    kind: 'words',
    words: 'Black water, warm on top and cold a hand below. Somebody on the far bank singing badly.',
  },
  {
    id: 'first-snow-2020',
    title: 'First snow',
    by: 'jonas',
    at: '2020-12-12T07:50',
    place: 'hasenheide',
    kind: 'photo',
    photo: 'snow',
  },
  {
    id: 'teufelsberg-wind',
    title: 'Wind in the domes',
    by: 'pavel',
    at: '2021-03-20T14:00',
    place: 'teufelsberg',
    kind: 'voice',
    sound: 'wind',
  },
  {
    id: 'kites-2021',
    title: 'Kites again',
    by: 'henrike',
    at: '2021-04-24T16:10',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    answers: 'kites-2020',
  },
  {
    id: 'courtyard-evening',
    title: 'Every window at once',
    by: 'mira',
    at: '2021-06-21T21:30',
    place: 'kotti',
    near: 200,
    kind: 'photo',
    photo: 'courtyard',
  },
  {
    id: 'river-night',
    title: 'The Spree from the bridge',
    by: 'selin',
    at: '2021-09-04T23:05',
    place: 'oberbaum',
    kind: 'photo',
    photo: 'spree-night',
  },
  {
    id: 'ubahn-hum',
    title: 'Under Kottbusser Tor',
    by: 'jonas',
    at: '2021-11-02T08:30',
    place: 'kotti',
    kind: 'voice',
    sound: 'ubahn',
  },
  {
    id: 'wheel-closes',
    title: 'A year of zomes',
    by: 'ada',
    at: '2021-12-31T23:30',
    place: 'tower',
    kind: 'words',
    words: 'Two hundred and twelve zomes this year. Thank you for every one.',
  },
  {
    id: 'birds-tiergarten',
    title: 'Birds before the traffic',
    by: 'tomas',
    at: '2022-04-30T05:20',
    place: 'tiergarten',
    kind: 'voice',
    sound: 'birds',
  },
  {
    id: 'kites-2022',
    title: 'Kites, the third spring',
    by: 'henrike',
    at: '2022-05-01T15:00',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    answers: 'kites-2021',
  },
  {
    id: 'island-rain',
    title: 'Rain on the colonnade',
    by: 'mira',
    at: '2022-07-15T17:45',
    place: 'island',
    kind: 'voice',
    sound: 'rain',
  },
  {
    id: 'mauerpark-karaoke',
    title: 'Sunday at Mauerpark',
    by: 'selin',
    at: '2022-08-28T16:00',
    place: 'mauer',
    near: 150,
    kind: 'words',
    words: 'A man sang a whole opera aria to three thousand people and a dog howled with him at the end.',
  },
  {
    id: 'first-snow-2022',
    title: 'First snow, again',
    by: 'jonas',
    at: '2022-12-10T08:05',
    place: 'hasenheide',
    kind: 'photo',
    photo: 'snow',
    answers: 'first-snow-2020',
  },
  {
    id: 'treptow-ice',
    title: 'Ice on the Spree',
    by: 'pavel',
    at: '2023-01-22T13:00',
    place: 'treptow',
    kind: 'words',
    words: 'The swans walking on it like they were embarrassed.',
  },
  {
    id: 'kites-2023',
    title: 'Kites, four springs now',
    by: 'henrike',
    at: '2023-04-15T15:20',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    answers: 'kites-2022',
  },
  {
    id: 'holzmarkt-dusk',
    title: 'Dusk on the water',
    by: 'tomas',
    at: '2023-06-24T21:40',
    place: 'holzmarkt',
    kind: 'video',
  },
  {
    id: 'hummed',
    title: 'A tune I can’t place',
    by: 'selin',
    at: '2023-10-03T22:10',
    place: 'goerli',
    kind: 'voice',
    sound: 'hum',
    description: 'Somebody was humming this on the bench. Does anyone know it?',
    ask: { kinds: ['voice', 'words'], maxMs: 90000, until: '2023-11-01' },
  },
  {
    id: 'hummed-answer',
    title: 'My grandmother sang it',
    by: 'pavel',
    at: '2023-10-04T09:00',
    place: 'fhain',
    near: 1000,
    kind: 'words',
    words: 'It’s a lullaby from Brno. She sang it with different words every night.',
    answers: 'hummed',
  },
  {
    id: 'hummed-answer-2',
    title: 'The words, as I remember them',
    by: 'selin',
    at: '2023-10-04T21:30',
    place: 'goerli',
    kind: 'words',
    words: 'Something about a boat that goes out and comes back with the moon in it.',
    answers: 'hummed-answer',
  },
  {
    id: 'hummed-answer-3',
    title: 'The boat comes back',
    by: 'pavel',
    at: '2023-10-05T08:15',
    place: 'fhain',
    near: 1000,
    kind: 'voice',
    sound: 'hum',
    answers: 'hummed-answer-2',
  },
  {
    id: 'hummed-answer-4',
    title: 'Now I hum it too',
    by: 'mira',
    at: '2023-10-07T19:00',
    place: 'kanal',
    kind: 'words',
    words: 'It has been in my head for three days. Thank you, I think.',
    answers: 'hummed-answer-3',
  },
  {
    id: 'kites-2024',
    title: 'Kites, five springs',
    by: 'henrike',
    at: '2024-04-20T15:00',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    answers: 'kites-2023',
  },
  {
    id: 'canal-again',
    title: 'The canal at four, four years on',
    by: 'jonas',
    at: '2024-02-14T16:00',
    place: 'kanal',
    kind: 'voice',
    sound: 'wind',
    answers: 'canal-hour',
  },
  {
    id: 'market-2024',
    title: 'Cherries already',
    by: 'mira',
    at: '2024-06-15T11:00',
    place: 'markthalle',
    kind: 'photo',
    photo: 'market',
    answers: 'market-reopens',
  },
  {
    id: 'winter-seed',
    title: 'What does the dark sound like?',
    by: 'pavel',
    at: '2025-12-21T17:00',
    place: 'treptow',
    kind: 'words',
    words: 'The longest night. Each of us, ninety seconds, in turn.',
  },
  {
    id: 'turn-1',
    title: 'Turn one: the S-Bahn',
    by: 'pavel',
    at: '2025-12-21T17:10',
    place: 'treptow',
    kind: 'voice',
    sound: 'ubahn',
    round: 'winter',
    turnNo: 1,
    answers: 'winter-seed',
  },
  {
    id: 'turn-2',
    title: 'Turn two: rain on the window',
    by: 'mira',
    at: '2025-12-21T17:12',
    place: 'kanal',
    kind: 'voice',
    sound: 'rain',
    round: 'winter',
    turnNo: 2,
    answers: 'turn-1',
  },
  {
    id: 'turn-3',
    title: 'Turn three: stillness',
    by: 'selin',
    at: '2025-12-21T17:14',
    place: 'goerli',
    kind: 'words',
    words: '(Ninety seconds of nothing, written down.)',
    round: 'winter',
    turnNo: 3,
    answers: 'turn-2',
  },
  {
    id: 'turn-4',
    title: 'Turn four: bells for the end',
    by: 'jonas',
    at: '2025-12-21T17:16',
    place: 'fhain',
    kind: 'voice',
    sound: 'bells',
    round: 'winter',
    turnNo: 4,
    answers: 'turn-3',
  },
  {
    id: 'kites-2026',
    title: 'Kites, seven springs',
    by: 'henrike',
    at: '2026-04-18T15:10',
    place: 'feld',
    kind: 'photo',
    photo: 'tempelhof',
    answers: 'kites-2024',
  },
  {
    id: 'my-courtyard',
    title: 'The courtyard in June',
    by: 'me',
    at: '2026-06-20T21:50',
    place: 'kotti',
    near: 200,
    kind: 'photo',
    photo: 'courtyard',
    description: 'Somebody on the third floor practising the trumpet, badly, every evening this month.',
  },
  {
    id: 'my-courtyard-answer',
    title: 'It was me. Sorry.',
    by: 'jonas',
    at: '2026-12-12T19:30',
    place: 'kotti',
    near: 200,
    kind: 'words',
    words: 'I’ve moved on to the clarinet. You have been warned.',
    answers: 'my-courtyard',
  },
  {
    id: 'tower-now',
    title: 'The tower in fog',
    by: 'tomas',
    at: '2026-11-28T08:40',
    place: 'tower',
    kind: 'photo',
    photo: 'tv-tower',
  },
  {
    id: 'winter-ask',
    title: 'What did the field sound like this winter?',
    by: 'ada',
    at: '2026-12-08T10:00',
    place: 'feld',
    near: 600,
    kind: 'words',
    words: 'Go out to the Feld once before the new year and bring back ninety seconds of it, or a picture.',
    ask: { kinds: ['voice', 'photo'], maxMs: 90000, until: '2027-01-06' },
  },
  {
    id: 'winter-ask-answer',
    title: 'Crows and one jogger',
    by: 'henrike',
    at: '2026-12-10T09:15',
    place: 'feld',
    kind: 'voice',
    sound: 'birds',
    answers: 'winter-ask',
  },
  {
    id: 'river-offer',
    title: 'Lights on the Spree',
    by: 'mira',
    at: '2026-12-11T22:30',
    place: 'oberbaum',
    kind: 'photo',
    photo: 'spree-night',
    standing: 'offered',
  },
  {
    id: 'returned-one',
    title: 'A blurry one',
    by: 'selin',
    at: '2026-11-02T23:00',
    place: 'kotti',
    kind: 'words',
    words: 'test test',
    standing: 'returned',
  },
  {
    id: 'taken-down',
    title: 'Wrong night',
    by: 'tomas',
    at: '2025-03-01T20:00',
    place: 'kanal',
    kind: 'words',
    words: 'Put in on the wrong night.',
    standing: 'gone',
  },
  {
    id: 'my-canal',
    title: 'The canal after the market',
    by: 'me',
    at: '2025-10-04T17:30',
    place: 'kanal',
    kind: 'voice',
    sound: 'rain',
    transcript: '(A stand-in recording: rain, no speech.)',
  },
  {
    id: 'my-words',
    title: 'Every light on in the Hof',
    by: 'me',
    at: '2026-03-21T20:10',
    place: 'kotti',
    near: 200,
    kind: 'words',
    words: 'The first warm evening and every window open at once, eight radios on eight stations.',
  },
  {
    id: 'my-offer',
    title: 'Market hall, first cherries',
    by: 'me',
    at: '2026-12-12T11:40',
    place: 'markthalle',
    kind: 'photo',
    photo: 'market',
    standing: 'offered',
  },
  {
    id: 'my-draft',
    title: 'Snow is coming',
    by: 'me',
    at: '2026-12-13T17:20',
    place: 'hasenheide',
    kind: 'words',
    words: 'The air smells of it. Not yet.',
    standing: 'draft',
  },
];

export const zid = (id: string) => `ark-z-${id}`;

/** The first zome above a reply that answers nothing: whose thread a reply is in. */
const threadRoot = (seed: ZomeSeed): ZomeSeed => {
  let at = seed;
  while (at.answers) at = ZOMES.find((z) => z.id === at.answers)!;
  return at;
};

const at = (local: string) => new Date(`${local}:00+01:00`).toISOString();

function zomeRecords(): FixtureRecord[] {
  const out: FixtureRecord[] = [];
  const media = new Set<string>();
  for (const z of ZOMES) {
    const place = PLACES[z.place];
    const relations: Record<string, string | string[]> = {};
    if (z.photo) {
      relations.photo = `ark-photo-${z.photo}`;
      media.add(`photo:${z.photo}`);
    }
    if (z.sound) {
      relations.voice = `ark-voice-${z.sound}`;
      media.add(`voice:${z.sound}`);
    }
    if (z.kind === 'video') relations.film = 'ark-film-dusk';
    if (z.round) relations.round = `ark-round-${z.round}`;
    const answers = ZOMES.filter((other) => other.answers === z.id).map((other) => zid(other.id));
    if (answers.length) relations.responses = answers;
    if (!z.answers) {
      const thread = ZOMES.filter((other) => other.answers && threadRoot(other) === z).map((other) => zid(other.id));
      if (thread.length) relations.thread = thread;
    }
    const ms = z.sound ? SOUNDS[z.sound].ms : z.kind === 'video' ? 4000 : 0;
    out.push({
      entity: 'Zome',
      id: zid(z.id),
      author: who(z.by),
      createdAt: at(z.at),
      fields: {
        title: z.title,
        kind: z.kind,
        ...(z.description ? { description: z.description } : {}),
        ...(z.words ? { written: z.words } : {}),
        ...(z.transcript ? { transcript: z.transcript } : {}),
        eventAt: at(z.at),
        eventAtAuto: z.kind === 'photo',
        latitude: place.lat,
        longitude: place.lng,
        placeName: place.name,
        placePrecision: z.near ?? 0,
        placeSource: z.near ? 'chosen' : z.kind === 'photo' ? 'recording' : 'device',
        durationMs: ms,
        ...(z.ask
          ? {
              ask: true,
              askKinds: z.ask.kinds,
              askMaxMs: z.ask.maxMs,
              askUntil: new Date(`${z.ask.until}T23:59:00+01:00`).toISOString(),
            }
          : {}),
        ...(z.turnNo ? { turnNo: z.turnNo } : {}),
      },
      ...(Object.keys(relations).length ? { relations } : {}),
    });
  }
  // The media, once each, before anything that names them is read.
  const blocks: FixtureRecord[] = [];
  for (const key of media) {
    const [kind, name] = key.split(':');
    if (kind === 'photo') {
      const p = name as keyof typeof PHOTOS;
      blocks.push({
        entity: 'ImageBlock',
        id: `ark-photo-${p}`,
        fields: {
          src: file(`photo-${p}.webp`, 'image/webp'),
          altText: `${PHOTOS[p]} (a painted stand-in)`,
          width: 640,
          height: 480,
        },
      });
    } else {
      const s = name as keyof typeof SOUNDS;
      blocks.push({
        entity: 'AudioBlock',
        id: `ark-voice-${s}`,
        fields: {
          title: SOUNDS[s].title,
          audioUrl: file(`voice-${s}.ogg`, 'audio/ogg'),
          duration: SOUNDS[s].ms / 1000,
        },
      });
    }
  }
  blocks.push({
    entity: 'VideoBlock',
    id: 'ark-film-dusk',
    fields: {
      title: 'Stand-in: a generated film of dusk',
      url: file('video-dusk.webm', 'video/webm'),
      duration: 4,
      thumbnail: file('video-dusk-poster.webp', 'image/webp'),
    },
  });
  return [...blocks, ...out];
}

// ------------------------------------------------------------------------- rounds, chapters, cards

const otherRecords = (): FixtureRecord[] => [
  {
    entity: 'Role',
    id: 'ark-role-teller',
    fields: {
      slug: 'teller',
      name: 'Teller',
      description: 'Takes zomes into the tale, returns them, and looks after its chapters and cards.',
    },
  },
  {
    entity: 'RoleGrant',
    id: 'ark-grant-ada',
    author: TELLER,
    createdAt: at('2020-01-01T07:00'),
    fields: { role: 'teller', agent: TELLER },
  },

  {
    entity: 'Round',
    id: 'ark-round-winter',
    author: who('pavel'),
    createdAt: at('2025-12-21T17:00'),
    fields: {
      name: 'The longest night',
      mode: 'turns',
      turnMs: 90000,
      turnsEach: 1,
      withStillness: true,
      playedAt: at('2025-12-21T17:10'),
    },
    relations: { seed: zid('winter-seed') },
  },

  {
    entity: 'Chapter',
    id: 'ark-chapter-first',
    author: TELLER,
    createdAt: at('2020-01-01T07:00'),
    fields: {
      title: 'The first wheel',
      startsAt: at('2020-01-01T00:00'),
      endsAt: at('2023-12-31T23:59'),
      closedAt: at('2024-01-02T10:00'),
    },
  },
  {
    entity: 'Chapter',
    id: 'ark-chapter-second',
    author: TELLER,
    createdAt: at('2024-01-02T10:00'),
    fields: { title: 'Second wheel', startsAt: at('2024-01-01T00:00'), endsAt: at('2027-12-31T23:59') },
  },

  ...(Object.keys(FACES) as Array<keyof typeof FACES>).map((f) => ({
    entity: 'ImageBlock',
    id: `ark-face-${f}`,
    fields: {
      src: file(`face-${f}.webp`, 'image/webp'),
      altText: `${FACES[f]} (a generated card face)`,
      width: 420,
      height: 594,
    },
  })),

  // The edition of twelve: the card, and three of its copies in people's hands.
  card('RG-K', 'Kites', {
    madeOn: '2024-04-20',
    artist: 'Henrike Voss',
    place: 'Tempelhofer Feld',
    at: 'feld',
    near: 800,
    editionSize: 12,
    front: 'rings',
    notes: 'Twelve, one for each spring the tale will see.',
    chapter: 'second',
  }),
  ...[1, 4, 7].map((n) =>
    card(`RG-K-${n}`, `Kites, ${n} of 12`, {
      madeOn: '2024-04-20',
      artist: 'Henrike Voss',
      editionNo: n,
      editionSize: 12,
      editionOf: 'RG-K',
      front: 'rings',
      chapter: 'second',
    }),
  ),
  card('RG-01', 'The canal at four', {
    madeOn: '2020-02',
    precision: 'month',
    artist: 'Jonas Brenner',
    place: 'Landwehrkanal',
    at: 'kanal',
    front: 'stripes',
    invites: 'Record the canal at four, any day.',
    chapter: 'first',
  }),
  card('RG-02', 'Ada’s card', {
    madeOn: '2020',
    precision: 'year',
    artist: 'Tomás Lindqvist',
    front: 'field',
    chapter: 'first',
  }),
  card('RG-03', 'The longest night', { madeOn: '2025-12-21', artist: 'Pavel Novák', front: 'moon', chapter: 'second' }),
  card('RG-B1', 'A blank card', {
    blank: true,
    invites: 'Whoever fills this one decides what it opens.',
    chapter: 'second',
  }),

  {
    entity: 'CardFeed',
    id: 'ark-feed-canal',
    fields: { kind: 'zome' },
    relations: { card: 'ark-card-RG-01', zome: zid('canal-hour') },
  },
  {
    entity: 'CardFeed',
    id: 'ark-feed-ada',
    fields: { kind: 'person', person: TELLER },
    relations: { card: 'ark-card-RG-02' },
  },
  {
    entity: 'CardFeed',
    id: 'ark-feed-kites',
    fields: { kind: 'span', spanFrom: at('2020-04-01T00:00'), spanTo: at('2026-05-31T23:59') },
    relations: { card: 'ark-card-RG-K' },
  },
  {
    entity: 'CardFeed',
    id: 'ark-feed-night',
    fields: { kind: 'zome', until: at('2026-12-31T23:59') },
    relations: { card: 'ark-card-RG-03', zome: zid('winter-seed') },
  },

  // Who holds what. RG-01 was passed from Jonas to the viewer: the later holding is who has it.
  holding('RG-K-1', 'henrike', '2024-04-20T18:00'),
  holding('RG-K-4', 'mira', '2024-05-02T12:00'),
  holding('RG-K-7', 'me', '2024-06-11T19:00'),
  holding('RG-01', 'jonas', '2020-02-20T10:00'),
  holding('RG-01', 'me', '2025-09-14T16:30'),
  holding('RG-02', 'ada', '2020-12-31T22:00'),
  holding('RG-03', 'pavel', '2025-12-22T11:00'),
  holding('RG-B1', 'tomas', '2026-03-01T12:00'),

  keep('me', 'canal-hour', '2024-02-15T09:00'),
  keep('me', 'hummed', '2023-10-08T20:00'),
  keep('me', 'kites-2026', '2026-04-19T10:00'),
  keep('jonas', 'my-courtyard', '2026-06-22T08:00'),
  keep('mira', 'hummed', '2023-10-07T19:05'),
  keep('ada', 'first-light', '2020-01-02T09:00'),
  keep('henrike', 'kites-2020', '2021-04-24T16:30'),
  keep('pavel', 'turn-4', '2025-12-22T09:00'),

  {
    entity: 'Opening',
    id: 'ark-open-hummed',
    author: who('selin'),
    createdAt: at('2023-10-08T10:00'),
    relations: { zome: zid('hummed') },
  },

  {
    entity: 'ZomeEdit',
    id: 'ark-edit-tower',
    author: who('tomas'),
    createdAt: at('2026-12-01T09:00'),
    fields: { field: 'title', before: 'The tower', after: 'The tower in fog', note: 'A better name.' },
    relations: { zome: zid('tower-now') },
  },
  {
    entity: 'ZomeEdit',
    id: 'ark-edit-swim',
    author: who('tomas'),
    createdAt: at('2026-12-13T21:00'),
    fields: {
      field: 'placeName',
      before: 'Schlachtensee',
      after: 'Schlachtensee, the north bank',
      note: 'It was the north bank.',
    },
    relations: { zome: zid('night-swim') },
  },
];

function card(
  serial: string,
  name: string,
  o: {
    madeOn?: string;
    precision?: 'day' | 'month' | 'year';
    artist?: string;
    place?: string;
    /** Where it was made, on the map. */
    at?: Place;
    near?: number;
    editionNo?: number;
    editionSize?: number;
    editionOf?: string;
    blank?: boolean;
    invites?: string;
    notes?: string;
    front?: keyof typeof FACES;
    chapter: 'first' | 'second';
  },
): FixtureRecord {
  const made = o.madeOn
    ? o.madeOn.length === 4
      ? `${o.madeOn}-01-01`
      : o.madeOn.length === 7
        ? `${o.madeOn}-01`
        : o.madeOn
    : undefined;
  return {
    entity: 'Card',
    id: `ark-card-${serial}`,
    author: TELLER,
    createdAt: at(`${made ?? '2026-03-01'}T12:00`),
    fields: {
      serial,
      name,
      ...(made ? { madeOn: at(`${made}T12:00`), madePrecision: o.precision ?? 'day' } : {}),
      ...(o.place ? { placeName: o.place } : {}),
      ...(o.at ? { latitude: PLACES[o.at].lat, longitude: PLACES[o.at].lng, placePrecision: o.near ?? 0 } : {}),
      ...(o.artist ? { artist: o.artist } : {}),
      ...(o.editionNo ? { editionNo: o.editionNo } : {}),
      ...(o.editionSize ? { editionSize: o.editionSize } : {}),
      blank: o.blank ?? false,
      ...(o.invites ? { invites: o.invites } : {}),
      ...(o.notes ? { notes: o.notes } : {}),
    },
    relations: {
      back: 'ark-face-back',
      chapter: `ark-chapter-${o.chapter}`,
      ...(o.front ? { front: `ark-face-${o.front}` } : {}),
      ...(o.editionOf ? { editionOf: `ark-card-${o.editionOf}` } : {}),
    },
  };
}

function holding(serial: string, by: Handle, when: string): FixtureRecord {
  return {
    entity: 'Holding',
    id: `ark-hold-${serial}-${by}`,
    author: who(by),
    createdAt: at(when),
    fields: { holder: who(by) },
    relations: { card: `ark-card-${serial}` },
  };
}

function keep(by: Handle, zome: string, when: string): FixtureRecord {
  return {
    entity: 'Keep',
    id: `ark-keep-${by}-${zome}`,
    author: who(by),
    createdAt: at(when),
    relations: { zome: zid(zome) },
  };
}

export const records: FixtureRecord[] = [...zomeRecords(), ...otherRecords()];

/** Where each zome and edit stands: in the tale unless the seed says otherwise. */
export const runs: FixtureRun[] = [
  ...ZOMES.map((z) => ({ workflow: 'Offer', record: zid(z.id), at: z.standing ?? 'intale' })),
  { workflow: 'Edit', record: 'ark-edit-tower', at: 'accepted' },
  { workflow: 'Edit', record: 'ark-edit-swim', at: 'proposed' },
];

/** One zome as a part's sample row draws it. */
export const sampleZome = (id: string) => {
  const r = records.find((x) => x.id === zid(id))!;
  return { id: r.id, ...r.fields, author: r.author, createdAt: r.createdAt };
};
