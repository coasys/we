/**
 * Record the kernels' vectors: each case's input, run through the kernel, written beside it as JSON.
 *
 * A second host implements a kernel against these files, so they are the kernel's contract as much
 * as its code is. The app-shell tests replay them; a change that alters an answer fails there until
 * this is run again and the diff to the vectors is reviewed as the behaviour change it is.
 *
 *   pnpm --filter @we/app-shell record:kernels
 */
import { writeFileSync } from 'node:fs';

import type { WorkflowDefinition } from '@we/backend-shared';

import { arrangeBoard, type BoardArrangementInput } from '../src/shared/kernels/boardArrangement';
import { connectionKey } from '../src/shared/kernels/connectionKey';
import * as dockLayout from '../src/shared/kernels/dockLayout';
import { recordCatalog, type RecordCatalogInput } from '../src/shared/kernels/recordCatalog';
import { spaceOrder, type SpaceOrderInput } from '../src/shared/kernels/spaceOrder';
import { taskStatusRefusal, type TaskStatusWriteInput } from '../src/shared/kernels/taskStatusWrite';
import { isUnder, rowFor, type RowInput, seatInRow } from '../src/shared/kernels/treeRanks';
import { unreadContainerIds, type UnreadContainersInput } from '../src/shared/kernels/unreadContainers';
import {
  type InvolvementKindOrderInput,
  orderInvolvementKinds,
  orderTaskStates,
  type TaskStateOrderInput,
} from '../src/shared/kernels/vocabularyOrder';
import { finalStates, toDefinition, toLanes, walkOf, type WorkflowLanes } from '../src/shared/kernels/workflowLanes';
import { askScenario, dockLayoutScenarios } from './dockLayoutCases';

const out = (name: string) => new URL(`../src/shared/kernels/vectors/${name}.json`, import.meta.url);
const asJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

// ── Board arrangement ─────────────────────────────────────────────────────────

const states = [
  { slug: 'todo', name: 'To do', semantic: 'open' },
  { slug: 'doing', name: 'Doing', semantic: 'active' },
  { slug: 'done', name: 'Done', semantic: 'done' },
  { slug: 'parked', name: 'Parked', semantic: 'cancelled', retired: true },
];
const t1 = { id: 't1', status: 'todo' };
const t2 = { id: 't2', status: 'doing' };
const t3 = { id: 't3', status: 'done' };
const t4 = { id: 't4', status: 'archived' };
const t5 = { id: 't5', status: 'todo' };
const columns = [
  { id: 'c-todo', slug: 'todo', arranges: ['t5', 't1'] },
  { id: 'c-doing', slug: 'doing', title: 'In progress', arranges: [] },
  { id: 'c-lane', title: 'Thursday', arranges: ['t3'] },
];

const boardCases: { name: string; input: BoardArrangementInput }[] = [
  { name: 'no board record yet', input: { board: null, columns, records: [t1], states } },
  {
    name: 'a gathering board: bound columns, a lane, unplaced work',
    input: {
      board: { id: 'b', children: ['c-todo', 'c-doing', 'c-lane'], gathers: 'space' },
      columns,
      records: [t1, t2, t3, t4, t5],
      states,
    },
  },
  {
    name: 'a made board draws only what it arranges, itself included',
    input: {
      board: { id: 'b', children: ['c-todo', 'c-doing'], arranges: ['t4'] },
      columns,
      records: [t1, t2, t3, t4, t5],
      states,
    },
  },
  {
    name: 'a stale hint falls back to the column the state names',
    input: {
      board: { id: 'b', children: ['c-todo', 'c-doing'], gathers: 'space' },
      columns: [
        { id: 'c-todo', slug: 'todo', arranges: ['t2'] },
        { id: 'c-doing', slug: 'doing', arranges: [] },
      ],
      records: [t2],
      states,
    },
  },
  {
    name: 'a dangling child and hydrated children',
    input: {
      board: { id: 'b', children: [{ id: 'c-todo' }, 'gone'], gathers: 'space' },
      columns,
      records: [t1],
      states,
    },
  },
  {
    name: 'statuses and orders substitute for what is stored',
    input: {
      board: { id: 'b', children: ['c-todo', 'c-doing'], gathers: 'space' },
      columns,
      records: [t1, t2, t5],
      states,
      statuses: { t1: 'doing' },
      orders: { b: { children: ['c-doing', 'c-todo'] }, 'c-doing': { arranges: ['t1', 't2'] } },
    },
  },
];

