/**
 * Coasys Core, with a space as it looks a few weeks in: a dozen cards of three kinds (topics,
 * questions, action items) tied together by what each is `about`, a few of them placed on the canvas
 * and the rest left for the layout, one suggestion a call has read out and nobody has kept yet, two
 * people besides the viewer, and a call whose words a card quotes.
 *
 * `?fixture=coasys-core`. Built on the cartridge's own sample rather than copied from it, so it
 * follows the cartridge's record types and flows as they change. Times are counted back from when the
 * preview opens.
 */
import {
  flatten as flattenPlan,
  FLOW as PLAN_FLOW,
  projectManagementBundle,
  projectManagementShapes,
  records as planRecords,
} from '@we/template-cartridges/project-management';
import type { Fixture, FixtureAgent, FixtureRecord, FixtureRun } from '@we/template-fixtures';

const ROOT = 'coasys-root';
const CANVAS = 'coasys-canvas';

const PEOPLE: FixtureAgent[] = [
  { did: 'did:agent:core-mara', firstName: 'Mara', handle: 'mara' },
  { did: 'did:agent:core-devon', firstName: 'Devon', handle: 'devon' },
];
const [mara, devon] = PEOPLE.map((person) => person.did);

/** The id of the fixture's own space (`datasetIdFor`): the October pilot. */
const PILOT = 'preview-coasys-core';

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

/**
 * Where a few cards have been put, so the rest are laid out around them: `[id, x, y]`. Some are children
 * of a placed topic (`about` it), as a real canvas has them once somebody has dragged a card out.
 */
const PLACED: [string, number, number][] = [
  ['topic-venue', 0, 0],
  ['topic-access', 820, 60],
  ['topic-catering', 60, -420],
  ['question-halfterm', -300, 260],
  ['action-hall', 180, 300],
  ['action-ramp', 820, 340],
];

const entityOf = (id: string) =>
  id.startsWith('topic-') ? 'DiscussionTopic' : id.startsWith('question-') ? 'Question' : 'ActionItem';

export function coreFixture(base: Fixture, me: string): Fixture {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const call = 'core-call-standup';
  const suggested = 'topic-signage';
  // The other two suggestions the call's reading left waiting.
  const waiting = [suggested, 'question-room', 'action-invites'];
  // What was said in it, oldest first: `[who, minutes in, words]`.
  const SAID: [string, number, string][] = [
    [mara, 0, 'Quick one today. Venue first?'],
    [devon, 2, 'Riverside hall on the 14th, if the AV quote comes in under budget.'],
    [me, 4, 'Who books the room, though? I thought it was still open.'],
    [mara, 6, 'People got lost at the side entrance last time, so signage matters.'],
    [devon, 8, 'I will ring Riverside today and put a deposit down by Friday.'],
    [me, 10, 'And someone needs to send the invites once the date is firm.'],
    [mara, 12, 'Good. Is there a lift to the upper room?'],
    [devon, 14, 'I will check. Same time Thursday.'],
  ];
  const said: FixtureRecord[] = SAID.map(([author, minutes, text], i) => ({
    entity: 'TextBlock',
    id: `${call}-line-${i}`,
    fields: { text, source: 'spoken' },
    author,
    createdAt: ago(2.4 - minutes / 60),
  }));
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
    relations: {
      children: said.map((line) => line.id),
      extracted: ['topic-venue', 'action-hall', 'action-av', ...waiting],
      participants: [mara, devon, me],
    },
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
    ['core-reply-0', mara, 'Riverside can lend a projector, if that helps.', 3],
    ['core-reply-1', devon, 'Handheld mics, not lapel ones — the hall echoes.', 2],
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
    ...said,
    proposed,
    {
      entity: 'Question',
      id: 'question-room',
      fields: { text: 'Who books the room?', askedBy: 'Mara' },
      relations: { about: 'topic-venue' },
      author: me,
      createdAt: ago(0.3),
    },
    {
      entity: 'ActionItem',
      id: 'action-invites',
      fields: { title: 'Send the invites', owner: 'Devon' },
      relations: { about: 'topic-invites' },
      author: me,
      createdAt: ago(0.3),
    },
    ...replies,
    ...PLACED.map(([id, x, y], i): FixtureRecord => ({
      entity: 'Placement',
      id: `core-pl-${id}`,
      // Where a card sits and nothing else, as `placeCards` writes it: the card keeps its kind's box.
      fields: { nodeType: entityOf(id), x, y, rank: i + 1 },
      relations: { node: id },
    })),
    { entity: 'RoleGrant', id: 'core-grant-admin-me', fields: { role: 'admin', agent: me }, author: mara },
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
        ? { ...record, relations: { ...record.relations, children: PLACED.map(([id]) => `core-pl-${id}`) } }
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
                  ...waiting,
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
    // Where each plan work item stands, so the plan's board has its columns.
    ...flattenPlan().items.map((item) => ({ workflow: PLAN_FLOW, record: item.id, at: item.at })),
  ];

  return {
    ...base,
    route: '/space/preview-coasys-core',
    space: {
      ...base.space,
      name: 'October pilot',
      description: 'Planning the October pilot with the Riverside team',
      enabledModules: ['call', 'transcribe', 'graph', 'live'],
      holds: ['workshop'],
      // Project management's plan views can be placed; the board is on the bar already.
      bundles: ['coasys-core', 'project-management'],
      placedViews: ['plan|project-management--board'],
      enabledViews: ['project-management--board', 'project-management--goals', 'project-management--backlog'],
      typeStyles: { ...base.space.typeStyles, DiscussionTopic: 'teal', Question: 'purple', ActionItem: 'orange' },
    },
    otherSpaces: OTHER_SPACES,
    agents: PEOPLE,
    modules: [...new Set([...(base.modules ?? []), 'live'])],
    presence: [{ did: mara, path: '/space/preview-coasys-core' }],
    shapes: [...(base.shapes ?? []), ...projectManagementShapes],
    workflows: [...(base.workflows ?? []), ...(projectManagementBundle().workflows ?? [])],
    // The plan views mounted on the bar read goals and work items, so the space has a plan.
    records: [...records, ...added, ...planRecords()],
    runs,
    proposals: waiting,
  };
}
