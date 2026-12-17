/**
 * Community packs: small sets of the words and steps a group works by, to add to a space that has none.
 * Reactions, the parts people take, the roles they hold, and ways to decide.
 *
 * A pack is records and workflows and nothing else: no layout, no look, no rules about who may do what.
 * It goes into a space the way an app's starting kit does (`BundleStore.openSetUp`), so only what is
 * missing is added, nothing there changes, and the space's rules say who may add it. A role it adds
 * starts with nobody in it and allows nothing until the space's own rules name it.
 *
 * In code rather than in a deployment's files because it is WE's own vocabulary in common
 * combinations: every entity and every form of rule here is one every deployment has.
 */
import {
  type Requirement,
  validateWorkflowDefinition,
  type WorkflowCapabilities,
  type WorkflowDefinition,
} from '@we/backend-shared';
import type { SpaceStarterRecord } from '@we/schema-shared';

/** What a pack is about: the heading it is listed under. */
export type PackGroup = 'Ways to decide' | 'Reactions' | 'Roles and parts';

export interface SpacePack {
  /** `pack:<name>`, which no app's id can be. */
  id: string;
  name: string;
  description: string;
  icon: string;
  group: PackGroup;
  records: SpaceStarterRecord[];
  workflows: WorkflowDefinition[];
}

// --------------------------------------------------------------------------------- reactions

const press = (slug: string, name: string, icon: string): SpaceStarterRecord => ({
  entity: 'SignalType',
  fields: { name, slug, icon, mode: 'toggle', aggregate: 'count', rangeMin: 0, rangeMax: 1 },
});

// ----------------------------------------------------------------------------- roles and parts

const role = (slug: string, name: string, description: string): SpaceStarterRecord => ({
  entity: 'Role',
  fields: { name, slug, description },
});
/** A part in one thing, that anybody may put anybody in: who takes the notes at this meeting. */
const part = (
  slug: string,
  name: string,
  icon: string,
  description: string,
  semantic: string,
  appliesTo: string[],
): SpaceStarterRecord => ({
  entity: 'InvolvementType',
  fields: { name, slug, icon, description, semantic, reflexive: false, appliesTo },
});
/** An answer only the person themselves gives, and gives once. */
const answer = (slug: string, name: string, icon: string, semantic: string): SpaceStarterRecord => ({
  entity: 'InvolvementType',
  // An event is an `EventBlock`, or a collection holding one where a template writes about it too.
  fields: { name, slug, icon, semantic, reflexive: true, appliesTo: ['EventBlock', 'CollectionBlock'] },
});

// ------------------------------------------------------------------------------ ways to decide

const approvals = (rule: Extract<Requirement, { kind: 'approvals' }>['rule']): Requirement => ({
  kind: 'approvals',
  rule,
});
const people = (count: number): Requirement => ({ kind: 'approvals', count });
/** So many comments on it first. A call held about it is a collection too, and is not one. */
const replies = (min: number): Requirement => ({
  kind: 'evidence',
  entity: 'CollectionBlock',
  where: { kind: 'reply' },
  min,
  via: { relation: 'responses' },
});