// ── Tree ranks ────────────────────────────────────────────────────────────────

const seatCases: { name: string; input: { row: { id: string; rank?: number }[]; card: string; index: number } }[] = [
  {
    name: 'seatInRow: a midpoint in a cleanly ranked row',
    input: {
      row: [
        { id: 'a', rank: 1024 },
        { id: 'b', rank: 2048 },
      ],
      card: 'x',
      index: 1,
    },
  },
  { name: 'seatInRow: a step past the end', input: { row: [{ id: 'a', rank: 1024 }], card: 'x', index: 1 } },
  {
    name: 'seatInRow: never zero, so the row is renumbered',
    input: {
      row: [
        { id: 'a', rank: 1024 },
        { id: 'b', rank: 2048 },
      ],
      card: 'x',
      index: 0,
    },
  },
  {
    name: 'seatInRow: an unranked card renumbers the row as shown',
    input: { row: [{ id: 'a', rank: 1024 }, { id: 'b' }, { id: 'c', rank: 4096 }], card: 'x', index: 2 },
  },
  { name: 'seatInRow: an empty row', input: { row: [], card: 'x', index: 0 } },
];

const rowCases: { name: string; input: RowInput }[] = [
  {
    name: 'rowFor: the order the drop reported',
    input: {
      card: 'x',
      siblings: ['a', 'b', 'c'],
      ranks: { c: 1024, b: 2048 },
      order: ['b', 'stranger', 'x', 'a'],
      into: 'sibling',
      target: 'b',
    },
  },
  {
    name: 'rowFor: a drop on a parent goes last',
    input: { card: 'x', siblings: ['b', 'a'], ranks: { a: 1024 }, into: 'child', target: 'p' },
  },
  {
    name: 'rowFor: before a sibling',
    input: { card: 'x', siblings: ['a', 'b'], ranks: { a: 1024, b: 2048 }, into: 'sibling', target: 'b', before: true },
  },
];

const underCases: { name: string; input: { candidate: string; card: string; parentOf: Record<string, string> } }[] = [
  { name: 'isUnder: a grandchild', input: { candidate: 'c', card: 'a', parentOf: { c: 'b', b: 'a' } } },
  { name: 'isUnder: an ancestor is not under', input: { candidate: 'a', card: 'c', parentOf: { c: 'b', b: 'a' } } },
  { name: 'isUnder: a loop ends the walk', input: { candidate: 'a', card: 'z', parentOf: { a: 'b', b: 'a' } } },
];

// ── Connection keys ───────────────────────────────────────────────────────────

const keyCases: { name: string; input: { source: string; target: string; label?: unknown } }[] = [
  { name: 'two titles and a label', input: { source: 'Launch', target: 'Guide', label: 'depends on' } },
  { name: 'every part trimmed', input: { source: ' Launch ', target: 'Guide  ', label: '  depends on ' } },
  { name: 'no label leaves no colon', input: { source: 'Launch', target: 'Guide' } },
  { name: 'an empty label is no label', input: { source: 'Launch', target: 'Guide', label: '' } },
  { name: 'a blank label is no label', input: { source: 'Launch', target: 'Guide', label: '   ' } },
  { name: 'a label that is not text is no label', input: { source: 'Launch', target: 'Guide', label: 3 } },
  { name: 'an end with no title falls back to its id', input: { source: 'task-1', target: 'Guide', label: 'blocks' } },
  { name: 'a colon inside a title is kept', input: { source: 'Phase: one', target: 'Guide', label: 'part of' } },
];

