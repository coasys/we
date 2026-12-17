/**
 * What Slackwater is made of: the Everyday kit's programme, shifts and words, and one kind of its own.
 *
 * A `Tide` is one high or low water, as a tide table lists it. Everything the design says about the
 * crossing is worked out from those: how high the water stands at any hour, when the causeway is dry,
 * and how wide each letter of the name is.
 */
import type { FixtureAgent, FixtureRecord } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';
import { shapes as kit } from '../everyday/model.ts';
import { portrait } from '../hollyhock/art.ts';

const text = { type: 'string' };

export const shapes = [
  ...kit.filter(({ name }) => ['ProgrammeItem', 'Shift'].includes(name)),
  shape('Tide', {
    label: 'High or low water',
    icon: 'waves',
    description: 'One high or low water from the tide table.',
    hint: 'A line of a tide table: whether the water is high or low, on which day and at what time.',
    title: 'time',
    summary: 'height',
    extractable: true,
    properties: {
      height: { ...text, required: true, options: ['high', 'low'], default: 'high' },
      date: { ...text, control: 'date', required: true },
      time: { ...text, required: true },
    },
  }),
];

const PEOPLE = {
  nell: ['Nell', 'Brodie', 'Lives on Holm. Reads the tide tables'],
  kofi: ['Kofi', 'Mensah', 'Sound, and the van it lives in'],
  ana: ['Ana', 'Duarte', 'Kitchen tent'],
  rory: ['Rory', 'Finch', 'First aid and lost children'],
  sunniva: ['Sunniva', 'Aas', 'Booked the bands'],
  del: ['Del', 'Whitlock', 'Causeway marshal'],
} as const;
type Person = keyof typeof PEOPLE;
const did = (who: Person) => (who === 'nell' ? 'did:preview:me' : `did:slackwater:${who}`);

export const agents: FixtureAgent[] = (Object.keys(PEOPLE) as Person[]).map((id) => {
  const [firstName, lastName, bio] = PEOPLE[id];
  const name = `${firstName} ${lastName}`;
  return { did: did(id), firstName, lastName, handle: id, bio, avatar: portrait(id, name) };
});

export const records: FixtureRecord[] = [];
const counts: Record<string, number> = {};
function add(
  entity: string,
  fields: Record<string, unknown>,
  more: { by?: Person; relations?: FixtureRecord['relations'] } = {},
): string {
  counts[entity] = (counts[entity] ?? 0) + 1;
  const id = `slackwater-${entity.toLowerCase()}-${counts[entity]}`;
  records.push({
    entity,
    id,
    fields,
    author: did(more.by ?? 'sunniva'),
    createdAt: `@today-20T09:${String(counts[entity]).padStart(2, '0')}`,
    ...(more.relations ? { relations: more.relations } : {}),
  });
  return id;
}
const involve = (node: string, people: Person[], kind: string) =>
  people.forEach((who) => add('Involvement', { agent: did(who), kind }, { by: who, relations: { node } }));

const answer = (name: string, slug: string, semantic: string, reflexive: boolean, icon: string, on: string) =>
  add('InvolvementType', { name, slug, semantic, reflexive, icon, appliesTo: [on] });
answer('Going', 'going', 'committed', true, 'check-circle', 'EventBlock');
answer('On it', 'on-it', 'responsible', false, 'user-check', 'Shift');

/** The festival's first day, a Friday, so far ahead that it is always still to come. */
const FRIDAY = 11;
const on = (day: number) => `@monday+${FRIDAY + day}`;

involve(
  add('EventBlock', {
    title: 'Slackwater',
    description: 'Three days of music on an island you can walk to twice a day.',
    startDate: `${on(0)}T12:00`,
    endDate: `${on(2)}T18:00`,
  }),
  ['kofi', 'ana', 'rory', 'sunniva', 'del'],
  'going',
);

// ---- the tide table, from the evening before to the morning after

const TIDES: Array<[height: 'high' | 'low', day: number, time: string]> = [
  ['low', -1, '21:30'],
  ['high', 0, '03:40'],
  ['low', 0, '09:50'],
  ['high', 0, '16:00'],
  ['low', 0, '22:15'],
  ['high', 1, '04:25'],
  ['low', 1, '10:35'],
  ['high', 1, '16:45'],
  ['low', 1, '23:00'],
  ['high', 2, '05:10'],
  ['low', 2, '11:20'],
  ['high', 2, '17:30'],
  ['low', 2, '23:45'],
  ['high', 3, '05:55'],
];
for (const [height, day, time] of TIDES) add('Tide', { height, date: on(day), time }, { by: 'nell' });

