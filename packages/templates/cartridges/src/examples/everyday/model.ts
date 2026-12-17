/**
 * What Everyday is made of: WE's own kinds wherever WE has one, and a small shape where it has none.
 *
 * | What a community calls it | As WE holds it |
 * | --- | --- |
 * | A job | a `TaskBlock`: what, by when, who has it, how far it has got |
 * | Something happening | an `EventBlock`, with an `Involvement` of kind `going` per person coming |
 * | A day something could be | a `DateOption`, with an `Involvement` of kind `can-come` per person who can |
 * | Something suggested, and who wants it | `Idea`, with an `Involvement` of kind `wants` per vote |
 * | Something to bring | `ThingToBring`, with an `Involvement` of kind `bringing` |
 * | Something recommended | `Recommendation`, with a `Review` per person: stars, and why |
 * | Something a member made | `Creation`, with a photo |
 * | Who is on a project, or a shift | an `Involvement` of kind `on-it` |
 * | A thank-you, a question, a step | a `CollectionBlock` of that kind |
 * | A project | `Project`, its jobs its `tasks`, so how far along it is is counted and never typed |
 * | A turn on the rota | `Turn`, of one `Chore`, on one day |
 * | A shift | `Shift`, saying how many people it needs |
 * | Something put forward | `Proposal`, with a `Stance` per person |
 * | Something to borrow | `Lendable`, lent by whoever added it |
 * | A room and its bookings | `Room` and `Booking` |
 * | A slot in a programme | `ProgrammeItem` |
 * | A lesson, and who has done it | `Lesson` and a `Completion` per person |
 * | Money or anything else being raised | `Target` |
 *
 * A `Stance` is a record of its own rather than a workflow's approval because it has three answers
 * and a reason, and a person may change theirs. A community that wants the backend to hold the rule
 * moves the `Proposal` through a workflow as well.
 *
 * The sample is a village hall run by the people who use it. Its dates are written from the day it
 * is opened (see `withSampleDates`).
 */
import type { FixtureAgent, FixtureRecord } from '@we/template-fixtures';

import { shape } from '../../cartridge.ts';
import { portrait } from '../hollyhock/art.ts';

const text = { type: 'string' };
const title = { type: 'string', required: true };
const long = { type: 'string', control: 'textarea' };
const day = { type: 'string', control: 'date' };
const one = (target: string) => ({ target, cardinality: 'one' as const });

