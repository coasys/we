/**
 * What project management is about: states of affairs and the work that makes them true.
 *
 * Two shapes and one flow.
 *
 * - `StateOfAffair` is the SoA v1 class (`social-dna/soa/v1`), with its `soa://` predicates, so a
 *   graph that already holds SoA nodes reads as the goal tree. It is the goal: a present-tense
 *   sentence about the world the team wants. A node that is true is green. One that is not is broken
 *   down into child nodes until the leaves are day-sized work.
 * - `WorkItem` is that day-sized work: one thing a person does, ranked in the backlog and moved
 *   across the `Work` flow.
 *
 * **The tree is WE's containment.** A child sits under its parent the way every WE record sits in
 * its container (`WeNode.partOf`, stored as `we://child`, which AD4M calls `ad4m://has_child`). It is
 * the relation the Knowledge tree and the canvas already follow, so there is no second tree relation.
 * That is why SoA v1's `soa://rel_parent` is not carried: it would say the same thing twice.
 */
import type { BundleWorkflow } from '@we/schema-shared';

import { shape } from '../cartridge.ts';

export const MODALITIES = ['belief', 'observation', 'intention', 'vision', 'plan', 'skill'] as const;

/** The state colours of a State of Affairs tree. */
export const STATES = ['green', 'yellow', 'red', 'purple'] as const;

export const PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const;
export const SIZES = ['S', 'M', 'L'] as const;

/** The steps of the Work flow, in order. */
export const STEPS = ['Backlog', 'Ready', 'Doing', 'Review', 'Done'] as const;
export const FLOW = 'Work';

/**
 * The links SoA v1 draws between nodes. Each is many-valued and points at another node, under the
 * predicate SoA v1 names. `rel_parent` is left out on purpose (see the file's note).
 */
const RELATIONS: Array<[member: string, predicate: string, hint: string]> = [
  [
    'supports',
    'soa://rel_supports',
    'The nodes this one gives a reason to believe. Leave empty unless the speakers say so.',
  ],
  ['contradicts', 'soa://rel_contradicts', 'The nodes this one cannot be true together with.'],
  ['similar', 'soa://rel_similar', 'The nodes that say nearly the same thing in other words.'],
  ['same', 'soa://rel_same', 'The nodes that are this same state of affairs, written twice.'],
  ['requires', 'soa://rel_requires', 'The nodes that must be true first. Reads from this node to the one it needs.'],
  ['enables', 'soa://rel_enables', 'The nodes that become possible once this one is true.'],
  ['refines', 'soa://rel_refines', 'The broader node this one makes more exact.'],
  ['blocks', 'soa://rel_blocks', 'The nodes that cannot be true while this one is not.'],
];

/**
 * Who has a piece of work or carries a goal: members of the space, by DID, one person each.
 *
 * A relation to agents rather than a string. The same DID bag `WeNode.participants` and `mentions` are
 * (`target: ''`, not polymorphic: the value is an agent, not a record), so a person is named once
 * however their name is spelled, a rename follows them everywhere, and a filter lists a member once
 * rather than every distinct string anybody typed. A bot is never one of them: the views list members
 * whose profile does not say `kind: 'bot'`. A name the model staged is turned into a member's DID by
 * the host when a person keeps the suggestion (`@we/app-shell`, `interpretation/agentRelations.ts`),
 * which is why the hint asks for names and not DIDs.
 */
const PEOPLE_HINT =
  'The people who have it, one entry per person, as the transcript names them ("Alice"; the first name is enough). You are not given the members\' DIDs: when the suggestion is kept, the host matches each name to exactly one human member of the space and drops a name that matches nobody or more than one. Many entries only when two people share it. Never a group ("everyone", "all"), and never a bot. Leave empty when nobody was named.';

const PEOPLE = { target: '', cardinality: 'many' as const, polymorphic: false, interpretationHint: PEOPLE_HINT };

