/**
 * October pilot, as the Coasys redesign's mockups show it: the Coasys (new) sample, plus what a space
 * three weeks into a pilot has and the sample does not ship with — eight people, the Feed's talk, the
 * calls with their transcripts, the topics and action items read out of them, and where each stands
 * in its flow.
 *
 * `?fixture=coasys-next`. Built on the cartridge's own fixture rather than copied from it, so it
 * follows the cartridge's record types, flows and canvas as they change. Times are counted back from
 * when the preview opens, so the Feed has a Today and a Yesterday whenever it is drawn.
 */
import type { Fixture, FixtureAgent, FixtureRecord, FixtureRun, FixtureShape } from '@we/template-fixtures';

const ROOT = 'coasys-root';

const PEOPLE: FixtureAgent[] = [
  { did: 'did:agent:pilot-mara', firstName: 'Mara', handle: 'mara' },
  { did: 'did:agent:pilot-devon', firstName: 'Devon', handle: 'devon' },
  { did: 'did:agent:pilot-priya', firstName: 'Priya', handle: 'priya' },
  { did: 'did:agent:pilot-tomas', firstName: 'Tomás', handle: 'tomas' },
  { did: 'did:agent:pilot-ade', firstName: 'Ade', handle: 'ade' },
  { did: 'did:agent:pilot-lin', firstName: 'Lin', handle: 'lin' },
  { did: 'did:agent:pilot-sam', firstName: 'Sam', handle: 'sam' },
];
const [mara, devon, priya, tomas] = PEOPLE.map((person) => person.did);

/** A call and what was said in it, oldest first: `[who, minutes in, words]`. */
interface PilotCall {
  id: string;
  title: string;
  /** Hours before the preview opened that the call began. */
  hoursAgo: number;
  lines: [string, number, string][];
}

function pilotCalls(me: string): PilotCall[] {
  return [
    {
      id: 'pilot-call-design',
      title: 'Design review',
      hoursAgo: 0.4,
      lines: [
        [mara, 1, 'People got lost at the side entrance last time, so signage matters more than we think.'],
        [priya, 3, 'I can draft the signage — something by next Tuesday?'],
        [me, 5, 'And print the agenda rather than putting it on screens.'],
        [devon, 6, 'Agreed, the screens at Riverside are tiny.'],
      ],
    },
    {
      id: 'pilot-call-standup',
      title: 'Standup',
      hoursAgo: 2.3,
      lines: [
        [mara, 0, 'Quick one today. Venue first?'],
        [devon, 2, 'Riverside hall on the 14th, if the AV quote comes in under budget.'],
        [devon, 6, 'I’ll ring Riverside today and put a deposit down by Friday, as long as Jo’s got the AV number.'],
        [me, 8, 'I’ll chase the AV quote.'],
        [tomas, 12, 'The invite copy is nearly there; I’ll send it round tomorrow.'],
        [mara, 17, 'Good. Same time Thursday.'],
      ],
    },
    {
      id: 'pilot-call-walkthrough',
      title: 'Venue walkthrough',
      hoursAgo: 24 * 4,
      lines: [
        [devon, 0, 'Walking the hall now — the main room holds forty easily.'],
        [me, 9, 'Is there step-free access from the car park?'],
        [devon, 11, 'They think so; I’ll ask them to confirm in writing.'],
        [devon, 25, 'I’ll put a run sheet for the day on the canvas.'],
      ],
    },
    {
      id: 'pilot-call-thursday',
      title: 'Standup',
      hoursAgo: 24 * 5 + 2,
      lines: [
        [devon, 0, 'Budget’s signed off for the hall and catering.'],
        [mara, 4, 'Brilliant, that unblocks the booking.'],
      ],
    },
    {
      id: 'pilot-call-planning',
      title: 'Planning',
      hoursAgo: 24 * 9,
      lines: [
        [mara, 0, 'Let’s shortlist venues and agree who writes the invite.'],
        [mara, 14, 'I’ll pull the shortlist together.'],
        [tomas, 20, 'I can write the invite email.'],
      ],
    },
  ];
}

/** A topic: `[id, title, summary, state, the call it came from]`. */
const TOPICS: [string, string, string, string, string][] = [
  [
    'venue',
    'Venue for the pilot day',
    'Riverside hall on the 14th, pending the AV quote.',
    'resonant',
    'pilot-call-standup',
  ],
  ['invites', 'Invite list', 'Six from Riverside, four of us, two spare seats.', 'resonant', 'pilot-call-planning'],
  [
    'catering',
    'Catering numbers',
    'Somewhere between twelve and twenty; waiting on RSVPs.',
    'discussing',
    'pilot-call-standup',
  ],
  [
    'access',
    'Accessibility at Riverside',
    'Step-free access from the car park, to be confirmed.',
    'raised',
    'pilot-call-walkthrough',
  ],
  [
    'survey',
    'Follow-up survey',
    'Whether to send one after the day, and what to ask.',
    'parked',
    'pilot-call-planning',
  ],
  ['signage', 'Signage at the venue', 'People got lost at the side entrance last time.', 'raised', 'pilot-call-design'],
];