export const shapes = [
  shape('Project', {
    icon: 'kanban',
    description: 'A piece of work with an end, made of jobs.',
    hint: 'Something the community has set out to do that takes more than one job: what it is, which part of the community it belongs to, and when it should be done.',
    title: 'title',
    summary: 'area',
    extractable: true,
    properties: {
      title,
      area: text,
      status: { type: 'string', options: ['planned', 'active', 'done'], default: 'active' },
      dueDate: day,
      summary: long,
    },
    relations: { tasks: { target: 'TaskBlock', cardinality: 'many' } },
  }),
  shape('Chore', {
    icon: 'broom',
    description: 'A job that comes round again, which people take turns at.',
    title: 'title',
    properties: {
      title,
      icon: { type: 'string', control: 'icon', default: 'broom' },
      weekdays: {
        type: 'json',
        interpretationHint: 'The weekdays it falls on as a list of numbers, 0 Sunday to 6 Saturday: [1, 4].',
      },
    },
  }),
  shape('Turn', {
    icon: 'arrows-clockwise',
    description: 'One person’s turn at a chore, on one day.',
    title: 'date',
    properties: { date: { ...day, required: true }, agent: text },
    relations: { chore: one('Chore') },
  }),
  shape('Shift', {
    icon: 'clock-user',
    description: 'A stretch of time that needs a number of people.',
    title: 'title',
    extractable: true,
    properties: {
      title,
      date: { ...day, required: true },
      start: text,
      end: text,
      places: { type: 'number', required: true, default: 2 },
    },
  }),
  shape('Proposal', {
    icon: 'scales',
    description: 'Something put to everybody, to be agreed or set aside.',
    title: 'title',
    summary: 'details',
    extractable: true,
    properties: {
      title,
      details: long,
      status: { type: 'string', options: ['open', 'agreed', 'set aside'], default: 'open' },
      closes: day,
      decidedOn: day,
    },
  }),
  shape('Stance', {
    icon: 'hand-palm',
    description: 'Where one person stands on a proposal, and why.',
    title: 'stance',
    summary: 'reason',
    properties: {
      stance: { type: 'string', required: true, options: ['agree', 'stand aside', 'object'] },
      reason: long,
    },
    relations: { proposal: one('Proposal') },
  }),
  shape('Lendable', {
    label: 'Thing to lend',
    icon: 'handshake',
    description: 'Something a member lends out, and who has it now.',
    title: 'title',
    extractable: true,
    properties: {
      title,
      icon: { type: 'string', control: 'icon', default: 'package' },
      details: long,
      borrower: text,
      dueBack: day,
    },
    relations: { photo: one('ImageBlock') },
  }),
  shape('DateOption', {
    label: 'Possible day',
    icon: 'calendar-plus',
    description: 'A day something could happen, for people to say whether they can make it.',
    title: 'what',
    properties: { what: title, date: { ...day, required: true }, time: text },
  }),
  shape('Creation', {
    label: 'Something made',
    icon: 'images-square',
    description: 'Something a member made, to show the others.',
    title: 'title',
    summary: 'about',
    properties: { title, about: long },
    relations: { photo: one('ImageBlock') },
  }),
  shape('Idea', {
    icon: 'lightbulb',
    description: 'Something suggested, for everybody to say whether they want it.',
    title: 'title',
    summary: 'details',
    extractable: true,
    properties: { title, details: long },
  }),
  shape('ThingToBring', {
    label: 'Thing to bring',
    icon: 'cooking-pot',
    description: 'Something needed, for somebody to say they will bring it.',
    title: 'title',
    properties: { title, group: text, places: { type: 'number', default: 1 } },
  }),
  shape('Recommendation', {
    icon: 'star',
    description: 'Something a member thinks the others would like.',
    title: 'title',
    summary: 'kind',
    properties: { title, kind: text },
    relations: { photo: one('ImageBlock') },
  }),
  shape('Review', {
    icon: 'star-half',
    description: 'What one person thought of something recommended: stars out of five, and why.',
    title: 'words',
    properties: { stars: { type: 'number', required: true, default: 5 }, words: long },
    relations: { of: one('Recommendation') },
  }),
  shape('Room', {
    icon: 'door-open',
    description: 'A place that can be booked.',
    title: 'title',
    properties: { title },
  }),
  shape('Booking', {
    icon: 'calendar-check',
    description: 'A room, taken for part of a day.',
    title: 'title',
    extractable: true,
    properties: { title, date: { ...day, required: true }, start: text, end: text },
    relations: { room: one('Room') },
  }),
  shape('ProgrammeItem', {
    label: 'Programme item',
    icon: 'microphone-stage',
    description: 'Something on at a stage, between two times.',
    title: 'title',
    summary: 'who',
    extractable: true,
    properties: { title, who: text, stage: { ...text, required: true }, date: day, start: title, end: title },
  }),
  shape('Lesson', {
    icon: 'chalkboard-teacher',
    description: 'One step of a course, in order.',
    title: 'title',
    summary: 'summary',
    properties: { title, summary: text, position: { type: 'number', default: 0 } },
  }),
  shape('Completion', {
    icon: 'seal-check',
    description: 'Somebody has finished a lesson.',
    title: 'finishedOn',
    properties: { finishedOn: day },
    relations: { lesson: one('Lesson') },
  }),
  shape('Target', {
    icon: 'target',
    description: 'An amount being worked towards, and how much there is so far.',
    title: 'title',
    properties: {
      title,
      unit: { ...text, default: '£' },
      raised: { type: 'number', default: 0 },
      goal: { type: 'number', required: true, default: 100 },
    },
  }),
];

// ------------------------------------------------------------------------------------- people

const PEOPLE = {
  iris: ['Iris', 'Okafor', 'Kitchen, and the cat'],
  tom: ['Tom', 'Hale', 'Building and keys'],
  rosa: ['Rosa', 'Lindqvist', 'Kitchen and suppers'],
  dev: ['Dev', 'Patel', 'Roof, gutters, anything with a ladder'],
  maya: ['Maya', 'Cohen', 'New people, start here'],
  joe: ['Joe', 'Brandt', 'Workshop and repairs'],
  lena: ['Lena', 'Fischer', 'Accounts and soup'],
  sam: ['Sam', 'Adeyemi', 'Music and the yard'],
} as const;
type Person = keyof typeof PEOPLE;
const everybody = Object.keys(PEOPLE) as Person[];