export const SPACE_PACKS: readonly SpacePack[] = [
  {
    id: 'pack:consent',
    name: 'Consent',
    description:
      'Agreed when three people are for it and nobody objects. An objection holds it until whoever raised it takes it back.',
    icon: 'handshake',
    group: 'Ways to decide',
    records: [],
    workflows: [
      {
        name: 'Consent',
        hint: 'Three people for it and nobody against. An objection holds it until it is taken back.',
        entities: [],
        states: [
          { name: 'Proposed' },
          { name: 'Agreed', requires: [approvals({ allOf: [{ atLeast: 3 }, { noVeto: true }] })] },
          { name: 'Withdrawn' },
        ],
        transitions: [
          { from: 'Proposed', to: 'Agreed', name: 'Agree' },
          { from: 'Proposed', to: 'Withdrawn', name: 'Withdraw' },
          { from: 'Withdrawn', to: 'Proposed', name: 'Put forward again' },
        ],
      },
    ],
  },
  {
    id: 'pack:majority',
    name: 'Majority vote',
    description: 'Passes when at least five people are for it and more are for than against.',
    icon: 'scales',
    group: 'Ways to decide',
    records: [],
    workflows: [
      {
        name: 'MajorityVote',
        hint: 'At least five people for it, and more for than against.',
        entities: [],
        states: [
          { name: 'Voting' },
          { name: 'Passed', requires: [approvals({ allOf: [{ atLeast: 5 }, { majority: true }] })] },
          { name: 'Dropped', requires: [people(2)] },
        ],
        transitions: [
          { from: 'Voting', to: 'Passed', name: 'Vote for' },
          { from: 'Voting', to: 'Dropped', name: 'Drop it' },
        ],
      },
    ],
  },
  {
    id: 'pack:advice',
    name: 'Ask for advice, then decide',
    description:
      'One person decides, after asking. It cannot be decided until at least two people have replied with what they think.',
    icon: 'chats',
    group: 'Ways to decide',
    records: [],
    workflows: [
      {
        name: 'AdviceProcess',
        hint: 'Whoever brings it decides, once at least two people have replied.',
        entities: [],
        states: [{ name: 'AskingAdvice' }, { name: 'Decided', requires: [replies(2)] }, { name: 'LetGo' }],
        transitions: [
          { from: 'AskingAdvice', to: 'Decided', name: 'Decide' },
          { from: 'AskingAdvice', to: 'LetGo', name: 'Let it go' },
        ],
      },
    ],
  },
  {
    id: 'pack:two-people',
    name: 'A second pair of eyes',
    description:
      'Two different people have to say yes. For spending, publishing, or anything one person should not do alone.',
    icon: 'eyes',
    group: 'Ways to decide',
    records: [],
    workflows: [
      {
        name: 'SecondPairOfEyes',
        hint: 'Two different people say yes.',
        entities: [],
        states: [{ name: 'Asked' }, { name: 'Approved', requires: [people(2)] }, { name: 'SentBack' }],
        transitions: [
          { from: 'Asked', to: 'Approved', name: 'Approve' },
          { from: 'Asked', to: 'SentBack', name: 'Send back' },
          { from: 'SentBack', to: 'Asked', name: 'Ask again' },
        ],
      },
    ],
  },
  {
    id: 'pack:idea-to-decision',
    name: 'From idea to decision',
    description:
      'An idea is talked about, then written up, then agreed. Each step waits for the one before, so nothing is voted on that nobody has discussed.',
    icon: 'path',
    group: 'Ways to decide',
    records: [],
    workflows: [
      {
        name: 'IdeaToDecision',
        hint: 'Talked about by three, written up, then agreed by three with nobody against.',
        entities: [],
        states: [
          { name: 'Idea' },
          { name: 'Discussed', requires: [replies(3)] },
          { name: 'Proposal' },
          { name: 'Agreed', requires: [approvals({ allOf: [{ atLeast: 3 }, { noVeto: true }] })] },
          { name: 'Parked' },
        ],
        transitions: [
          { from: 'Idea', to: 'Discussed', name: 'It has been discussed' },
          { from: 'Discussed', to: 'Proposal', name: 'Write it up' },
          { from: 'Proposal', to: 'Agreed', name: 'Agree' },
          { from: 'Proposal', to: 'Discussed', name: 'Back to discussing' },
          { from: 'Idea', to: 'Parked', name: 'Park it' },
          { from: 'Discussed', to: 'Parked', name: 'Park it' },
        ],
      },
    ],
  },
  {
    id: 'pack:warm-reactions',
    name: 'Warm reactions',
    description: 'Ways to say something kind without writing a reply.',
    icon: 'heart',
    group: 'Reactions',
    records: [
      press('love', 'Love it', '❤️'),
      press('thanks', 'Thanks', '🙏'),
      press('praise', 'Well done', '🙌'),
      press('hooray', 'Hooray', '🎉'),
      press('heart', 'With care', '💚'),
      press('wave', 'Hello', '👋'),
    ],
    workflows: [],
  },
  {
    id: 'pack:work-reactions',
    name: 'Getting things done',
    description: 'Answers a working group gives all day, as one press each: seen, on it, done, or stuck.',
    icon: 'check-circle',
    group: 'Reactions',
    records: [
      press('seen', 'Seen', '👀'),
      press('on-it', 'On it', '✋'),
      press('done', 'Done', '✅'),
      press('stuck', 'Stuck', '🧱'),
      press('question', 'Question', '❓'),
    ],
    workflows: [],
  },
  {
    id: 'pack:where-you-stand',
    name: 'Where do you stand?',
    description:
      'For a feel of the room before a decision: for or against, and how strongly from 0 to 10. It tells you what people think and decides nothing.',
    icon: 'thermometer',
    group: 'Reactions',
    records: [
      {
        entity: 'SignalType',
        fields: {
          name: 'For or against',
          slug: 'for-or-against',
          icon: 'arrow-up',
          iconSecondary: 'arrow-down',
          mode: 'vote',
          aggregate: 'sum',
          semantic: 'agreement',
          rangeMin: -1,
          rangeMax: 1,
        },
      },
      {
        entity: 'SignalType',
        fields: {
          name: 'How strongly',
          slug: 'how-strongly',
          icon: 'thermometer',
          mode: 'slider',
          aggregate: 'mean',
          semantic: 'agreement',
          rangeMin: 0,
          rangeMax: 10,
          step: 1,
        },
      },
    ],
    workflows: [],
  },
  {
    id: 'pack:stars',
    name: 'Rate it',
    description:
      'One to five stars, shown as the average. For books, recipes, venues and anything else worth comparing.',
    icon: 'star',
    group: 'Reactions',
    records: [
      {
        entity: 'SignalType',
        fields: {
          name: 'Rating',
          slug: 'rating',
          icon: 'star',
          mode: 'rating',
          aggregate: 'mean',
          semantic: 'quality',
          rangeMin: 0,
          rangeMax: 5,
          step: 1,
        },
      },
    ],
    workflows: [],
  },
  {
    id: 'pack:coming',
    name: 'Are you coming?',
    description: 'Going, maybe or can’t go, one answer each, so an event shows who to expect.',
    icon: 'calendar-check',
    group: 'Roles and parts',
    records: [
      answer('going', 'Going', 'check-circle', 'committed'),
      answer('maybe', 'Maybe', 'question', 'interested'),
      answer('not-going', 'Can’t go', 'x-circle', 'declined'),
    ],
    workflows: [],
  },
  {
    id: 'pack:meeting-parts',
    name: 'Who does what at a meeting',
    description:
      'Facilitator, note-taker, timekeeper and host, chosen for each meeting, so the jobs can go round instead of sticking to one person.',
    icon: 'arrows-clockwise',
    group: 'Roles and parts',
    records: [
      part(
        'facilitator',
        'Facilitator',
        'chats-circle',
        'Keeps the conversation moving and everybody in it',
        'responsible',
        ['EventBlock', 'CollectionBlock'],
      ),
      part('note-taker', 'Note-taker', 'note-pencil', 'Writes down what was said and decided', 'responsible', [
        'EventBlock',
        'CollectionBlock',
      ]),
      part('timekeeper', 'Timekeeper', 'timer', 'Watches the clock so nobody else has to', 'responsible', [
        'EventBlock',
        'CollectionBlock',
      ]),
      part('host', 'Host', 'house', 'Opens up, and looks after the room and the people in it', 'responsible', [
        'EventBlock',
        'CollectionBlock',
      ]),
    ],
    workflows: [],
  },
  {
    id: 'pack:job-parts',
    name: 'Who is on a job',
    description: 'A lead, helpers, and somebody to look it over, on each task.',
    icon: 'users-three',
    group: 'Roles and parts',
    records: [
      part('lead', 'Lead', 'flag', 'Sees it through', 'responsible', ['TaskBlock']),
      part('helper', 'Helper', 'hand', 'Gives a hand', 'committed', ['TaskBlock']),
      part('reviewer', 'Reviewer', 'magnifying-glass', 'Looks it over before it is done', 'reviewing', ['TaskBlock']),
    ],
    workflows: [],
  },
  {
    id: 'pack:stewards',
    name: 'Stewards',
    description:
      'The standing roles a small organisation usually needs: steward, welcomer, treasurer and secretary. Each starts with nobody in it.',
    icon: 'shield-star',
    group: 'Roles and parts',
    records: [
      role('steward', 'Steward', 'Looks after the space as a whole and what the group has agreed.'),
      role('welcomer', 'Welcomer', 'Meets people who have just joined and shows them round.'),
      role('treasurer', 'Treasurer', 'Keeps track of the money and says where it went.'),
      role('secretary', 'Secretary', 'Keeps the records: who was there, and what was decided.'),
    ],
    workflows: [],
  },
];