/** An action item: `[id, title, owner, state, topic, the call it came from]`; `me` stands for the viewer. */
const ACTIONS: [string, string, string, string, string, string][] = [
  ['signage', 'Draft the signage', 'priya', 'identified', 'signage', 'pilot-call-design'],
  ['dietary', 'Dietary needs form', '', 'identified', 'catering', ''],
  ['av', 'Chase the AV quote', 'me', 'identified', 'venue', 'pilot-call-standup'],
  ['hall', 'Book Riverside hall', 'devon', 'committed', 'venue', 'pilot-call-standup'],
  ['runsheet', 'Run sheet for the day', 'devon', 'committed', 'venue', 'pilot-call-walkthrough'],
  ['invite', 'Invite email copy', 'tomas', 'committed', 'invites', 'pilot-call-planning'],
  ['access', 'Confirm step-free access', 'me', 'committed', 'access', 'pilot-call-walkthrough'],
  ['shortlist', 'Shortlist venues', 'mara', 'done', 'venue', 'pilot-call-planning'],
  ['budget', 'Budget sign-off', 'devon', 'done', 'venue', 'pilot-call-thursday'],
  ['deposit', 'Ask about the deposit', 'devon', 'done', 'venue', 'pilot-call-planning'],
  ['parking', 'Check parking', 'mara', 'done', 'access', 'pilot-call-walkthrough'],
];

/**
 * Sidebar: October pilot the day it was made (`&pilot=new`) — the space's collection and its
 * landmarks, its flows with nothing in them, and nobody but the viewer. What a new space's sidebar
 * and Feed draw.
 */
function newPilot(base: Fixture): Fixture {
  return {
    ...base,
    space: { ...base.space, name: 'October pilot', enabledModules: ['call', 'transcribe', 'feed', 'graph', 'live'] },
    agents: [],
    modules: [...new Set([...(base.modules ?? []), 'live'])],
    records: (base.records ?? [])
      .filter((record) => record.id === ROOT || ['SpaceLandmark', 'RelationshipType'].includes(record.entity))
      .map((record) => (record.id === ROOT ? { ...record, relations: { ...record.relations, children: [] } } : record)),
    runs: [],
  };
}

/** The call page: a kind of record the pilot made for what a call settles, which Coasys's own DNA does not have. */
const DECISION: FixtureShape = {
  name: 'Decision',
  icon: 'lightbulb',
  description: 'Something the group settled',
  manifest: {
    version: '1',
    entities: {
      Decision: {
        namespace: 'conv://',
        typed: false,
        description: 'Something the group settled',
        interpretationHint: 'Something the people on the call agreed to do or not do, said as settled.',
        extractable: true,
        properties: {
          title: { type: 'string', predicate: 'conv://decision_title', required: true, identity: true },
        },
        relations: {},
      },
    },
  },
};

/*
  ── Work ────────────────────────────────────────────────────────────────────────────────────────
  Delivery's board as the mockup's Action items page has it: made already (as the first press of the
  Work row would), its cards in the mockup's order, and a lane of its own — "Waiting on Riverside" —
  holding the step-free access check. Each call lists what was read out of it (`extracted`), which is
  where a card's "Standup · today" comes from.
*/

/** Delivery's columns, in order: `[id, state (none for a lane), title, the cards placed in it]`. */
const WORK_COLUMNS: [string, string, string, string[]][] = [
  ['identified', 'identified', '', ['signage', 'dietary', 'av']],
  ['committed', 'committed', '', ['hall', 'runsheet', 'invite']],
  ['riverside', '', 'Waiting on Riverside', ['access']],
  ['done', 'done', '', ['shortlist', 'budget', 'deposit', 'parking']],
];

/** Delivery's board and its landmark. */
function workBoard(fixtureId: string, ago: (hours: number) => string): FixtureRecord[] {
  const board = 'pilot-board-delivery';
  return [
    ...WORK_COLUMNS.map(([id, slug, title, cards]): FixtureRecord => ({
      entity: 'CollectionBlock',
      id: `${board}-${id}`,
      fields: { kind: 'column', mode: 'feed', ...(slug ? { slug } : {}), ...(title ? { title } : {}) },
      relations: { arranges: cards.map((card) => `pilot-action-${card}`) },
      author: mara,
      createdAt: ago(24 * 20),
    })),
    {
      entity: 'CollectionBlock',
      id: board,
      fields: { kind: 'board', mode: 'feed', title: 'Delivery' },
      relations: { children: WORK_COLUMNS.map(([id]) => `${board}-${id}`), gathers: `${fixtureId}-space` },
      author: mara,
      createdAt: ago(24 * 20),
    },
    {
      entity: 'SpaceLandmark',
      id: 'pilot-landmark-delivery',
      fields: { name: 'flow:Delivery' },
      relations: { node: board },
    },
  ];
}