const did = (person: Person) => (person === 'iris' ? 'did:preview:me' : `did:everyday:${person}`);

export const agents: FixtureAgent[] = everybody.map((id) => {
  const [firstName, lastName, bio] = PEOPLE[id];
  return {
    did: did(id),
    firstName,
    lastName,
    handle: id,
    bio,
    avatar: portrait(id, `${firstName} ${lastName}`),
  };
});

// ------------------------------------------------------------------------------------- records

const records: FixtureRecord[] = [];
const counts: Record<string, number> = {};
/** Adds a record and answers its id, which the rest of the sample names it by. */
function add(
  entity: string,
  fields: Record<string, unknown>,
  more: { by?: Person; at?: string; relations?: Record<string, string | string[]> } = {},
): string {
  counts[entity] = (counts[entity] ?? 0) + 1;
  const id = `everyday-${entity.toLowerCase()}-${counts[entity]}`;
  records.push({
    entity,
    id,
    fields,
    author: did(more.by ?? 'rosa'),
    createdAt: more.at ?? `@today-20T09:${String(counts[entity] % 60).padStart(2, '0')}`,
    ...(more.relations ? { relations: more.relations } : {}),
  });
  return id;
}
const involve = (node: string, people: Person[], kind: string) =>
  people.forEach((who) => add('Involvement', { agent: did(who), kind }, { by: who, relations: { node } }));

add('InvolvementType', {
  name: 'Going',
  slug: 'going',
  semantic: 'committed',
  reflexive: true,
  icon: 'check-circle',
  appliesTo: ['EventBlock'],
});
add('InvolvementType', {
  name: 'Can make it',
  slug: 'can-come',
  semantic: 'interested',
  reflexive: true,
  icon: 'calendar-check',
  appliesTo: ['DateOption'],
});
add('InvolvementType', {
  name: 'Wants this',
  slug: 'wants',
  semantic: 'interested',
  reflexive: true,
  icon: 'caret-up',
  appliesTo: ['Idea'],
});
add('InvolvementType', {
  name: 'Bringing',
  slug: 'bringing',
  semantic: 'committed',
  reflexive: true,
  icon: 'cooking-pot',
  appliesTo: ['ThingToBring'],
});
add('InvolvementType', {
  name: 'On it',
  slug: 'on-it',
  semantic: 'responsible',
  reflexive: false,
  icon: 'user-check',
  appliesTo: ['Project', 'Shift', 'TaskBlock'],
});

// ---- jobs and projects

type Job = [title: string, status: 'todo' | 'doing' | 'done', who: Person, due?: string];
const job = ([name, status, who, due]: Job) =>
  add('TaskBlock', { title: name, status, assignee: did(who), ...(due ? { dueDate: due } : {}) }, { by: who });
const jobs = (done: number, of: number, what: string, who: Person) =>
  Array.from({ length: of }, (_, i) => job([`${what}, part ${i + 1}`, i < done ? 'done' : 'todo', who, '@today+40']));

const project = (name: string, area: string, people: Person[], status: string, dueDate: string, tasks: string[]) =>
  involve(add('Project', { title: name, area, status, dueDate }, { relations: { tasks } }), people, 'on-it');

project('Mend the roof', 'Building', ['tom', 'dev'], 'active', '@today-6', [
  job(['Ring the roofer about the gutter', 'todo', 'iris', '@today-1']),
  job(['Price up new slates', 'doing', 'dev', '@today+1']),
  ...jobs(7, 10, 'Slates', 'tom'),
]);
project('Winter programme', 'Events', ['rosa', 'maya', 'lena'], 'active', '@today+3', [
  job(['Draw the table plan', 'todo', 'maya', '@today+2']),
  job(['Post the supper menu', 'done', 'iris', '@today']),
  ...jobs(8, 8, 'Programme', 'rosa'),
]);
project('New kitchen rota', 'Kitchen', ['sam'], 'active', '@today+17', [
  job(['Order flour for Saturday', 'todo', 'iris', '@today']),
  job(['Put the trestles back', 'todo', 'iris', '@today+4']),
  ...jobs(2, 3, 'Rota', 'sam'),
]);
project('Tool library catalogue', 'Workshop', ['joe', 'iris'], 'active', '@today+45', [
  job(['Label the drill bits', 'doing', 'joe', '@today+5']),
  ...jobs(14, 19, 'Catalogue', 'joe'),
]);
project('Spring open day', 'Events', ['rosa'], 'planned', '@today+94', jobs(0, 8, 'Open day', 'rosa'));
project('Insurance renewal', 'Office', ['lena'], 'done', '@today-16', [
  job(['Read the meter', 'done', 'lena', '@today-1']),
  ...jobs(3, 3, 'Renewal', 'lena'),
]);