/** One line of what a pack holds, as its card shows it. */
export interface PackLine {
  /** An emoji or a Phosphor icon's name. Empty for a step. */
  icon: string;
  name: string;
  /** What it means, or what reaching the step takes. Empty where the name says it. */
  detail: string;
}

/** A pack as the library lists it. */
export interface PackView {
  id: string;
  name: string;
  description: string;
  icon: string;
  group: PackGroup;
  /** Its reactions, roles and parts. */
  lines: PackLine[];
  /** The steps of its way to decide, in order, from where it starts. */
  steps: PackLine[];
  /** The ways out of it that are not a step on the way: withdrawn, parked. Empty where there are none. */
  otherwise: string;
  /** Why it cannot be added here: its way to decide needs votes weighed as this backend cannot. Empty where it can. */
  cannot: string;
}

/** `AskingAdvice` as a person reads it. */
const words = (name: string) =>
  name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ ([A-Z])/g, (_, letter: string) => ` ${letter.toLowerCase()}`);
const text = (value: unknown) => (typeof value === 'string' ? value : '');

/** The states on the way through, each the first its one before leads to that has not been passed. */
function mainLine(workflow: WorkflowDefinition): string[] {
  const line: string[] = [];
  for (let at: string | undefined = workflow.states[0]?.name; at;) {
    line.push(at);
    at = workflow.transitions.find((move) => move.from === line[line.length - 1] && !line.includes(move.to))?.to;
  }
  return line;
}