writeFileSync(
  out('connectionKey'),
  `${JSON.stringify(
    keyCases.map((c) => ({
      name: c.name,
      input: c.input,
      output: connectionKey(c.input.source, c.input.target, c.input.label),
    })),
    null,
    2,
  )}\n`,
);
writeFileSync(
  out('boardArrangement'),
  `${JSON.stringify(
    boardCases.map((c) => ({ name: c.name, input: c.input, output: asJson(arrangeBoard(c.input)) })),
    null,
    2,
  )}\n`,
);
writeFileSync(
  out('treeRanks'),
  `${JSON.stringify(
    [
      ...seatCases.map((c) => ({
        name: c.name,
        fn: 'seatInRow',
        input: c.input,
        output: asJson(seatInRow(c.input.row, c.input.card, c.input.index)),
      })),
      ...rowCases.map((c) => ({ name: c.name, fn: 'rowFor', input: c.input, output: asJson(rowFor(c.input)) })),
      ...underCases.map((c) => ({
        name: c.name,
        fn: 'isUnder',
        input: c.input,
        output: isUnder(c.input.candidate, c.input.card, c.input.parentOf),
      })),
    ],
    null,
    2,
  )}\n`,
);
// ── Vocabulary order ──────────────────────────────────────────────────────────

const todo = { id: 's-todo', slug: 'todo', name: 'To do', semantic: 'open' };
const doing = { id: 's-doing', slug: 'doing', name: 'Doing', semantic: 'active' };
const stuck = { id: 's-stuck', slug: 'stuck', name: 'Stuck', semantic: 'blocked' };
const done = { id: 's-done', slug: 'done', name: 'Done', semantic: 'done' };
const parked = { id: 's-parked', slug: 'parked', name: 'Parked', semantic: 'cancelled', retired: true };

const taskStateCases: { name: string; input: TaskStateOrderInput }[] = [
  {
    name: 'orderTaskStates: no order, so by what each counts as',
    input: { states: [parked, done, stuck, doing, todo] },
  },
  {
    name: 'orderTaskStates: the community order, whole',
    input: { states: [todo, doing, done, parked], order: ['s-done', 's-parked', 's-todo', 's-doing'] },
  },
  {
    name: 'orderTaskStates: a partial order, the rest after it by what each counts as',
    input: { states: [todo, doing, stuck, done], order: ['s-done', 's-gone', 's-doing'] },
  },
  {
    name: 'orderTaskStates: states counting the same, by slug then id',
    input: {
      states: [
        { id: 'b', slug: 'review', semantic: 'active' },
        { id: 'a', slug: 'review', semantic: 'active' },
        { id: 'c', slug: 'building', semantic: 'active' },
        { id: 'd', slug: 'Zebra', semantic: 'active' },
      ],
    },
  },
  {
    name: 'orderTaskStates: defaults for what a record does not hold',
    input: {
      states: [
        { id: 'n1', name: 'In Review!' },
        { id: 'n2', slug: 'odd', semantic: 'paused', approvals: 0, approverKind: 3, color: null },
        { id: 'n3', slug: 'gate', name: 'Gate', semantic: 'done', approvals: 99.7, approverKind: 'reviewer' },
        {
          id: 'n4',
          slug: 'proof',
          semantic: 'done',
          evidence: [
            { entity: 'TextBlock', via: 'responses', min: 2.5 },
            { entity: 'CollectionBlock', where: { kind: 'reply', bad: { nested: true } }, min: 0 },
            { via: 'responses' },
            null,
          ],
        },
        { id: 'n5', slug: 'text-evidence', evidence: '[{"entity":"TextBlock"}]' },
      ],
    },
  },
  {
    name: 'orderTaskStates: a retired state is listed and not offered',
    input: { states: [todo, parked, done] },
  },
];