// ---- things happening

const event = (name: string, about: string, start: string, end: string, going: Person[]) =>
  involve(add('EventBlock', { title: name, description: about, startDate: start, endDate: end }), going, 'going');

event(
  'Winter supper and swap',
  'In the long hall. Bring a dish, and something you no longer need.',
  '@today+2T18:00',
  '@today+2T22:00',
  ['rosa', 'dev', 'maya', 'joe'],
);
event('Repair café', 'In the workshop', '@today+3T10:00', '@today+3T13:00', ['tom', 'joe']);
event('Carols in the yard', 'Outside, wrap up', '@today+6T17:30', '@today+6T19:00', ['lena', 'sam', 'iris']);
event('Yoga', 'In the long hall', '@monday+1T19:00', '@monday+1T20:00', ['maya']);
event('Choir', 'In the long hall', '@monday+3T18:30', '@monday+3T20:00', ['sam', 'rosa']);

const possible = (what: string, date: string, time: string, can: Person[]) =>
  involve(add('DateOption', { what, date, time }), can, 'can-come');
possible('Planning the open day', '@today+8', '19:00', ['iris', 'rosa', 'tom']);
possible('Planning the open day', '@today+10', '19:00', ['iris', 'rosa', 'tom', 'maya', 'lena', 'sam']);
possible('Planning the open day', '@today+13', '10:30', ['dev', 'joe', 'maya', 'lena']);

// ---- the rota: `.` nobody needed, `?` nobody yet

const ROTA: Array<[string, string, string]> = [
  ['Bins out', 'trash', '. tom . . dev . .'],
  ['Open up', 'key', 'iris iris sam rosa rosa lena ?'],
  ['Lock up', 'lock-key', 'joe ? sam maya dev lena tom'],
  ['Feed the cat', 'cat', 'maya maya maya maya maya joe joe'],
];
for (const [name, icon, week] of ROTA) {
  const days = week.split(' ');
  const chore = add('Chore', {
    title: name,
    icon,
    // The week is written from Monday; a weekday counts from Sunday.
    weekdays: days.flatMap((who, i) => (who === '.' ? [] : [(i + 1) % 7])),
  });
  days.forEach((who, i) => {
    if (who !== '.' && who !== '?')
      add('Turn', { date: `@monday+${i}`, agent: did(who as Person) }, { relations: { chore } });
  });
}

const shift = (name: string, start: string, end: string, places: number, people: Person[]) =>
  involve(add('Shift', { title: name, date: '@today+2', start, end, places }), people, 'on-it');
shift('Set up', '15:00', '18:00', 4, ['tom', 'dev', 'sam']);
shift('Kitchen', '16:00', '21:00', 4, ['rosa', 'lena']);
shift('Clear away', '21:00', '23:00', 3, ['joe', 'maya', 'iris']);

// ---- decisions

type Stances = { agree?: Person[]; aside?: Person[]; object?: Person[]; why?: string };
function propose(fields: Record<string, unknown>, stances: Stances, at: string) {
  const proposal = add('Proposal', fields, { by: 'maya', at });
  const say = (people: Person[] = [], stance: string, reason?: string) =>
    people.forEach((who) =>
      add('Stance', { stance, ...(reason ? { reason } : {}) }, { by: who, relations: { proposal } }),
    );
  say(stances.agree, 'agree');
  say(stances.aside, 'stand aside');
  say(stances.object, 'object', stances.why);
}
propose(
  {
    title: 'Keep the hall open on Monday nights',
    details: 'Three groups have asked for Mondays. It costs about £18 in heating and needs two people to lock up.',
    status: 'open',
    closes: '@today+3',
  },
  {
    agree: ['iris', 'maya', 'rosa', 'sam'],
    aside: ['lena'],
    object: ['joe'],
    why: 'We struggle to find two people to lock up as it is. Can we solve that first?',
  },
  '@today-2T10:00',
);
const decided = (name: string, status: string, on: string, stances: Stances) =>
  propose({ title: name, status, decidedOn: on, closes: on }, stances, '@today-60T10:00');
