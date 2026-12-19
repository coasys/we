/**
 * Invented data for the views and their tests: a team of three planning an open beta. Test data only.
 *
 * One tree, written the way it is read: a goal, the goals and work items under it. `flatten` turns it
 * into the two lists the views query — states of affairs and work items — each with `partOf`, the
 * container it sits in, which is how WE reads containment.
 */
import type { FixtureAgent, FixtureRecord } from '@we/template-fixtures';

import type { STEPS } from './model.ts';

const REPO = 'https://github.com/example/app';
const issue = (n: number) => `${REPO}/issues/${n}`;
const pull = (n: number) => `${REPO}/pull/${n}`;

/** The members of the sample space. Work is owned by their DIDs, never by a name. */
export const ALICE = 'did:pm:alice';
export const BOB = 'did:pm:bob';
export const CAROL = 'did:pm:carol';
/** A bot in the space: it posts build results and is never an owner. */
export const HEX = 'did:pm:hex';

export const agents: FixtureAgent[] = [
  { did: ALICE, firstName: 'Alice', handle: 'alice', bio: 'Identity and calls.' },
  { did: BOB, firstName: 'Bob', handle: 'bob', bio: 'Devices and release notes.' },
  { did: CAROL, firstName: 'Carol', handle: 'carol', bio: 'Recovery and the board.' },
  { did: HEX, firstName: 'Hex', handle: 'hex', bio: 'Posts the build results.', kind: 'bot' },
];

type Step = (typeof STEPS)[number];

interface Item {
  item: true;
  title: string;
  priority: 'urgent' | 'high' | 'medium' | 'low';
  size?: 'S' | 'M' | 'L';
  /** The members who have it, by DID: one person each, two where the work is shared. */
  owners?: string[];
  due?: string;
  link?: string;
  /** Where it stands in the Work flow. */
  at: Step;
  description?: string;
}

interface Goal {
  title: string;
  description: string;
  children: Array<Goal | Item>;
}

const isItem = (node: Goal | Item): node is Item => 'item' in node;

export const PLAN: Goal = {
  title: 'Launch the open beta',
  description: 'Anyone can make a space, join with a link and plan their work in it by Friday 18 December.',
  children: [
    {
      title: 'Identity works on every device',
      description: 'A person signs in and finds their spaces on a new phone in under a minute.',
      children: [
        {
          item: true,
          title: 'Sign in with a passkey on a new phone',
          priority: 'urgent',
          size: 'M',
          owners: [ALICE],
          due: '2026-12-15',
          link: issue(12),
          at: 'Doing',
          description: 'Passkey sign-in works on iOS and Android without typing a password.',
        },
        {
          item: true,
          title: 'Link a second device from a QR code',
          priority: 'high',
          size: 'M',
          owners: [BOB],
          due: '2026-12-16',
          link: pull(47),
          at: 'Review',
          description: 'The new device scans a code on the first one and joins the same identity.',
        },
        {
          item: true,
          title: 'Recover an account with twelve words',
          priority: 'high',
          size: 'L',
          owners: [CAROL],
          due: '2026-12-17',
          link: issue(21),
          at: 'Ready',
        },
        { item: true, title: 'Name each linked device', priority: 'low', size: 'S', link: issue(30), at: 'Backlog' },
      ],
    },
    {
      title: 'People can talk in a space',
      description: 'A call in a space is written down, and what the team decides becomes records.',
      children: [
        {
          item: true,
          title: 'Join a call from a shared link',
          priority: 'high',
          size: 'S',
          owners: [BOB],
          due: '2026-12-11',
          link: pull(41),
          at: 'Done',
        },
        {
          item: true,
          title: 'Show who is speaking',
          priority: 'medium',
          size: 'S',
          owners: [CAROL],
          due: '2026-12-11',
          link: pull(44),
          at: 'Done',
        },
        {
          item: true,
          title: 'Write the call down as a transcript',
          priority: 'urgent',
          size: 'L',
          owners: [ALICE],
          due: '2026-12-14',
          link: issue(18),
          at: 'Doing',
        },
        {
          item: true,
          title: 'Find records in what was said',
          priority: 'medium',
          size: 'M',
          owners: [CAROL],
          due: '2026-12-17',
          at: 'Ready',
        },
      ],
    },
    {
      title: 'Teams can plan their work',
      description: 'A team breaks a goal into work items, ranks them and moves them across a board.',
      children: [
        {
          title: 'Goals as a tree',
          description: 'Where the team stands reads at a glance, to any depth.',
          children: [
            {
              item: true,
              title: 'Draw goals as a tree on the canvas',
              priority: 'high',
              size: 'M',
              owners: [ALICE],
              due: '2026-12-16',
              link: issue(52),
              at: 'Doing',
            },
            {
              item: true,
              title: 'Roll progress up to each goal',
              priority: 'medium',
              size: 'S',
              owners: [BOB],
              due: '2026-12-16',
              at: 'Ready',
            },
            { item: true, title: 'Add a goal or work item under a goal', priority: 'high', size: 'S', at: 'Backlog' },
          ],
        },
        {
          title: 'A board for the work',
          description: 'Work items sit in columns by step and carry their link.',
          children: [
            {
              item: true,
              title: 'Show a work item’s link on its card',
              priority: 'medium',
              size: 'S',
              owners: [CAROL],
              due: '2026-12-17',
              link: pull(55),
              at: 'Review',
            },
            {
              item: true,
              title: 'Filter the board by goal',
              priority: 'low',
              size: 'S',
              link: issue(58),
              at: 'Backlog',
            },
          ],
        },
      ],
    },
    {
      title: 'Launch day is ready',
      description: 'Everything a new person reads on Friday is true and in one place.',
      children: [
        {
          item: true,
          title: 'Write the release notes',
          priority: 'medium',
          size: 'S',
          owners: [BOB],
          due: '2026-12-17',
          link: issue(63),
          at: 'Backlog',
        },
        {
          item: true,
          title: 'Check the invite link on a fresh phone',
          priority: 'urgent',
          size: 'S',
          owners: [ALICE],
          due: '2026-12-17',
          link: issue(64),
          at: 'Backlog',
        },
      ],
    },
  ],
};