const shepherd = { id: 'k-shepherd', slug: 'shepherd', name: 'Shepherd', semantic: 'reviewing' };
const involvementCases: { name: string; input: InvolvementKindOrderInput }[] = [
  {
    name: 'orderInvolvementKinds: by what each means, then slug, then id',
    input: {
      kinds: [
        { id: 'k-going', slug: 'going', name: 'Going', semantic: 'committed', reflexive: true },
        shepherd,
        { id: 'k-no', slug: 'not-going', name: 'Not going', semantic: 'declined', reflexive: true },
        { id: 'k-rev-2', slug: 'reviewer', name: 'Reviewer', semantic: 'reviewing' },
        { id: 'k-rev-1', slug: 'reviewer', name: 'Second reviewer', semantic: 'reviewing' },
        { id: 'k-assignee', slug: 'assignee', name: 'Assignee', semantic: 'responsible' },
        { id: 'k-maybe', slug: 'maybe', name: 'Maybe', semantic: 'interested', reflexive: true },
      ],
    },
  },
  {
    name: 'orderInvolvementKinds: appliesTo as a list, as a comma string, and empty',
    input: {
      kinds: [
        { id: 'k-1', slug: 'assignee', appliesTo: ['TaskBlock', ' EventBlock', ''] },
        { id: 'k-2', slug: 'going', semantic: 'committed', appliesTo: 'EventBlock, CollectionBlock,' },
        { id: 'k-3', slug: 'watcher', semantic: 'interested', appliesTo: [] },
        { id: 'k-4', slug: 'helper', semantic: 'interested', appliesTo: '' },
      ],
    },
  },
  {
    name: 'orderInvolvementKinds: a kind with no slug is left out, one whose name gives one is not',
    input: {
      kinds: [
        { id: 'k-none', name: '' },
        { id: 'k-symbols', name: '!!!' },
        { id: 'k-named', name: 'Second Pair of Eyes', semantic: 'something else' },
        shepherd,
      ],
    },
  },
  {
    name: 'orderInvolvementKinds: a retired kind is listed and not offered',
    input: { kinds: [shepherd, { id: 'k-old', slug: 'owner', semantic: 'responsible', retired: true }] },
  },
];

writeFileSync(
  out('vocabularyOrder'),
  `${JSON.stringify(
    [
      ...taskStateCases.map((c) => ({
        name: c.name,
        fn: 'orderTaskStates',
        input: c.input,
        output: asJson(orderTaskStates(c.input)),
      })),
      ...involvementCases.map((c) => ({
        name: c.name,
        fn: 'orderInvolvementKinds',
        input: c.input,
        output: asJson(orderInvolvementKinds(c.input)),
      })),
    ],
    null,
    2,
  )}\n`,
);

// ── Record catalog ────────────────────────────────────────────────────────────

/*
  A small core in place of WE's manifest, so each case reads on its own: a task with a form and a
  status drawn from a community vocabulary, a text block made in the composer, a divider that can be
  shown and not made, a connection, and the space itself.
*/
const catalogCore = {
  entities: {
    TaskBlock: {
      blockable: true,
      extractable: true,
      interpretationHint: 'A piece of work somebody said will be done.',
      description: 'Something to do',
      authoring: { fields: ['title', 'status'] },
      properties: {
        title: { type: 'string', required: true },
        status: { type: 'string', options: ['todo', 'doing', 'done'], vocabulary: 'taskState' },
        notes: { type: 'string', control: 'textarea' },
      },
      relations: {},
    },
    TextBlock: { blockable: true, composed: true, properties: { text: { type: 'string' } }, relations: {} },
    DividerBlock: { blockable: true, properties: {}, relations: {} },
    Relationship: {
      extractable: true,
      properties: { label: { type: 'string' }, key: { type: 'string', identity: true } },
      relations: {},
    },
    Space: { properties: { name: { type: 'string' } }, relations: {} },
  },
  icons: { TaskBlock: 'check-square', TextBlock: 'text-t' },
} as unknown as RecordCatalogInput['core'];

const sightingShape = {
  name: 'Sighting',
  icon: 'binoculars',
  description: 'Something seen',
  problems: [],
  manifest: {
    version: '1',
    entities: {
      Sighting: {
        extractable: true,
        properties: { place: { type: 'string' }, photo: { type: 'string', format: 'file' } },
        relations: {},
      },
    },
  },
} as unknown as NonNullable<RecordCatalogInput['shapes']>[number];

const foreignEntry = (name: string, interpretationHint?: string) =>
  ({
    name,
    targetClass: `https://example.org/${name}`,
    properties: [
      { name: 'title', type: 'string' },
      { name: 'link', type: 'uri' },
      { name: 'owner', type: 'string', relatedEntity: 'Person' },
    ],
    ...(interpretationHint ? { interpretationHint } : {}),
  }) as unknown as NonNullable<RecordCatalogInput['declared']>[number];