decided('Join the tool library network', 'agreed', '@today-8', {
  agree: ['iris', 'tom', 'rosa', 'dev', 'maya', 'joe'],
  aside: ['lena'],
});
decided('Charge for the big oven', 'set aside', '@today-19', {
  agree: ['lena', 'joe'],
  object: ['rosa', 'maya', 'sam'],
  why: 'People who bake for everyone should not pay to.',
});
decided('Open every second Sunday', 'agreed', '@today-33', { agree: everybody });
decided('Keep the cat', 'agreed', '@today-45', { agree: everybody });

// ---- things to lend, and rooms

const lend = (name: string, icon: string, by: Person, borrower?: Person, dueBack?: string) =>
  add('Lendable', { title: name, icon, ...(borrower ? { borrower: did(borrower), dueBack } : {}) }, { by });
lend('Hammer drill', 'hammer', 'joe');
lend('Six-metre ladder', 'ladder', 'tom', 'dev', '@today+3');
lend('Sewing machine', 'needle', 'maya');
lend('Four-person tent', 'tent', 'sam');
lend('Projector', 'projector-screen', 'iris', 'lena', '@today-1');
lend('Cake tins', 'cake', 'rosa');
lend('Bike trailer', 'bicycle', 'lena', 'maya', '@today+1');
lend('Carpet cleaner', 'broom', 'dev');

const BOOKINGS: Record<string, Array<[string, number, string, string]>> = {
  'Long hall': [
    ['Yoga', 1, '19:00', '20:00'],
    ['Choir', 3, '18:30', '20:00'],
    ['Winter supper', 5, '18:00', '22:00'],
  ],
  Workshop: [
    ['Guitar repair', 2, '14:00', '16:00'],
    ['Repair café', 6, '10:00', '13:00'],
  ],
  Kitchen: [
    ['Soup club', 0, '11:00', '13:00'],
    ['Bread', 4, '09:00', '12:00'],
    ['Jam', 4, '14:00', '17:00'],
    ['Supper prep', 5, '14:00', '18:00'],
  ],
};
for (const [name, bookings] of Object.entries(BOOKINGS)) {
  const room = add('Room', { title: name });
  for (const [what, weekday, start, end] of bookings)
    add('Booking', { title: what, date: `@monday+${weekday}`, start, end }, { relations: { room } });
}

// ---- ideas to vote on, things to bring, and what members recommend

const idea = (name: string, details: string, by: Person, wanted: Person[]) =>
  involve(add('Idea', { title: name, details }, { by }), wanted, 'wants');
idea('A pizza oven in the yard', 'Clay, built over two weekends. Joe has done it before.', 'joe', [
  'joe',
  'rosa',
  'sam',
  'maya',
  'iris',
]);
idea('Film night, once a month', 'We have the projector. Somebody would choose.', 'iris', ['iris', 'lena', 'sam']);
idea('A proper bike shed', 'Six bikes on the railings is two too many.', 'lena', ['lena', 'maya', 'dev', 'tom']);
idea('Swap shelf by the door', '', 'maya', ['rosa']);

const bring = (name: string, group: string, places: number, people: Person[]) =>
  involve(add('ThingToBring', { title: name, group, places }), people, 'bringing');
bring('Something hot', 'To eat', 3, ['rosa', 'dev']);
bring('Bread', 'To eat', 1, ['iris']);
bring('Pudding', 'To eat', 2, []);
bring('Trestle tables', 'To set up', 1, ['tom']);
bring('Extension leads', 'To set up', 1, []);
bring('A lamp for the yard', 'To set up', 1, ['joe']);

