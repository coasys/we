/**
 * What Larch House is made of: the Everyday kit's proposals, chores and targets, one kind of its own,
 * and the way the house decides.
 *
 * A `Flat` is a front door with somebody behind it, which is what makes a decision visible: the house
 * has a window for each, lit by how its resident answered. Where a proposal stands, and who is for it
 * or against, is the workflow's to say. Nothing here writes a status that a vote should have moved.
 */
import type { BundleWorkflow } from '@we/schema-shared';
import type { FixtureAgent, FixtureRecord, FixtureRun } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';
import { shapes as kit } from '../everyday/model.ts';
import { portrait } from '../hollyhock/art.ts';

const text = { type: 'string' };

export const shapes = [
  ...kit.filter(({ name }) => ['Proposal', 'Chore', 'Turn', 'Target'].includes(name)),
  shape('Flat', {
    icon: 'door',
    description: 'One front door in the house, and who lives behind it.',
    title: 'people',
    properties: {
      number: { type: 'number', required: true, default: 1 },
      people: text,
      resident: { ...text, interpretationHint: 'The member who answers for the flat, by their id.' },
    },
  }),
];

// --------------------------------------------------------------------------------- how it decides

export const FLOW = 'HouseDecision';
export const FOR_IT = 7;
export const REPLIES = 2;

export const houseDecision: BundleWorkflow = {
  name: FLOW,
  entities: ['Proposal'],
  hint: 'Something is talked over first, then put to the whole house. It is settled once seven are for it.',
  states: [
    { name: 'TalkedOver', hint: 'Raised, and open to anybody to talk about.' },
    {
      name: 'PutToTheHouse',
      hint: 'Everybody is asked for an answer.',
      requires: [
        {
          kind: 'evidence',
          entity: 'CollectionBlock',
          where: { kind: 'reply' },
          min: REPLIES,
          via: { relation: 'responses' },
        },
      ],
    },
    {
      name: 'Settled',
      hint: 'Agreed, and written in the book.',
      // A plain count, which every backend keeps. An objection holds the last yes on the page instead.
      requires: [{ kind: 'approvals', count: FOR_IT }],
    },
  ],
  transitions: [
    { from: 'TalkedOver', to: 'PutToTheHouse', name: 'Put it to the house' },
    { from: 'PutToTheHouse', to: 'TalkedOver', name: 'Talk it over again' },
    { from: 'PutToTheHouse', to: 'Settled', name: 'Agree' },
  ],
};

// --------------------------------------------------------------------------------- the house

/** Flat by flat from the ground up: who answers for it, and what is on the bell. */
const HOUSE = {
  dot: ['Dot', 'Hargreave', 'Dot', 'Ground floor, with the cat'],
  mo: ['Mo', 'Rahman', 'Mo', 'Paint, mostly'],
  ines: ['Ines', 'Carvalho', 'Ines', 'Minutes and meters'],
  wren: ['Wren', 'Ashby', 'Wren', 'Nights at the hospital'],
  cal: ['Cal', 'Doyle', 'Cal', 'Third year of a two-year course'],
  osagie: ['Faith', 'Osagie', 'The Osagies', 'Five of us, sorry about the scooters'],
  petra: ['Petra', 'Novak', 'Petra', 'Plumbing'],
  june: ['June', 'Whitcombe', 'June', 'Here since the start'],
  halima: ['Halima', 'Yusuf', 'Halima', 'Treasurer'],
  viktor: ['Viktor', 'Lund', 'Viktor', 'Bikes'],
  bea: ['Bea', 'Moreau', 'Bea & Al', 'Garden'],
  noor: ['Noor', 'Haddad', 'Noor', 'Top floor, best view'],
} as const;
type Person = keyof typeof HOUSE;
const everybody = Object.keys(HOUSE) as Person[];
const did = (who: Person) => (who === 'dot' ? 'did:preview:me' : `did:larch:${who}`);

export const agents: FixtureAgent[] = everybody.map((id) => {
  const [firstName, lastName, , bio] = HOUSE[id];
  const name = `${firstName} ${lastName}`;
  return { did: did(id), firstName, lastName, handle: id, bio, avatar: portrait(id, name) };
});

export const records: FixtureRecord[] = [];
export const runs: FixtureRun[] = [];
const counts: Record<string, number> = {};
function add(
  entity: string,
  fields: Record<string, unknown>,
  more: { by?: Person; at?: string; relations?: FixtureRecord['relations'] } = {},
): string {
  counts[entity] = (counts[entity] ?? 0) + 1;
  const id = `larch-${entity.toLowerCase()}-${counts[entity]}`;
  records.push({
    entity,
    id,
    fields,
    author: did(more.by ?? 'ines'),
    createdAt: more.at ?? `@today-30T09:${String(counts[entity] % 60).padStart(2, '0')}`,
    ...(more.relations ? { relations: more.relations } : {}),
  });
  return id;
}

