/**
 * Coasys calm, with a space as it looks a few weeks in: a dozen cards of three kinds (topics,
 * questions, action items) tied together by what each is `about`, a few of them placed on the canvas
 * and the rest left for the layout, one suggestion a call has read out and nobody has kept yet, two
 * people besides the viewer, and a call whose words a card quotes.
 *
 * `?fixture=coasys-calm`. Built on the cartridge's own sample rather than copied from it, so it
 * follows the cartridge's record types and flows as they change. Times are counted back from when the
 * preview opens.
 */
import type { Fixture, FixtureAgent, FixtureRecord, FixtureRun } from '@we/template-fixtures';

const ROOT = 'coasys-root';
const CANVAS = 'coasys-canvas';

const PEOPLE: FixtureAgent[] = [
  { did: 'did:agent:calm-mara', firstName: 'Mara', handle: 'mara' },
  { did: 'did:agent:calm-devon', firstName: 'Devon', handle: 'devon' },
];
const [mara, devon] = PEOPLE.map((person) => person.did);

/** The id of the fixture's own space (`datasetIdFor`): the October pilot. */
const PILOT = 'preview-coasys-calm';

/**
 * The other spaces the person holds, and which are inside which (`holds`): Riverside is inside Coasys
 * and Melbourne makers; the Garden group inside Riverside and Regen network; the October pilot (the
 * space the preview opens on) inside Riverside, and the Workshop team inside it. No space is the root.
 */
const OTHER_SPACES: NonNullable<Fixture['otherSpaces']> = [
  { id: 'coasys', name: 'Coasys', description: 'The team and what it makes', holds: ['riverside'] },
  { id: 'holochain', name: 'Holochain community', description: 'Builders on Holochain' },
  { id: 'melbourne', name: 'Melbourne makers', description: 'A makers meetup', holds: ['riverside'] },
  {
    id: 'riverside',
    name: 'Riverside community',
    description: 'Neighbours around the river',
    holds: ['garden', PILOT],
  },
  { id: 'regen', name: 'Regen network', description: 'Regenerative projects', holds: ['garden'] },
  { id: 'garden', name: 'Garden group', description: 'Beds, seeds and a shed' },
  { id: 'workshop', name: 'Workshop team', description: 'Running the pilot workshop' },
];

/** A topic: `[id, title, summary, state]`. */
const TOPICS: [string, string, string, string][] = [
  ['venue', 'Venue for the pilot day', 'Riverside hall on the 14th, pending the AV quote.', 'resonant'],
  ['access', 'Accessibility at Riverside', 'Step-free access from the car park, to be confirmed.', 'raised'],
  ['catering', 'Catering numbers', 'Somewhere between twelve and twenty; waiting on RSVPs.', 'discussing'],
  ['invites', 'Invite list', 'Six from Riverside, four of us, two spare seats.', 'resonant'],
];

/** A question: `[id, text, who asked, the topic it is about]`. */
const QUESTIONS: [string, string, string, string][] = [
  ['halfterm', 'Is the 14th too close to half-term?', 'Mara', 'venue'],
  ['lift', 'Is there a lift to the upper room?', 'Devon', 'access'],
  ['vegan', 'How many need vegan meals?', 'Mara', 'catering'],
];

/** An action item: `[id, title, owner (none, 'me' or a name), state, the topic it is about]`. */
const ACTIONS: [string, string, string, string, string][] = [
  ['hall', 'Book Riverside hall', 'Devon', 'committed', 'venue'],
  ['av', 'Chase the AV quote', 'Jo', 'identified', 'venue'],
  ['ramp', 'Confirm step-free access', 'Jo', 'committed', 'access'],
  ['form', 'Dietary needs form', '', 'identified', 'catering'],
  ['email', 'Invite email copy', 'Mara', 'done', 'invites'],
];

/** Where a few cards have been put, so the rest are laid out around them: `[id, x, y]`. */
const PLACED: [string, number, number][] = [
  ['topic-venue', 0, 0],
  ['topic-access', 760, 20],
  ['action-hall', -420, 300],
];

const entityOf = (id: string) =>
  id.startsWith('topic-') ? 'DiscussionTopic' : id.startsWith('question-') ? 'Question' : 'ActionItem';