const recommend = (name: string, kind: string, by: Person, reviews: Array<[Person, number, string?]>) => {
  const of = add('Recommendation', { title: name, kind }, { by });
  for (const [who, stars, why] of reviews)
    add('Review', { stars, ...(why ? { words: why } : {}) }, { by: who, relations: { of } });
};
recommend('Marsh Lane Timber', 'Supplier', 'joe', [
  ['joe', 5, 'Will cut to length and not laugh at your drawing.'],
  ['tom', 5],
  ['dev', 4, 'Shut on Wednesdays, which I learned on a Wednesday.'],
]);
recommend('The Bread Book', 'Book', 'rosa', [
  ['rosa', 5, 'The starter chapter is the only one you need.'],
  ['iris', 4],
]);
recommend('The long way to Alder Weir', 'Walk', 'maya', [
  ['maya', 4, 'Two hours, one stile, a very good bench.'],
  ['sam', 3],
]);

// ---- a programme and a course

const PROGRAMME: Array<[string, string, string, string, string]> = [
  ['Opening song', 'The hall choir', 'Long hall', '12:00', '13:00'],
  ['How the roof stays up', 'Tom Hale', 'Long hall', '13:30', '15:00'],
  ['Songs to finish', 'Rosa and the band', 'Long hall', '15:30', '17:00'],
  ['Mend your own lamp', 'Joe Brandt', 'Workshop', '13:00', '15:00'],
  ['Sharpen anything', 'Dev Patel', 'Workshop', '15:30', '16:30'],
  ['Big shared lunch', 'Everyone', 'Yard', '12:30', '14:30'],
];
for (const [name, who, stage, start, end] of PROGRAMME)
  add('ProgrammeItem', { title: name, who, stage, date: '@today+94', start, end });
add('ProgrammeItem', {
  title: 'Slow breakfast',
  who: 'Lena',
  stage: 'Yard',
  date: '@today+95',
  start: '09:00',
  end: '11:00',
});
add('ProgrammeItem', {
  title: 'Tidy and goodbyes',
  who: 'All of us',
  stage: 'Long hall',
  date: '@today+95',
  start: '11:00',
  end: '12:30',
});

const lessons = [
  ['Flour and water', 'What gluten does, and a first flatbread'],
  ['The starter', 'Make one, name one, keep it alive'],
  ['Shaping', 'Rounds, batons and the tin'],
  ['The long prove', 'Slow dough for busy people'],
  ['Crust and steam', 'A roasting tray is a steam oven'],
  ['Bake for thirty', 'Supper is in your hands'],
].map(([name, summary], i) => add('Lesson', { title: name, summary, position: i + 1 }));
const finished: Array<[Person, number]> = [
  ['iris', 2],
  ['sam', 4],
  ['maya', 3],
  ['joe', 1],
];
for (const [who, many] of finished)
  for (const lesson of lessons.slice(0, many))
    add('Completion', { finishedOn: '@today-7' }, { by: who, relations: { lesson } });

// ---- words

const words = (kind: string, name: string, body: string, by: Person = 'rosa', at?: string) =>
  add('CollectionBlock', { kind, mode: 'document', title: name, textContent: body }, { by, at });
words('thanks', 'Dev', 'for fixing the boiler on a Sunday, in the dark.', 'tom');
words('thanks', 'Lena', 'for the soup. All of the soup.', 'maya');
words('step', 'Come to something', 'Any event on the calendar is open. Nobody will ask what you do.');
words('step', 'Take a small job', 'One evening a month keeps the lights on. Pick it yourself from the rota.');
words('step', 'Have your say', 'After your first job you can put things forward and object to them.');
words('question', 'Does it cost anything?', 'Pay what you can, from £3 a month. Nobody is turned away.');
words('question', 'Can I bring children?', 'Yes, everywhere but the workshop while the machines are on.');
words('question', 'Who has the keys?', 'Whoever is on the rota to open up that day.');
const showed = (name: string, by: Person) => add('Creation', { title: name }, { by });
showed('Oak stool', 'sam');
showed('Quilt for the snug', 'maya');
showed('Lamp, resurrected', 'joe');
showed('Forty jars of chutney', 'rosa');

words('notice', '', 'The side door sticks in the wet. Lift, then push.', 'tom', '@today-9T18:40');
words('notice', '', 'Somebody left a very good umbrella. It is on the hook by the stairs.', 'lena', '@today-4T21:15');
words('notice', '', 'New tea towels. Please let them live in the kitchen.', 'iris', '@today-1T11:05');

add('Target', { title: 'raised for the roof', unit: '£', raised: 1240, goal: 2000 });

export { records };