const catalogCases: { name: string; input: RecordCatalogInput }[] = [
  { name: 'core only', input: { core: catalogCore } },
  {
    name: "a space model shadowing a core name, beside a module's model and a shape that did not stand",
    input: {
      core: catalogCore,
      modules: { PollBlock: { blockable: true, properties: { question: { type: 'string' } }, relations: {} } },
      shapes: [
        sightingShape,
        {
          name: 'TaskBlock',
          icon: 'kanban',
          problems: [],
          manifest: {
            version: '1',
            entities: { TaskBlock: { properties: { summary: { type: 'string' } }, relations: {} } },
          },
        },
        { name: 'Broken', icon: '', problems: ['definition document missing or unreadable'], manifest: null },
      ] as RecordCatalogInput['shapes'],
      registered: ['PollBlock'],
    },
  },
  {
    name: 'a foreign class with and without an interpretation hint, and WE plumbing the dataset holds',
    input: {
      core: catalogCore,
      declared: [foreignEntry('Recipe', 'A dish somebody describes.'), foreignEntry('Channel'), foreignEntry('Space')],
    },
  },
  {
    name: 'a shadowed foreign class',
    input: {
      core: catalogCore,
      shapes: [sightingShape],
      declared: [foreignEntry('Recipe', 'A dish.'), foreignEntry('TaskBlock'), foreignEntry('Sighting')],
      registered: ['Recipe'],
    },
  },
  {
    name: "presentation layered: the space's key over each model's own",
    input: {
      core: catalogCore,
      shapes: [sightingShape],
      typeStyles: {
        TaskBlock: { display: { summary: 'notes' }, controls: { title: 'textarea' } },
        Sighting: { display: { title: 'place', media: 'photo' }, authoring: ['place'] },
      },
    },
  },
  {
    name: "TaskBlock.status with the community's own states",
    input: { core: catalogCore, vocabularies: { taskState: ['backlog', 'doing', 'blocked', 'shipped'] } },
  },
  {
    // A reader's alphabet would put 'apple' first and 'Éclair' beside 'Eel'; code points put capitals
    // first and an accented letter after every unaccented one, the same on every host.
    name: 'labels in code-point order, not a language’s',
    input: {
      core: catalogCore,
      shapes: ['apple', 'Zebra', 'Éclair', 'Banana'].map((name) => ({
        name,
        icon: '',
        problems: [],
        manifest: { version: '1', entities: { [name]: { properties: { title: { type: 'string' } }, relations: {} } } },
      })) as RecordCatalogInput['shapes'],
    },
  },
];

writeFileSync(
  out('recordCatalog'),
  `${JSON.stringify(
    catalogCases.map((c) => ({ name: c.name, input: c.input, output: asJson(recordCatalog(c.input)) })),
    null,
    2,
  )}\n`,
);

// ── Workflow lanes ────────────────────────────────────────────────────────────

const workflowBase = { name: 'Review', entities: ['TaskBlock'], hint: 'How a change is reviewed.' };
const step = (name: string) => ({ name });
const move = (from: string, to: string, name?: string) => ({ from, to, ...(name ? { name } : {}) });

/** A main line, a branch that rejoins, a branch that ends, and one move nothing else covers. */
const branched: WorkflowLanes = {
  rule: 'next',
  lanes: [
    { states: ['draft', 'review', 'approved', 'published'] },
    { states: ['changes'], leaves: 'review', rejoins: 'review' },
    { states: ['withdrawn'], leaves: 'draft' },
  ],
  exceptions: [move('published', 'draft', 'reopen')],
};
const definitions: { name: string; definition: WorkflowDefinition }[] = [
  {
    name: 'a straight line',
    definition: {
      ...workflowBase,
      states: ['todo', 'doing', 'done'].map(step),
      transitions: [move('todo', 'doing'), move('doing', 'done')],
    },
  },
  {
    name: 'a line with a way back',
    definition: {
      ...workflowBase,
      states: ['todo', 'doing', 'done'].map(step),
      transitions: [move('todo', 'doing'), move('doing', 'done'), move('doing', 'todo')],
    },
  },
  {
    name: 'every state to every other',
    definition: {
      ...workflowBase,
      states: ['a', 'b', 'c'].map(step),
      transitions: [move('a', 'b'), move('a', 'c'), move('b', 'a'), move('b', 'c'), move('c', 'a'), move('c', 'b')],
    },
  },
  {
    name: 'branches that rejoin and end, and an exception',
    definition: toDefinition(workflowBase, branched, { approved: { hint: 'Two people agree.' } }),
  },
  {
    name: 'a hand-written definition that does not read back as lanes',
    definition: {
      ...workflowBase,
      states: ['b', 'a', 'c'].map(step),
      transitions: [move('a', 'b'), move('b', 'c'), move('c', 'b')],
    },
  },
  { name: 'no states at all', definition: { ...workflowBase, states: [], transitions: [] } },
];