/** The Coasys (new) sample (`base`, as the dev server builds it), filled out; `me` is the viewer. */
export function pilotFixture(base: Fixture, me: string): Fixture {
  if (new URLSearchParams(window.location.search).get('pilot') === 'new') return newPilot(base);
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const who: Record<string, string> = { me, mara, devon, priya, tomas };
  const names: Record<string, string> = { me: 'Jo', mara: 'Mara', devon: 'Devon', priya: 'Priya', tomas: 'Tomás' };
  const calls = pilotCalls(me);

  const callRecords: FixtureRecord[] = calls.flatMap((call) => [
    {
      entity: 'CollectionBlock',
      id: call.id,
      fields: { kind: 'call', mode: 'feed', title: call.title },
      relations: {
        children: [
          ...call.lines.map((_, i) => `${call.id}-line-${i}`),
          ...TOPICS.filter((topic) => topic[4] === call.id).map((topic) => `pilot-topic-${topic[0]}`),
          ...ACTIONS.filter((action) => action[5] === call.id).map((action) => `pilot-action-${action[0]}`),
        ],
        // Work: what was read out of the call, for a card's "Standup · today".
        extracted: ACTIONS.filter((action) => action[5] === call.id).map((action) => `pilot-action-${action[0]}`),
      },
      author: call.lines[0][0],
      createdAt: ago(call.hoursAgo),
    },
    // A line said in a call is what the recogniser writes: a `TextBlock`, `spoken`.
    ...call.lines.map(([author, minutes, text], i) => ({
      entity: 'TextBlock',
      id: `${call.id}-line-${i}`,
      fields: { text, source: 'spoken' },
      author,
      createdAt: ago(call.hoursAgo - minutes / 60),
    })),
  ]);

  const topics: FixtureRecord[] = TOPICS.map(([id, title, summary, , callId]) => ({
    entity: 'DiscussionTopic',
    id: `pilot-topic-${id}`,
    fields: { title, summary, clarity: 'medium' },
    author: mara,
    createdAt: ago((calls.find((call) => call.id === callId)?.hoursAgo ?? 24) - 0.1),
  }));

  const actions: FixtureRecord[] = ACTIONS.flatMap(([id, title, owner, , topic, callId]): FixtureRecord[] => [
    {
      entity: 'ActionItem',
      id: `pilot-action-${id}`,
      fields: { title, ...(owner ? { owner: names[owner] } : {}) },
      relations: { about: `pilot-topic-${topic}` },
      author: owner ? who[owner] : mara,
      createdAt: ago((calls.find((call) => call.id === callId)?.hoursAgo ?? 30) - 0.2),
    },
    // Who does it, as a part they hold: what the board's faces and its people filter read.
    ...(owner
      ? [
          {
            entity: 'Involvement',
            id: `pilot-action-${id}-assignee`,
            fields: { agent: who[owner], kind: 'assignee' },
            relations: { node: `pilot-action-${id}` },
            author: who[owner],
          },
        ]
      : []),
  ]);

  /*
    The Feed's talk: the space collection's own messages, newest last. A message is what the composer
    writes — a `TextBlock`, `typed` — and a reply is one too, a response to the line it answers and in
    that line's thread, as `feed.reply` links it.
  */
  // Agree, by the id applying the fixture gives the type: `<fixture id>-signal-<slug>`.
  const AGREE = `${base.id}-signal-agree`;
  const replies: FixtureRecord[] = (
    [
      ['pilot-reply-riverside-0', me, 'I’ll take it.', 0.8],
      ['pilot-reply-riverside-1', mara, 'Thanks Jo!', 0.7],
    ] as const
  ).map(([id, author, text, hours]) => ({
    entity: 'TextBlock',
    id,
    fields: { text, source: 'typed' },
    author,
    createdAt: ago(hours),
  }));
  const messages: FixtureRecord[] = [
    ...replies,
    {
      entity: 'TextBlock',
      id: 'pilot-msg-runsheet',
      fields: {
        text: 'Draft run sheet for the day is on the canvas — moved the welcome to 10:30 so people coming by train make it.',
        source: 'typed',
      },
      relations: { signals: ['pilot-sig-runsheet-0', 'pilot-sig-runsheet-1'] },
      author: devon,
      createdAt: ago(24 + 2),
    },
    {
      entity: 'TextBlock',
      id: 'pilot-msg-riverside',
      fields: {
        text: 'Riverside confirmed the 14th 🎉 We still need someone to get an AV quote — projector and two mics.',
        source: 'typed',
      },
      relations: {
        signals: ['pilot-sig-riverside-0', 'pilot-sig-riverside-1', 'pilot-sig-riverside-2'],
        responses: replies.map((reply) => reply.id),
        thread: replies.map((reply) => reply.id),
      },
      author: mara,
      createdAt: ago(1),
    },
    ...[me, devon, tomas].map((author, i) => ({
      entity: 'Signal',
      id: `pilot-sig-riverside-${i}`,
      fields: { signalTypeId: AGREE, value: 1 },
      author,
    })),
    ...[mara, priya].map((author, i) => ({
      entity: 'Signal',
      id: `pilot-sig-runsheet-${i}`,
      fields: { signalTypeId: AGREE, value: 1 },
      author,
    })),
  ];

  /*
    The call page: what Design review's interpretation has read so far. A decision, a kind the pilot
    defined for itself, and a topic somebody has already kept; the signage topic and action, with the
    decision, are still suggestions, waiting on Keep or Drop.
  */
  const review: FixtureRecord[] = [
    {
      entity: 'Decision',
      id: 'pilot-decision-print',
      fields: { title: 'Print, not screens, for the agenda' },
      author: me,
      createdAt: ago(0.3),
    },
    {
      entity: 'DiscussionTopic',
      id: 'pilot-topic-walkthrough-notes',
      fields: { title: 'Venue walkthrough notes', summary: 'What the walkthrough found, for the run sheet.' },
      author: mara,
      createdAt: ago(0.35),
    },
  ];
  const proposals = ['pilot-topic-signage', 'pilot-decision-print', 'pilot-action-signage'];
  for (const record of callRecords)
    if (record.id === 'pilot-call-design')
      record.relations = { ...record.relations, extracted: [...proposals, 'pilot-topic-walkthrough-notes'] };

  /*
    Feed: what the Feed's call cards read of a call — who was there (`participants`, as a call writes
    each person who speaks) and what a pass read out of it (`extracted`, which the records read back as
    `extractedFrom`).
  */
  const feedCallRecords: FixtureRecord[] = callRecords.map((record) => {
    const call = calls.find((c) => c.id === record.id);
    if (!call) return record;
    return {
      ...record,
      relations: {
        ...record.relations,
        participants: [...new Set(call.lines.map(([author]) => author))],
        extracted: [
          ...new Set([
            ...((record.relations?.extracted as string[] | undefined) ?? []),
            ...TOPICS.filter((topic) => topic[4] === call.id).map((topic) => `pilot-topic-${topic[0]}`),
            ...ACTIONS.filter((action) => action[5] === call.id).map((action) => `pilot-action-${action[0]}`),
          ]),
        ],
      },
    };
  });

  const added = [...feedCallRecords, ...topics, ...actions, ...messages, ...review, ...workBoard(base.id, ago)];
  const records = (base.records ?? []).map((record) =>
    record.id === ROOT
      ? {
          ...record,
          relations: {
            ...record.relations,
            children: [
              ...((record.relations?.children as string[] | undefined) ?? []),
              ...calls.map((call) => call.id),
              'pilot-msg-runsheet',
              'pilot-msg-riverside',
            ],
            // Work: the dietary form was read out of the Feed's talk, for its card's "Feed · Mara".
            extracted: ['pilot-action-dietary'],
          },
          createdAt: ago(24 * 21),
        }
      : record,
  );

  const runs: FixtureRun[] = [
    ...(base.runs ?? []),
    ...TOPICS.map(([id, , , state]) => ({ workflow: 'ConversationTopic', record: `pilot-topic-${id}`, at: state })),
    ...ACTIONS.map(([id, , , state]) => ({ workflow: 'Delivery', record: `pilot-action-${id}`, at: state })),
  ];

  return {
    ...base,
    space: {
      ...base.space,
      name: 'October pilot',
      description: 'Planning the October pilot with the Riverside team',
      enabledModules: ['call', 'transcribe', 'feed', 'graph', 'live'],
      // The call page: the colours the pilot gave the kinds a call is read into, as the mock draws them.
      typeStyles: { ...base.space.typeStyles, DiscussionTopic: 'cyan', Decision: 'purple', ActionItem: 'orange' },
    },
    agents: PEOPLE,
    modules: [...new Set([...(base.modules ?? []), 'live'])],
    // Sidebar: three here now, all in the call that is on, Design review, which their presence names
    // as its record — so the call's rows and the sidebar's foot draw it running.
    presence: [mara, devon, priya].map((did) => ({
      did,
      activities: [{ type: 'call', id: 'pilot-live-design', record: 'pilot-call-design' }],
    })),
    shapes: [...(base.shapes ?? []), DECISION],
    records: [...records, ...added],
    runs,
    proposals,
  };
}