everybody.forEach((who, i) => add('Flat', { number: i + 1, people: HOUSE[who][2], resident: did(who) }, { by: who }));

// ---- what the house is deciding, and has

type Said = [who: Person, words: string];
function raise(by: Person, title: string, details: string, days: number, said: Said[], settled?: string) {
  const responses = said.map(([who, words], i) =>
    add(
      'CollectionBlock',
      { kind: 'reply', mode: 'document', textContent: words },
      { by: who, at: `@today-${days}T1${i}:20` },
    ),
  );
  return add(
    'Proposal',
    { title, details, status: settled ? 'agreed' : 'open', ...(settled ? { decidedOn: settled } : {}) },
    { by, at: `@today-${days}T09:00`, relations: { responses } },
  );
}
type Votes = { for: Person[]; against?: Person[]; aside?: Person[] };
const put = (record: string, votes: Votes) =>
  runs.push({
    workflow: FLOW,
    record,
    at: 'PutToTheHouse',
    votes: {
      to: 'Settled',
      for: votes.for.map(did),
      against: (votes.against ?? []).map(did),
      aside: (votes.aside ?? []).map(did),
    },
  });

put(
  raise(
    'viktor',
    'Shall we let the basement room to the bike workshop?',
    '£120 a month, three evenings a week, a lock of their own on the side door. They would start in February, and either side can end it with a month’s notice.',
    9,
    [
      ['halima', 'That would cover the stair lights and the insurance.'],
      ['june', 'I will not stop it, but I would rather it stayed ours. I stand aside.'],
      ['wren', 'The side door is under my bedroom. I would be fine with it if they finish by nine.'],
    ],
  ),
  { for: ['noor', 'bea', 'halima', 'petra', 'osagie', 'ines'], against: ['wren'], aside: ['june'] },
);

raise('june', 'A cat flap in the garden door', 'So that nobody has to prop it open with the good bucket.', 6, [
  ['bea', 'Only if it locks at night. The foxes know us.'],
  ['petra', 'I have fitted two. An hour, and about thirty pounds.'],
  ['viktor', 'Whose cat?'],
  ['june', 'Everybody’s cat.'],
]);
raise('mo', 'Paint the stairwell', 'It has been the colour of tea since before any of us. I would like a yellow.', 2, [
  ['noor', 'Yes to yellow. No to the yellow you showed me.'],
]);

const settle = (by: Person, title: string, details: string, on: string, votes: Votes) =>
  put(raise(by, title, details, Number(/-(\d+)/.exec(on)![1]) + 9, [], on), votes);
const most = everybody.filter((who) => who !== 'cal' && who !== 'viktor');
settle('ines', 'Meet on the first Sunday, with soup', 'An hour, then we eat whatever there is.', '@today-160', {
  for: everybody,
});
settle('june', 'Guests for up to three weeks', 'Longer than that and we talk about it first.', '@today-96', {
  for: everybody,
});
settle(
  'halima',
  'Swap the gas boiler for heat pumps',
  'Paid from the repairs fund over two years. Petra and Viktor get the quotes.',
  '@today-45',
  { for: most, aside: ['cal', 'viktor'] },
);
settle(
  'wren',
  'Quiet after ten on weeknights',
  'The yard and the stairs, Sunday to Thursday. Parties by asking first.',
  '@today-14',
  { for: most, aside: ['cal'] },
);

// ---- chores: `.` nobody needed, `?` nobody yet

const CHORES: Array<[title: string, icon: string, week: string]> = [
  ['Bins out', 'trash', '. . . cal . . .'],
  ['Stairs, top to bottom', 'broom', '. . . . . petra .'],
  ['Read the meters', 'gauge', '. . . . ? . .'],
  ['Water the yard', 'plant', 'bea . june . bea . noor'],
];
for (const [title, icon, week] of CHORES) {
  const days = week.split(' ');
  const weekdays = days.flatMap((who, i) => (who === '.' ? [] : [(i + 1) % 7]));
  const chore = add('Chore', { title, icon, weekdays });
  for (const weeks of [0, 1])
    days.forEach((who, i) => {
      if (who !== '.' && who !== '?')
        add('Turn', { date: `@monday+${i + weeks * 7}`, agent: did(who as Person) }, { relations: { chore } });
    });
}

// ---- money, and thanks

add('Target', { title: 'in the repairs fund', unit: '£', raised: 1860, goal: 4200 }, { by: 'halima' });
const thank = (by: Person, who: string, why: string) =>
  add('CollectionBlock', { kind: 'thanks', mode: 'document', title: who, textContent: why }, { by });
thank('osagie', 'Petra', 'for the radiator, the other radiator, and the tap.');
thank('dot', 'Cal', 'for carrying everything up when the lift was out.');