const walkCases: { name: string; state: string | null }[] = [
  { name: 'not started', state: null },
  { name: 'on the main line', state: 'approved' },
  { name: 'on a branch that rejoins', state: 'changes' },
  { name: 'on a branch that ends', state: 'withdrawn' },
  { name: 'in a state the definition no longer has', state: 'gone' },
];
const branchedDefinition = toDefinition(workflowBase, branched, {});

writeFileSync(
  out('workflowLanes'),
  `${JSON.stringify(
    [
      {
        name: 'toDefinition: branches that rejoin and end, and an exception',
        fn: 'toDefinition',
        input: { base: workflowBase, model: branched, states: { approved: { hint: 'Two people agree.' } } },
        output: asJson(toDefinition(workflowBase, branched, { approved: { hint: 'Two people agree.' } })),
      },
      {
        name: 'toDefinition: every state to every other, whatever the lanes say',
        fn: 'toDefinition',
        input: {
          base: { name: 'Board', entities: ['TaskBlock'] },
          model: { rule: 'any', lanes: [{ states: ['a', 'b', 'c'] }], exceptions: [move('a', 'b', 'duplicate')] },
          states: {},
        },
        output: asJson(
          toDefinition(
            { name: 'Board', entities: ['TaskBlock'] },
            { rule: 'any', lanes: [{ states: ['a', 'b', 'c'] }], exceptions: [move('a', 'b', 'duplicate')] },
            {},
          ),
        ),
      },
      ...definitions.map((c) => ({
        name: `toLanes: ${c.name}`,
        fn: 'toLanes',
        input: { definition: c.definition },
        output: asJson(toLanes(c.definition)),
      })),
      ...definitions.map((c) => ({
        name: `finalStates: ${c.name}`,
        fn: 'finalStates',
        input: { definition: c.definition },
        output: finalStates(c.definition),
      })),
      ...walkCases.map((c) => ({
        name: `walkOf: ${c.name}`,
        fn: 'walkOf',
        input: { definition: branchedDefinition, model: branched, state: c.state },
        output: asJson(walkOf(branchedDefinition, branched, c.state)),
      })),
    ],
    null,
    2,
  )}\n`,
);

// ── Task status writes ────────────────────────────────────────────────────────

const agreementStates = {
  status: 'enabled' as const,
  states: [
    { slug: 'todo', name: 'To do', needsAgreement: false },
    { slug: 'doing', name: 'Doing', needsAgreement: false },
    { slug: 'review', name: 'Review', needsAgreement: true },
    { slug: 'done', name: 'Done', needsAgreement: true },
  ],
};
const statusEdit = (status: string, extra: Partial<TaskStatusWriteInput> = {}): TaskStatusWriteInput => ({
  action: 'TaskBlock.edit',
  kind: 'edit',
  data: { status },
  before: { status: 'todo', title: 'Ship it' },
  stateField: 'status',
  workflow: agreementStates,
  agreed: undefined,
  ...extra,
});
const statusCreate = (status: string, extra: Partial<TaskStatusWriteInput> = {}): TaskStatusWriteInput => ({
  action: 'TaskBlock.create',
  kind: 'create',
  data: { title: 'Ship it', status },
  before: null,
  stateField: 'status',
  workflow: agreementStates,
  agreed: undefined,
  ...extra,
});