// ---- who is on

type Set = [title: string, who: string, start: string, end: string];
const LINEUP: Array<Record<string, Set[]>> = [
  {
    Slipway: [
      ['Tin Harbour', 'Brass, tar and a drum kit in a boat', '14:00', '15:30'],
      ['Maren Holloway', 'Songs loud enough for the mainland', '20:00', '22:30'],
    ],
    'Net Loft': [
      ['Low Bells', 'Handbells through a guitar amp', '16:00', '17:30'],
      ['Dulse', 'One cello', '18:30', '19:30'],
    ],
    Chapel: [['Oda Fenn', 'Hymns for people who do not sing hymns', '12:30', '13:30']],
  },
  {
    Slipway: [
      ['Gullrace', 'Fiddles, very fast', '13:00', '14:00'],
      ['Cast-off disco', 'Bring a record', '16:00', '17:30'],
      ['Kittiwake Sound', 'Nine people and a wall of speakers', '20:30', '23:00'],
    ],
    'Net Loft': [
      ['Net mending', 'With Del. Nets provided', '11:00', '13:00'],
      ['Marrow & Pine', 'Two voices', '15:00', '16:30'],
      ['Open mic', 'Ten minutes each', '19:00', '20:30'],
    ],
    Chapel: [
      ['Salt Choir', 'Anybody can join, at half past nine', '10:00', '11:30'],
      ['Silent hour', 'Doors shut, lie down', '14:00', '15:00'],
      ['The Ferry Daughters', 'Four sisters, one harmonium', '18:00', '19:30'],
    ],
  },
  {
    Slipway: [
      ['Cold Kelp Ceilidh', 'Steps called, shoes off', '14:00', '16:30'],
      ['Last Walk Home', 'Everybody, across the sand', '17:00', '18:00'],
    ],
    'Net Loft': [['Nan Achterberg', 'Piano, and a long story', '12:00', '13:30']],
    Chapel: [['Ishaan Roy Trio', 'Bass, tabla, rain', '10:30', '12:00']],
  },
];
LINEUP.forEach((stages, day) =>
  Object.entries(stages).forEach(([stage, sets]) =>
    sets.forEach(([title, who, start, end]) => add('ProgrammeItem', { title, who, stage, date: on(day), start, end })),
  ),
);

// ---- the crew

const shift = (title: string, day: number, start: string, end: string, places: number, people: Person[]) =>
  involve(add('Shift', { title, date: on(day), start, end, places }), people, 'on-it');
shift('Causeway marshals', 0, '07:30', '12:00', 4, ['del', 'nell']);
shift('Kitchen tent', 0, '16:00', '21:00', 5, ['ana', 'kofi', 'rory']);
shift('Stage hands', 0, '13:00', '23:00', 3, ['kofi']);
shift('Causeway marshals', 1, '20:30', '23:30', 4, ['del', 'sunniva', 'nell', 'ana']);
shift('First aid', 1, '10:00', '18:00', 2, ['rory']);
shift('Take it all down', 2, '18:00', '21:00', 12, ['kofi', 'ana', 'del', 'sunniva']);

// ---- words

const words = (kind: string, title: string, textContent: string) =>
  add('CollectionBlock', { kind, mode: 'document', title, textContent }, { by: 'nell' });
words(
  'step',
  'Come to the slipway',
  'Park at Skerry Farm and walk down. The marshals wear yellow and will wave you on.',
);
words('step', 'Cross while the sand is dry', 'It is a mile and takes half an hour. Wellies if it has rained.');
words(
  'step',
  'Stay until it dries again',
  'Once the water is over the road nobody comes or goes. That is the good part.',
);
words(
  'question',
  'What if I miss the crossing?',
  'Wait for the next one. Skerry Farm does breakfast, and it is never more than nine hours.',
);
words('question', 'Can I drive over?', 'Only the crew van does, and only once. Bring what you can carry.');
words(
  'question',
  'Is there a way off in an emergency?',
  'Yes. The lifeboat is ten minutes away at any state of the tide.',
);