export interface GoalRow {
  id: string;
  title: string;
  description: string;
  partOf?: { id: string };
}

export interface ItemRow {
  id: string;
  title: string;
  description: string;
  priority: string;
  size: string;
  owners: string[];
  due: string;
  link: string;
  rank: number;
  partOf: { id: string };
  /** The step the item is at. */
  at: Step;
}

/** The tree as the two flat lists the views read, ids by walk order. */
export function flatten(plan: Goal = PLAN): { goals: GoalRow[]; items: ItemRow[] } {
  const goals: GoalRow[] = [];
  const items: ItemRow[] = [];
  const walk = (goal: Goal, parent: string | undefined) => {
    const id = `soa-${goals.length + 1}`;
    goals.push({ id, title: goal.title, description: goal.description, ...(parent ? { partOf: { id: parent } } : {}) });
    for (const child of goal.children) {
      if (isItem(child)) {
        items.push({
          id: `work-${items.length + 1}`,
          title: child.title,
          description: child.description ?? '',
          priority: child.priority,
          size: child.size ?? '',
          owners: child.owners ?? [],
          due: child.due ?? '',
          link: child.link ?? '',
          rank: items.length + 1,
          partOf: { id },
          at: child.at,
        });
      } else walk(child, id);
    }
  };
  walk(plan, undefined);
  return { goals, items };
}

/**
 * The same data as fixture records, for a preview space: each goal lists what sits under it as its
 * `children`, which is how containment is written.
 */
export function records(plan: Goal = PLAN): FixtureRecord[] {
  const { goals, items } = flatten(plan);
  const under = (parent: string) => [
    ...goals.filter((g) => g.partOf?.id === parent).map((g) => g.id),
    ...items.filter((w) => w.partOf.id === parent).map((w) => w.id),
  ];
  return [
    ...goals.map((goal) => ({
      entity: 'StateOfAffair',
      id: goal.id,
      fields: { title: goal.title, description: goal.description, modality: 'intention', status: 'red' },
      relations: { children: under(goal.id) },
      author: agents[0].did,
      createdAt: '2026-12-01T10:00',
    })),
    ...items.map(({ id, title, description, priority, size, owners, due, link, rank }) => ({
      entity: 'WorkItem',
      id,
      fields: { title, description, priority, size, due, link, rank },
      relations: { owners },
      author: agents[0].did,
      createdAt: '2026-12-02T10:00',
    })),
  ];
}