const taskStatusCases: { name: string; input: TaskStatusWriteInput }[] = [
  {
    name: 'disabled: an edit into any state passes',
    input: statusEdit('done', { workflow: { status: 'disabled' } }),
  },
  {
    name: 'unknown: an edit that changes the state is refused as unreadable',
    input: statusEdit('doing', { workflow: { status: 'unknown' } }),
  },
  {
    name: 'unknown: an edit of another field passes',
    input: statusEdit('todo', { data: { title: 'Ship it today' }, workflow: { status: 'unknown' } }),
  },
  {
    name: 'unknown: re-writing the state the record holds passes',
    input: statusEdit('todo', { workflow: { status: 'unknown' } }),
  },
  {
    name: 'unknown: a create with a state is refused as unreadable',
    input: statusCreate('todo', { workflow: { status: 'unknown' } }),
  },
  { name: 'enabled: a create at a state that asks for nothing passes', input: statusCreate('todo') },
  { name: 'enabled: a create into a state that asks for agreement is refused', input: statusCreate('review') },
  { name: 'enabled: an edit of another field passes', input: statusEdit('todo', { data: { title: 'Ship it today' } }) },
  { name: 'enabled: an edit to the state the record holds passes', input: statusEdit('todo') },
  {
    name: 'enabled: an edit back to an agreement state the record already holds passes',
    input: statusEdit('review', { before: { status: 'review' } }),
  },
  { name: 'enabled: an edit into a state that asks for nothing passes', input: statusEdit('doing') },
  { name: 'enabled: an edit into an agreement state nobody agreed to is refused', input: statusEdit('review') },
  {
    name: 'enabled: an edit into the agreement state the workflow has the record in passes',
    input: statusEdit('review', { agreed: 'review' }),
  },
  {
    name: 'enabled: an edit into an agreement state the workflow has the record elsewhere is refused',
    input: statusEdit('review', { agreed: 'doing' }),
  },
  {
    name: 'enabled: a state that asks only for something to be there still asks',
    input: statusEdit('proof', {
      workflow: { status: 'enabled', states: [{ slug: 'proof', name: 'Proven', needsAgreement: true }] },
    }),
  },
  { name: 'enabled: a state the space does not have asks for nothing', input: statusEdit('archived') },
  { name: 'enabled: clearing the state passes', input: statusEdit('') },
  {
    name: 'an entity with no state field: every write passes',
    input: statusEdit('review', { action: 'CollectionBlock.edit', stateField: null }),
  },
  {
    name: 'a state field by another name is the one judged',
    input: {
      ...statusEdit('review'),
      action: 'Ticket.edit',
      data: { stage: 'review' },
      before: { stage: 'todo' },
      stateField: 'stage',
    },
  },
];

writeFileSync(
  out('taskStatusWrite'),
  `${JSON.stringify(
    taskStatusCases.map((c) => ({ name: c.name, input: c.input, output: taskStatusRefusal(c.input) })),
    null,
    2,
  )}\n`,
);

// ── Unread containers ─────────────────────────────────────────────────────────

const at = (day: number, hour = 0) => `2026-09-0${day}T${String(hour).padStart(2, '0')}:00:00Z`;
const unreadCases: { name: string; input: UnreadContainersInput }[] = [
  {
    name: 'a never-opened container with something in it, and one with something newer than its marker',
    input: {
      containers: [
        { id: 'never-opened', $latestChild: { createdAt: at(2) } },
        { id: 'read-since', $latestChild: { createdAt: at(2) } },
        { id: 'new-since', $latestChild: { createdAt: at(3) } },
        { id: 'empty' },
      ],
      markers: [
        { nodeId: 'read-since', lastReadAt: at(2, 12) },
        { nodeId: 'new-since', lastReadAt: at(2, 12) },
      ],
    },
  },
  {
    name: 'a marker moved past everything leaves nothing unread',
    input: {
      containers: [
        { id: 'a', $latestChild: { createdAt: at(2) } },
        { id: 'b', $latestChild: { createdAt: at(3) } },
      ],
      markers: [
        { nodeId: 'a', lastReadAt: at(4) },
        { nodeId: 'b', lastReadAt: at(4) },
      ],
    },
  },
  {
    name: 'a reply is credited to the container its subject is part of',
    input: {
      containers: [
        { id: 'channel', $latestChild: { createdAt: at(1) } },
        { id: 'post', partOf: 'channel', $latestReply: { createdAt: at(3) } },
      ],
      markers: [
        { nodeId: 'channel', lastReadAt: at(2) },
        { nodeId: 'post', lastReadAt: at(4) },
      ],
    },
  },
  {
    name: 'partOf as a list of one and as the record',
    input: {
      containers: [
        { id: 'left', $latestChild: { createdAt: at(1) } },
        { id: 'right', $latestChild: { createdAt: at(1) } },
        { id: 'p1', partOf: ['left'], $latestReply: { createdAt: at(3) } },
        { id: 'p2', partOf: { id: 'right' }, $latestReply: { createdAt: at(3) } },
      ],
      markers: [
        { nodeId: 'left', lastReadAt: at(2) },
        { nodeId: 'right', lastReadAt: at(2) },
        { nodeId: 'p1', lastReadAt: at(4) },
        { nodeId: 'p2', lastReadAt: at(4) },
      ],
    },
  },
  {
    name: 'a marker equal to the newest is read; a time that is not text is no time',
    input: {
      containers: [
        { id: 'same', $latestChild: { createdAt: at(2) } },
        { id: 'numeric', $latestChild: { createdAt: 1757000000 } },
      ],
      markers: [{ nodeId: 'same', lastReadAt: at(2) }],
    },
  },
  {
    name: 'the order is the order the containers came in',
    input: {
      containers: [
        { id: 'z', $latestChild: { createdAt: at(1) } },
        { id: 'a', $latestChild: { createdAt: at(2) } },
        { id: 'm', $latestChild: { createdAt: at(3) } },
      ],
      markers: [],
    },
  },
];