export const stateOfAffairShape = shape('StateOfAffair', {
  label: 'Goal',
  icon: 'flag',
  description:
    'A goal: a sentence about the world as the team wants it. It is broken down into smaller goals until the leaves are day-sized work.',
  // The AI reads the class name, so the hint keeps saying what a goal is in its terms: a StateOfAffair
  // whose modality is "intention".
  hint: 'A goal, stored as a StateOfAffair node with modality "intention": a present-tense sentence describing the world as the team wants it to be. If it is true it is green; if not, it is broken down into smaller goals until the leaves are day-sized work. Always write modality "intention" for a goal. A belief, observation, vision or plan the speakers state is a node with that modality. A single task to do is a work item, not a goal.',
  title: 'title',
  summary: 'description',
  extractable: true,
  properties: {
    title: {
      type: 'string',
      required: true,
      identity: true,
      predicate: 'soa://title',
      interpretationHint: 'The state of affairs as one present-tense sentence, written as if already true.',
    },
    modality: {
      type: 'string',
      options: [...MODALITIES],
      default: 'intention',
      predicate: 'soa://modality',
      interpretationHint:
        'How the team holds it. Exactly one of: "belief", "observation", "intention", "vision", "plan" or "skill". "intention" for a goal the team wants to reach.',
    },
    description: {
      type: 'string',
      control: 'textarea',
      predicate: 'soa://description',
      interpretationHint: 'Why it matters and how the team will know it is true, in one or two sentences.',
    },
    status: {
      type: 'string',
      options: [...STATES],
      default: 'red',
      predicate: 'soa://status',
      interpretationHint:
        'Exactly one of: "green" (true in the world, done), "yellow" (small and day-sized, ready to pick up), "red" (not true yet, and not yet sized) or "purple" (an ongoing stream, not a milestone). "red" unless the speakers say otherwise.',
    },
    confidence: {
      type: 'number',
      predicate: 'soa://confidence',
      interpretationHint:
        'How sure the speakers are that it is true or can be made true, from 0 to 1. Leave empty when not said.',
    },
    priority: {
      type: 'number',
      predicate: 'soa://priority',
      interpretationHint: 'Leave empty. The team sets it by hand; a bigger number is more important.',
    },
    tags: {
      type: 'string',
      predicate: 'soa://tags',
      interpretationHint: 'Words that group nodes, separated by commas. Leave empty unless the speakers use them.',
    },
    source: {
      type: 'string',
      predicate: 'soa://source',
      interpretationHint: 'Where the node came from, such as a call or a document. Leave empty.',
    },
  },
  relations: {
    // Who carries this node. SoA v1's `soa://assignee`, now many-valued and a member's DID.
    assignees: { ...PEOPLE, predicate: 'soa://assignee' },
    // The tree: containment, the relation the Knowledge tree and the canvas follow. A child is a
    // smaller node or a work item.
    children: {
      target: '',
      cardinality: 'many',
      containment: true,
      ordered: true,
      interpretationHint:
        'Smaller states of affairs, and work items, that together make this one true. Set by where a record is filed, not by name.',
    },
    ...Object.fromEntries(
      RELATIONS.map(([member, predicate, hint]) => [
        member,
        { target: 'StateOfAffair', cardinality: 'many' as const, predicate, interpretationHint: hint },
      ]),
    ),
  },
});

export const workItemShape = shape('WorkItem', {
  label: 'Work item',
  icon: 'check-square',
  description:
    'One piece of work under a goal. It moves across the Work flow and can link to an issue or pull request on any host.',
  hint: 'A piece of work the speakers say needs doing and is not done yet: "we need to…", "I will…", "someone should…". Small enough for one person to take on in about a day or a few. A goal the team wants to reach is a goal, not a work item.',
  title: 'title',
  summary: 'description',
  extractable: true,
  properties: {
    title: {
      type: 'string',
      required: true,
      identity: true,
      interpretationHint: 'The work, as a short imperative that starts with a verb.',
    },
    description: {
      type: 'string',
      control: 'textarea',
      interpretationHint: 'What done looks like, in a sentence or two.',
    },
    priority: {
      type: 'string',
      options: [...PRIORITIES],
      default: 'medium',
      interpretationHint:
        'Exactly one of: "urgent", "high", "medium" or "low". "medium" unless the speakers say otherwise.',
    },
    rank: {
      type: 'number',
      interpretationHint: 'Leave empty. The backlog sets the order by hand.',
    },
    size: {
      type: 'string',
      options: [...SIZES],
      interpretationHint: '"S" is under a day, "M" is a few days, "L" is a week or more. Empty when not said.',
    },
    due: {
      type: 'string',
      control: 'date',
      interpretationHint: 'The date it should be done by, as YYYY-MM-DD. Empty when not said.',
    },
    link: {
      type: 'string',
      control: 'url',
      interpretationHint:
        'The full address of the issue or pull request, on any host, when the speakers give one. Empty otherwise.',
    },
  },
  relations: {
    owners: PEOPLE,
  },
});

/** How a piece of work goes from an idea to done. */
export const workFlow: BundleWorkflow = {
  name: FLOW,
  entities: ['WorkItem'],
  hint: 'How a piece of work goes from an idea to done.',
  states: [
    { name: 'Backlog', hint: 'Planned under a node, not yet picked up.' },
    { name: 'Ready', hint: 'Clear enough to start.' },
    { name: 'Doing', hint: 'Somebody is working on it.' },
    { name: 'Review', hint: 'Built, and waiting for a second pair of eyes.' },
    { name: 'Done', hint: 'Reviewed and merged.' },
  ],
  transitions: [
    { from: 'Backlog', to: 'Ready', name: 'Make ready' },
    { from: 'Ready', to: 'Doing', name: 'Start' },
    { from: 'Doing', to: 'Review', name: 'Ask for review' },
    { from: 'Review', to: 'Done', name: 'Finish' },
    { from: 'Review', to: 'Doing', name: 'Send back' },
  ],
};