export function calmFixture(base: Fixture, me: string): Fixture {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const call = 'calm-call-standup';
  const suggested = 'topic-signage';
  const ids = [
    ...TOPICS.map(([id]) => `topic-${id}`),
    ...QUESTIONS.map(([id]) => `question-${id}`),
    ...ACTIONS.map(([id]) => `action-${id}`),
  ];

  const topics: FixtureRecord[] = TOPICS.map(([id, title, summary]) => ({
    entity: 'DiscussionTopic',
    id: `topic-${id}`,
    fields: { title, summary, clarity: 'medium' },
    author: mara,
    createdAt: ago(30),
  }));
  const questions: FixtureRecord[] = QUESTIONS.map(([id, text, askedBy, topic]) => ({
    entity: 'Question',
    id: `question-${id}`,
    fields: { text, askedBy },
    relations: { about: `topic-${topic}` },
    author: askedBy === 'Mara' ? mara : devon,
    createdAt: ago(28),
  }));
  const actions: FixtureRecord[] = ACTIONS.map(([id, title, owner, , topic]) => ({
    entity: 'ActionItem',
    id: `action-${id}`,
    fields: { title, ...(owner ? { owner } : {}) },
    relations: { about: `topic-${topic}` },
    author: owner === 'Devon' ? devon : mara,
    createdAt: ago(26),
  }));

  // What a call's reading found: the venue topic and the hall booking came out of it, and the
  // signage topic is still a suggestion, waiting on Keep or Skip.
  const standup: FixtureRecord = {
    entity: 'CollectionBlock',
    id: call,
    fields: { kind: 'call', mode: 'feed', title: 'Standup' },
    relations: { extracted: ['topic-venue', 'action-hall', 'action-av', suggested], participants: [mara, devon, me] },
    author: mara,
    createdAt: ago(2),
  };
  const proposed: FixtureRecord = {
    entity: 'DiscussionTopic',
    id: suggested,
    fields: { title: 'Signage at the venue', summary: 'People got lost at the side entrance last time.' },
    author: me,
    createdAt: ago(0.3),
  };

  // What people said under the venue topic.
  const replies: FixtureRecord[] = [
    ['calm-reply-0', mara, 'Riverside can lend a projector, if that helps.', 3],
    ['calm-reply-1', devon, 'Handheld mics, not lapel ones — the hall echoes.', 2],
  ].map(([id, author, text, hours]) => ({
    entity: 'CollectionBlock',
    id: id as string,
    fields: { kind: 'reply', mode: 'document', textContent: text as string },
    author: author as string,
    createdAt: ago(hours as number),
  }));
  const talked = replies.map((reply) => reply.id);

  const added: FixtureRecord[] = [
    ...topics,
    ...questions,
    ...actions,
    standup,
    proposed,
    ...replies,
    ...PLACED.map(([id, x, y], i): FixtureRecord => ({
      entity: 'Placement',
      id: `calm-pl-${id}`,
      fields: { nodeType: entityOf(id), x, y, width: id.startsWith('topic-') ? 260 : 200, height: 150, rank: i + 1 },
      relations: { node: id },
    })),
    { entity: 'RoleGrant', id: 'calm-grant-admin-me', fields: { role: 'admin', agent: me }, author: mara },
  ];
  for (const record of added)
    if (record.id === 'topic-venue') record.relations = { ...record.relations, responses: talked, thread: talked };

  // The base sample's own cards give way to these.
  const baseCards = ['card-brief', 'card-pilot', 'card-venue', 'card-invites'];
  const records = (base.records ?? [])
    .filter(
      (record) =>
        !baseCards.includes(record.id) &&
        !(record.entity === 'Placement' && baseCards.includes(String(record.relations?.node))) &&
        !(record.entity === 'Relationship' && baseCards.includes(String(record.relations?.source))) &&
        !/^sig-(brief|pilot)-/.test(record.id),
    )
    .map((record) =>
      record.id === CANVAS
        ? { ...record, relations: { ...record.relations, children: PLACED.map(([id]) => `calm-pl-${id}`) } }
        : record.id === ROOT
          ? {
              ...record,
              relations: {
                ...record.relations,
                children: [
                  ...((record.relations?.children as string[] | undefined) ?? []).filter(
                    (id) => !baseCards.includes(id),
                  ),
                  ...ids,
                  suggested,
                  call,
                ],
              },
            }
          : record,
    );

  const runs: FixtureRun[] = [
    ...(base.runs ?? []),
    ...TOPICS.map(([id, , , state]) => ({ workflow: 'ConversationTopic', record: `topic-${id}`, at: state })),
    ...ACTIONS.map(([id, , , state]) => ({ workflow: 'Delivery', record: `action-${id}`, at: state })),
  ];

  return {
    ...base,
    route: '/space/preview-coasys-calm',
    space: {
      ...base.space,
      name: 'October pilot',
      description: 'Planning the October pilot with the Riverside team',
      enabledModules: ['call', 'transcribe', 'graph', 'live'],
      holds: ['workshop'],
      bundles: ['coasys-calm'],
      typeStyles: { ...base.space.typeStyles, DiscussionTopic: 'teal', Question: 'purple', ActionItem: 'orange' },
    },
    otherSpaces: OTHER_SPACES,
    agents: PEOPLE,
    modules: [...new Set([...(base.modules ?? []), 'live'])],
    presence: [{ did: mara, path: '/space/preview-coasys-calm' }],
    records: [...records, ...added],
    runs,
    proposals: [suggested],
  };
}
