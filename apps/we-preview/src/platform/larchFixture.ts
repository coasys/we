/**
 * Larch House, as the space panel's designs show it: the Larch House example with its sample, plus
 * what a space a year into its life has and the example does not ship with — roles held by people,
 * people here now, modules on, and a cover.
 *
 * `?fixture=larch`. Built on the example's own fixture rather than copied from it, so it follows the
 * example's record types, workflow and records as they change.
 */
import { type Fixture, type FixtureRecord, WIDE } from '@we/template-fixtures';

/** The roles, as the policy presets name them, and who holds each. Index into the example's people. */
const ROLES: { slug: string; name: string; description: string; icon: string; color: string; holders: number[] }[] = [
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Changes the space itself: settings, rules, roles.',
    icon: 'crown',
    color: 'yellow',
    holders: [0, 1],
  },
  {
    slug: 'steward',
    name: 'Steward',
    description: 'Approves spending from the repairs fund.',
    icon: 'shield-check',
    color: 'teal',
    holders: [1, 2],
  },
  {
    slug: 'moderator',
    name: 'Moderator',
    description: 'Looks after what members post.',
    icon: 'shield',
    color: '',
    holders: [],
  },
  {
    slug: 'muted',
    name: 'Muted',
    description: 'Can read but not post.',
    icon: 'speaker-simple-slash',
    color: '',
    holders: [],
  },
];

/**
 * The words the house has settled on, as the How it works area shows them: the parts people take, what
 * a reaction means, its topics and the connections people draw. The example ships none of them.
 */
const VOCABULARY: { entity: string; fields: Record<string, unknown> }[] = [
  ...(
    [
      ['Assigned', 'assignee', 'responsible', false, 'user-circle'],
      ['Reviewing', 'reviewer', 'reviewing', false, 'eye'],
      ['Going', 'going', 'committed', true, 'check-circle'],
      ['Maybe', 'maybe', 'interested', true, 'question'],
      ['Not going', 'not-going', 'declined', true, 'x-circle'],
    ] as const
  ).map(([name, slug, semantic, reflexive, icon]) => ({
    entity: 'InvolvementType',
    fields: { name, slug, semantic, reflexive, appliesTo: [], icon },
  })),
  ...(
    [
      ['Like', 'like', 'heart', 'The ordinary yes — you read it and you are glad it is here.'],
      ['Agree', 'agree', 'check', 'You would go along with it as it stands.'],
      ['Concern', 'concern', 'warning', 'Something here worries you; say what in a reply.'],
    ] as const
  ).map(([name, slug, icon, description]) => ({
    entity: 'SignalType',
    fields: { name, slug, icon, description, mode: 'toggle', aggregate: 'count', rangeMin: 0, rangeMax: 1 },
  })),
  ...(
    [
      ['Garden', 'green', 'The yard, the beds and the bins.'],
      ['Roof', 'orange', 'Leaks, gutters and the scaffolding that comes with them.'],
      ['Money', 'yellow', 'The repairs fund, rent and what anything costs.'],
      ['Events', 'purple', 'Work days, meetings and the summer party.'],
    ] as const
  ).map(([name, color, description]) => ({ entity: 'Topic', fields: { name, color, description, icon: 'hash' } })),
  ...(
    [
      ['came out of', 'came-out-of', 'led to'],
      ['blocks', 'blocks', 'is blocked by'],
    ] as const
  ).map(([name, slug, inverseName]) => ({
    entity: 'RelationshipType',
    fields: { name, slug, inverseName, description: '', icon: 'arrow-right', color: '', directed: true },
  })),
];

/**
 * What Activity shows of the house, as the messaging designs do: a mention and a reply to the person
 * viewing, people reacting to something they wrote, people going to the event they started, and a
 * chore somebody gave them. The decision put to the house waits on them too, from the example itself.
 * Times are counted back from when the preview opens, so Today and Earlier both have rows.
 */
/** The space collection (`Space.root`), which the example's fixture does not carry. */
const LARCH_ROOT = 'larch-root';