writeFileSync(
  out('unreadContainers'),
  `${JSON.stringify(
    unreadCases.map((c) => ({ name: c.name, input: c.input, output: asJson(unreadContainerIds(c.input)) })),
    null,
    2,
  )}\n`,
);

// ── Space order ───────────────────────────────────────────────────────────────

const held = [
  { id: 'root', system: true },
  { id: 'a', sharedId: 'allotment' },
  { id: 'b' },
  { id: 'c', sharedId: 'commons' },
];
const spaceOrderCases: { name: string; input: SpaceOrderInput }[] = [
  { name: 'no stored order: as the backend lists them', input: { datasets: held } },
  {
    name: 'the stored order, the host’s own dataset left out',
    input: { datasets: held, order: ['c', 'root', 'a', 'b'] },
  },
  {
    name: 'what the order does not name follows, as listed; ids naming nothing are skipped',
    input: { datasets: held, order: ['gone', 'c'] },
  },
  { name: 'an id named twice counts where it is first named', input: { datasets: held, order: ['b', 'a', 'b'] } },
  { name: 'a stored order that is not a list of ids is no order', input: { datasets: held, order: 'c,a,b' } },
  { name: 'entries that are not ids are skipped', input: { datasets: held, order: [3, 'c', null] } },
  {
    name: 'a global space not joined leads, known by its id',
    input: { datasets: held, order: ['b', 'a'], globalSpace: 'meadow' },
  },
  {
    name: 'a global space joined takes its place in the order',
    input: { datasets: held, order: ['b', 'c', 'a'], globalSpace: 'commons' },
  },
  {
    name: 'never the marketplace',
    input: { datasets: held, order: ['c', 'a', 'b'], marketplace: 'allotment' },
  },
  {
    name: 'a global space that is the marketplace is held, so not offered again',
    input: { datasets: held, globalSpace: 'allotment', marketplace: 'allotment' },
  },
  { name: 'nothing held', input: { datasets: [], globalSpace: 'meadow' } },
];

writeFileSync(
  out('spaceOrder'),
  `${JSON.stringify(
    spaceOrderCases.map((c) => ({ name: c.name, input: c.input, output: asJson(spaceOrder(c.input)) })),
    null,
    2,
  )}\n`,
);

// ── Dock layout ───────────────────────────────────────────────────────────────

const kernel = dockLayout as unknown as Record<string, (...args: unknown[]) => unknown>;
const dockScenarios = dockLayoutScenarios().map((scenario) => {
  const answers = askScenario(scenario, (fn, args) => kernel[fn](...args));
  // JSON has no undefined: an answer of nothing is recorded as null.
  const asks = scenario.asks.map((ask, i) => ({
    ...ask,
    output: answers[i] === undefined ? null : asJson(answers[i]),
  }));
  return { ...scenario, asks };
});
/*
  One question per line, so a diff names the questions whose answers changed; formatted, the file is
  several times the size. A scenario's inputs are its own line above them.
*/
writeFileSync(
  out('dockLayout'),
  `[\n${dockScenarios
    .map(
      ({ asks, ...scenario }) =>
        `${JSON.stringify(scenario).slice(0, -1)},"asks":[\n${asks.map((ask) => `  ${JSON.stringify(ask)}`).join(',\n')}\n]}`,
    )
    .join(',\n')}\n]\n`,
);

console.log('kernel vectors recorded');