const CANNOT = 'Not available yet. Spaces here can count who is for something, but not weigh who is against.';

/**
 * The packs as the library lists them; `needs` says in words what entering each state takes, and
 * `capabilities` is what the backend can hold people to, where it has said.
 */
export function packViews(
  needs: (definition: WorkflowDefinition) => { state: string; needs: string[] }[],
  capabilities?: WorkflowCapabilities | null,
  packs: readonly SpacePack[] = SPACE_PACKS,
): PackView[] {
  return packs.map(({ id, name, description, icon, group, records, workflows }) => ({
    id,
    name,
    description,
    icon,
    group,
    lines: records.map(({ fields = {} }) => ({
      icon: text(fields.icon),
      name: text(fields.name),
      detail: text(fields.description),
    })),
    steps: workflows.flatMap((workflow) => {
      const line = mainLine(workflow);
      const said = new Map(needs(workflow).map((step) => [step.state, step.needs.join(', ')]));
      return line.map((state) => ({ icon: '', name: words(state), detail: said.get(state) ?? '' }));
    }),
    otherwise: workflows
      .flatMap((workflow) => {
        const line = mainLine(workflow);
        return workflow.states.map((state) => state.name).filter((name) => !line.includes(name));
      })
      .map(words)
      .join(', '),
    cannot:
      capabilities && workflows.some((workflow) => validateWorkflowDefinition(workflow, capabilities).length)
        ? CANNOT
        : '',
  }));
}