function activitySample(me: string, people: string[]): FixtureRecord[] {
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  // The example counts the person viewing among its people; everything here is somebody else's doing.
  const [ade, rosa, mei, tomas, priya] = people.filter((did) => did !== me);
  const like = 'larch-vocabulary-5';
  const reactors = [tomas, priya, rosa].filter(Boolean);
  return [
    // The space's own collection, which Activity keeps its read marker under and looks into only with.
    {
      entity: 'CollectionBlock',
      id: LARCH_ROOT,
      fields: { title: 'Larch House' },
      author: me,
      createdAt: ago(24 * 30),
    },
    {
      entity: 'CollectionBlock',
      id: 'larch-activity-mention',
      fields: { kind: 'message', textContent: 'Can you add the Harlow quote to the decision?', mentions: [me] },
      author: ade,
      createdAt: ago(1),
    },
    {
      entity: 'CollectionBlock',
      id: 'larch-activity-tools',
      fields: { kind: 'post', title: 'Work day tools', textContent: 'What we need for Saturday, and who has it.' },
      author: me,
      createdAt: ago(30),
    },
    {
      entity: 'CollectionBlock',
      id: 'larch-activity-reply',
      fields: {
        kind: 'reply',
        textContent: 'I can bring the long ladder and the pressure washer',
        respondsTo: 'larch-activity-tools',
      },
      author: mei ?? ade,
      createdAt: ago(4),
    },
    ...reactors.map((did, i) => ({
      entity: 'Signal',
      id: `larch-activity-like-${i}`,
      fields: { signalTypeId: like, value: 1 },
      author: did,
      createdAt: ago(26 + i),
    })),
    {
      entity: 'CollectionBlock',
      id: 'larch-activity-agreement',
      fields: {
        kind: 'post',
        title: 'House agreement — draft 3',
        textContent: 'The third draft, with the changes from Tuesday.',
      },
      relations: { signals: reactors.map((_, i) => `larch-activity-like-${i}`) },
      author: me,
      createdAt: ago(50),
    },
    {
      entity: 'CollectionBlock',
      id: 'larch-activity-party',
      fields: { kind: 'event', title: 'Summer party', textContent: 'In the yard, from four.' },
      author: me,
      createdAt: ago(60),
    },
    {
      entity: 'Involvement',
      id: 'larch-activity-going',
      fields: { agent: priya ?? ade, kind: 'going' },
      relations: { node: 'larch-activity-party' },
      author: priya ?? ade,
      createdAt: ago(28),
    },
    // A part somebody gave the person, which waits on them under Needs you: the meters nobody reads.
    {
      entity: 'Involvement',
      id: 'larch-activity-assigned',
      fields: { agent: me, kind: 'assignee' },
      relations: { node: 'larch-chore-3' },
      author: rosa ?? ade,
      createdAt: ago(0.04),
    },
  ];
}

/** The example's own fixture (`base`, as the dev server builds it), enriched; `me` holds Admin. */
export function larchFixture(base: Fixture, me: string): Fixture {
  const people = base.agents.map((agent) => agent.did);

  // The person viewing holds Admin, as "you" do in the designs, so every control an admin has shows.
  const grants: FixtureRecord[] = [
    { entity: 'RoleGrant', id: 'larch-grant-admin-me', fields: { role: 'admin', agent: me }, author: people[0] },
  ];
  const roles: FixtureRecord[] = ROLES.flatMap((role) => [
    {
      entity: 'Role',
      id: `larch-role-${role.slug}`,
      fields: { slug: role.slug, name: role.name, description: role.description, icon: role.icon, color: role.color },
      author: people[0],
    },
    ...role.holders.map((index) => ({
      entity: 'RoleGrant',
      id: `larch-grant-${role.slug}-${index}`,
      fields: { role: role.slug, agent: people[index] },
      author: people[0],
    })),
  ]);

  return {
    ...base,
    id: 'larch',
    space: {
      ...base.space,
      name: 'Larch House',
      description: 'A housing co-op of fourteen households on Larch Road.',
      root: LARCH_ROOT,
      coverImage: WIDE[3],
      enabledModules: ['call', 'transcribe', 'live', 'polls'],
      // The house's own colours for its kinds, as in the designs: decisions purple, chores teal.
      typeStyles: {
        Proposal: 'purple',
        Chore: 'teal',
        Turn: 'cyan',
        Target: 'blue',
        Flat: 'pink',
        CollectionBlock: 'orange',
      },
    },
    // `graph` for the space panel's Graph area, which every deployment with the graph module draws.
    modules: [...(base.modules ?? []), 'call', 'transcribe', 'live', 'polls', 'graph'],
    // Three people here now, one of them on the house page.
    presence: [{ did: people[1], path: '/house' }, { did: people[2] }, { did: people[3] }],
    records: [
      ...(base.records ?? []),
      ...roles,
      ...grants,
      ...VOCABULARY.map((record, index) => ({ ...record, id: `larch-vocabulary-${index}`, author: people[0] })),
      ...activitySample(me, people),
    ],
  };
}
