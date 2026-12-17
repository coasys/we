/**
 * The in-memory workflow port — the semantics a surface relies on, with several agents asking.
 *
 * Several agents are one process here, so "who is signed in" is a variable the test moves between
 * calls. That is the whole reason these tests can exist without an executor: against a real backend,
 * two people agreeing on one move needs two identities sharing one dataset.
 */
import type {
  DatasetHandle,
  OperationAgreement,
  OperationDefinition,
  WorkflowDefinition,
  WorkflowPort,
  WorkflowView,
} from '@we/backend-shared';
import { itemFor, PolicyRefusal, validateWorkflowDefinition } from '@we/backend-shared';
import {
  completionProblems,
  type FlowAction,
  getEntity,
  registerFlowActionCheck,
  registerOperations,
  unregisterOperations,
} from '@we/entities';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/lifecycle';
import { createInMemoryWorkflowPort } from '../src/workflows';

const ALICE = 'did:test:alice';
const BOB = 'did:test:bob';
const CAROL = 'did:test:carol';

/**
 * Todo → Doing needs one; Done needs two; Review needs one from whoever is reviewing the task;
 * Shipped needs a response on the task marked as a release note.
 */
const WORKFLOW: WorkflowDefinition = {
  name: 'Tasks',
  entities: ['TaskBlock'],
  states: [
    { name: 'todo' },
    { name: 'doing' },
    { name: 'done', requires: [{ kind: 'approvals', count: 2 }] },
    {
      name: 'review',
      requires: [
        {
          kind: 'approvals',
          count: 1,
          from: { entity: 'Involvement', agentField: 'agent', where: { kind: 'reviewing' }, recordField: 'node' },
        },
      ],
    },
    {
      name: 'shipped',
      requires: [
        { kind: 'evidence', entity: 'TextBlock', where: { text: 'release note' }, via: { relation: 'responses' } },
      ],
    },
  ],
  transitions: [
    { from: 'todo', to: 'doing' },
    { from: 'doing', to: 'todo' },
    { from: 'doing', to: 'done' },
    { from: 'done', to: 'doing' },
    { from: 'doing', to: 'review' },
    { from: 'doing', to: 'shipped' },
  ],
};

let signedIn = ALICE;
let workflows: WorkflowPort;
let dataset: DatasetHandle;
let task: string;

type Created = { id: string; save(): Promise<void>; [key: string]: unknown };
const model = (name: string) =>
  getEntity(name) as unknown as { create(dataset: unknown, data: Record<string, unknown>): Promise<Created> };

beforeEach(async () => {
  signedIn = ALICE;
  const ports = createInMemoryBackendPorts(
    { selfId: () => signedIn },
    { agent: { id: ALICE, unlocked: true }, datasets: [{ id: 'ds', name: 'Space' }] },
  );
  workflows = ports.workflows!;
  dataset = (await ports.lifecycle.get('ds'))!.handle;
  await workflows.install(dataset, WORKFLOW);
  task = (await model('TaskBlock').create(dataset, { title: 'Ship it' })).id;
});

const as = async <T>(did: string, act: () => Promise<T>): Promise<T> => {
  signedIn = did;
  try {
    return await act();
  } finally {
    signedIn = ALICE;
  }
};

async function latest(): Promise<WorkflowView> {
  let seen: WorkflowView | undefined;
  const stop = await workflows.watch(dataset, 'Tasks', (v) => (seen = v));
  await new Promise((r) => setTimeout(r, 0));
  stop();
  return seen!;
}

const move = (to: string, opts?: { from?: string; note?: string }) => workflows.move(dataset, 'Tasks', task, to, opts);

describe('in-memory workflows: definitions', () => {
  it('lists, reads back exactly what was installed, and refuses one it cannot enforce', async () => {
    expect(await workflows.list(dataset)).toEqual([{ name: 'Tasks', editable: true, records: 0 }]);
    expect(await workflows.read(dataset, 'Tasks')).toEqual(WORKFLOW);
    expect(await workflows.read(dataset, 'Missing')).toBeNull();
    await expect(
      workflows.install(dataset, { ...WORKFLOW, name: 'Bad', transitions: [{ from: 'todo', to: 'nowhere' }] }),
    ).rejects.toThrow('not a state of this workflow');
  });

  it('refuses to remove a workflow while a record is going through it, and removes one that has none', async () => {
    await workflows.start(dataset, 'Tasks', task);
    await expect(workflows.remove(dataset, 'Tasks')).rejects.toThrow('still has 1 record');
    await workflows.install(dataset, { ...WORKFLOW, name: 'Empty' });
    await workflows.remove(dataset, 'Empty');
    expect((await workflows.list(dataset)).map((f) => f.name)).toEqual(['Tasks']);
  });
});

describe('in-memory workflows: moves', () => {
  it('starts a record in the first state, or where it is told, and finds it again rather than restarting it', async () => {
    expect((await workflows.start(dataset, 'Tasks', task)).state).toBe('todo');
    expect((await as(BOB, () => workflows.start(dataset, 'Tasks', task, { at: 'doing' }))).state).toBe('todo');
    const other = (await model('TaskBlock').create(dataset, { title: 'Other' })).id;
    expect((await workflows.start(dataset, 'Tasks', other, { at: 'doing' })).state).toBe('doing');
  });

  it('enters a record the workflow has not seen where the caller says it already stands', async () => {
    const result = await move('done', { from: 'doing' });
    expect(result).toMatchObject({ outcome: 'waiting', state: 'doing', to: 'done', approved: true });
  });

  it('moves at once where one ask is enough, and reports it as a step', async () => {
    const result = await move('doing', { note: 'Starting' });
    expect(result).toEqual({
      outcome: 'moved',
      state: 'doing',
      moves: [
        { from: 'todo', to: 'doing', approvers: [ALICE], at: expect.any(Number), evidence: [], note: 'Starting' },
      ],
    });
  });

  it('dates its last activity by the latest start, ask or move, so the liveliest record can come first', async () => {
    await workflows.start(dataset, 'Tasks', task);
    const started = itemFor(await latest(), task)!;
    expect(started.lastActivity).toBe(started.since);

    await move('doing');
    const moved = itemFor(await latest(), task)!.lastActivity!;
    expect(moved).toBeGreaterThan(started.since!);

    // An ask still waiting for a second person is activity too.
    await move('done');
    expect(itemFor(await latest(), task)!.lastActivity).toBeGreaterThan(moved);
  });

  it('treats asking for where a record already stands as done', async () => {
    await move('doing');
    expect(await move('doing')).toEqual({ outcome: 'moved', state: 'doing', moves: [] });
  });

  it('waits for a second person where two are needed, and one person asking twice is still one', async () => {
    await move('doing');
    expect(await move('done')).toMatchObject({ outcome: 'waiting', approved: true, approvers: [ALICE] });
    expect(await move('done')).toMatchObject({ outcome: 'waiting', approved: false, approvers: [ALICE] });
    expect(itemFor(await latest(), task)?.waiting).toMatchObject([{ to: 'done', approvers: [ALICE] }]);

    const bob = await as(BOB, () => move('done'));
    expect(bob).toMatchObject({
      outcome: 'moved',
      state: 'done',
      moves: [{ from: 'doing', to: 'done', approvers: [ALICE, BOB] }],
    });
    expect(itemFor(await latest(), task)).toMatchObject({ state: 'done', waiting: [] });
  });

  it('refuses a move the record cannot make from where it stands, writing nothing', async () => {
    expect(await move('done')).toEqual({ outcome: 'refused', reason: 'not-allowed', state: 'todo' });
    expect(itemFor(await latest(), task)?.waiting).toEqual([]);
  });

  it('counts only the people the role names for this record, and records an ask that did not count', async () => {
    const involve = async (agent: string, node: string) => {
      const row = await model('Involvement').create(dataset, { agent, kind: 'reviewing' });
      row.node = node;
      await row.save();
    };
    const other = (await model('TaskBlock').create(dataset, { title: 'Other' })).id;
    await involve(BOB, task);
    await involve(CAROL, other);
    await move('doing');

    expect(await move('review')).toMatchObject({ outcome: 'waiting' });
    expect(await as(CAROL, () => move('review'))).toMatchObject({ outcome: 'waiting', approvers: [ALICE, CAROL] });
    const bob = await as(BOB, () => move('review'));
    expect(bob).toMatchObject({ outcome: 'moved', moves: [{ approvers: [BOB] }] });
  });

  it('refuses a move whose requirement does not hold, and makes it with the requirement’s records as evidence once it does', async () => {
    await move('doing');
    expect(await move('shipped')).toEqual({ outcome: 'refused', reason: 'unmet', state: 'doing' });

    const note = await model('TextBlock').create(dataset, { text: 'release note' });
    const Task = getEntity('TaskBlock') as unknown as {
      findAll(d: unknown, q: unknown): Promise<Array<{ addResponses(id: string): Promise<void> }>>;
    };
    const [row] = await Task.findAll(dataset, { where: { id: task } });
    await row.addResponses(note.id);

    const shipped = await move('shipped');
    expect(shipped).toMatchObject({ outcome: 'moved', moves: [{ to: 'shipped', evidence: [note.id] }] });
    expect((await workflows.history(dataset, 'Tasks', task)).map((s) => s.to)).toEqual(['doing', 'shipped']);
  });

  it('closes every ask out of a state the record has left', async () => {
    await move('doing');
    await move('done');
    await move('todo');
    expect(itemFor(await latest(), task)).toMatchObject({ state: 'todo', waiting: [] });
  });
});

describe('in-memory workflows: withdrawing', () => {
  it('takes back only the caller’s own asks, and never a move that happened', async () => {
    await move('doing');
    await move('done');
    await as(BOB, () => workflows.withdraw(dataset, 'Tasks', task));
    expect(itemFor(await latest(), task)?.waiting).toMatchObject([{ to: 'done', approvers: [ALICE] }]);

    expect(await workflows.withdraw(dataset, 'Tasks', task)).toBe(1);
    expect(itemFor(await latest(), task)).toMatchObject({ state: 'doing', waiting: [] });
  });
});

describe('in-memory workflows: watching', () => {
  it('tells a watcher about a peer’s ask', async () => {
    await move('doing');
    const seen: WorkflowView[] = [];
    const stop = await workflows.watch(dataset, 'Tasks', (v) => seen.push(v));
    await as(BOB, () => move('done'));
    await new Promise((r) => setTimeout(r, 0));
    stop();
    expect(itemFor(seen.at(-1), task)?.waiting).toMatchObject([{ to: 'done', approvers: [BOB] }]);
  });
});

describe('in-memory workflows: the flow check', () => {
  const asked: (Omit<FlowAction, 'record' | 'dataset'> & { author?: string })[] = [];
  let refuse: (action: FlowAction) => boolean = () => false;
  let release: () => void = () => {};

  beforeEach(() => {
    asked.length = 0;
    refuse = () => false;
    release = registerFlowActionCheck(async (action) => {
      const { dataset: _dataset, record, ...rest } = action;
      asked.push({ ...rest, ...(rest.verb === 'vote' ? { author: (await record?.())?.author } : {}) });
      if (refuse(action))
        throw new PolicyRefusal({ reason: 'not-permitted', action: `${action.workflow}.${action.verb}` });
    });
  });
  afterEach(() => release());

  it('asks before an entry, a first ask and an agreeing one, naming each as what it is', async () => {
    await move('doing');
    await move('done');
    await as(BOB, () => move('done'));
    expect(asked.map(({ verb, to }) => [verb, to ?? null])).toEqual([
      ['start', null],
      ['propose', 'doing'],
      ['propose', 'done'],
      ['vote', 'done'],
    ]);
    // The record a flow action is on is the record going through the workflow.
    expect(asked.at(-1)).toMatchObject({ workflow: 'Tasks', id: task, entities: ['TaskBlock'], author: ALICE });
  });

  it('asks again as a proposal when the only ask waiting is the caller’s own', async () => {
    await move('doing');
    await move('done');
    await move('done');
    expect(asked.at(-1)).toMatchObject({ verb: 'propose', to: 'done' });
  });

  it('writes nothing for a refused ask, and answers with the refusal', async () => {
    await move('doing');
    refuse = (action) => action.verb === 'propose';
    const result = await move('done');
    expect(result).toEqual({
      outcome: 'refused',
      reason: 'not-permitted',
      refusal: { reason: 'not-permitted', action: 'Tasks.propose' },
      state: 'doing',
    });
    expect(itemFor(await latest(), task)).toMatchObject({ state: 'doing', waiting: [] });
  });

  it('refuses an entry before anything is written, from a start or a move', async () => {
    refuse = (action) => action.verb === 'start';
    await expect(workflows.start(dataset, 'Tasks', task)).rejects.toThrow(PolicyRefusal);
    expect(await move('doing')).toMatchObject({ outcome: 'refused', reason: 'not-permitted', state: null });
    expect(itemFor(await latest(), task)).toBeUndefined();
  });

  it('judges no ask for a record already where it is asked to go', async () => {
    await move('doing');
    asked.length = 0;
    expect(await move('doing')).toMatchObject({ outcome: 'moved', moves: [] });
    expect(asked).toEqual([]);
  });
});

describe('in-memory workflows: completing a run', () => {
  it('runs the operation once when two asks complete the same move at once', async () => {
    registerOperations('wf-test', {
      stamp: {
        description: 'Leave a note that the task closed.',
        steps: [{ create: { entity: 'TextBlock', fields: { text: 'closed' } } }],
      },
    });
    try {
      await workflows.install(dataset, {
        name: 'Closing',
        entities: ['TaskBlock'],
        states: [{ name: 'open' }, { name: 'closed', onComplete: { call: 'wf-test.stamp' } }],
        transitions: [{ from: 'open', to: 'closed' }],
      });
      /*
        The first ask is held inside its completion — judged, agreed, its operation not yet run — while
        the second is made. Each would find the move agreed and complete it; the second waits its turn
        instead, and finds the record moved.
      */
      let letGo!: () => void;
      const gate = new Promise<void>((resolve) => (letGo = resolve));
      let completing = 0;
      const release = registerFlowActionCheck(async (action) => {
        if (action.verb === 'complete' && completing++ === 0) await gate;
      });
      try {
        signedIn = ALICE;
        const first = workflows.move(dataset, 'Closing', task, 'closed');
        signedIn = BOB;
        const second = workflows.move(dataset, 'Closing', task, 'closed');
        signedIn = ALICE;
        let secondAnswered = false;
        void second.then(() => (secondAnswered = true));
        // Everything either ask can do before the gate opens.
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(completing).toBe(1);
        expect(secondAnswered).toBe(false);
        letGo();
        expect(await first).toMatchObject({ outcome: 'moved', state: 'closed', completed: { call: 'wf-test.stamp' } });
        expect(await second).toEqual({ outcome: 'moved', state: 'closed', moves: [] });
        expect(completing).toBe(1);
      } finally {
        release();
      }
      const notes = await (
        getEntity('TextBlock') as unknown as { findAll(d: unknown): Promise<{ text?: string }[]> }
      ).findAll(dataset);
      expect(notes.filter((n) => n.text === 'closed')).toHaveLength(1);
      expect(await workflows.history(dataset, 'Closing', task)).toHaveLength(1);
    } finally {
      unregisterOperations('wf-test');
    }
  });
});

describe('in-memory workflows: runs opened apart from records', () => {
  /** A one-step workflow over tasks whose final state retitles the task with what its run was opened with. */
  const RETITLE: WorkflowDefinition = {
    name: 'Retitle',
    entities: ['TaskBlock'],
    operation: 'wf-open.retitle',
    states: [
      { name: 'proposed' },
      {
        name: 'agreed',
        requires: [{ kind: 'approvals', count: 2 }],
        onComplete: {
          call: 'wf-open.retitle',
          args: { task: { $: 'receipt.params.task' }, title: { $: 'receipt.params.title' } },
        },
      },
    ],
    transitions: [{ from: 'proposed', to: 'agreed' }],
  };
  const title = async () =>
    (
      await (
        getEntity('TaskBlock') as unknown as { findAll(d: unknown): Promise<{ id: string; title?: string }[]> }
      ).findAll(dataset)
    ).find((row) => row.id === task)?.title;

  beforeEach(async () => {
    registerOperations('wf-open', {
      retitle: {
        description: 'Give a task a new title.',
        params: { task: { type: 'string', required: true }, title: { type: 'string', required: true } },
        steps: [{ update: { entity: 'TaskBlock', id: { $: 'task' }, fields: { title: { $: 'title' } } } }],
        returns: { $: 'title' },
      },
      note: {
        description: 'Leave a note.',
        params: { text: { type: 'string', required: true } },
        steps: [{ create: { entity: 'TextBlock', fields: { text: { $: 'text' } } } }],
      },
    });
    await workflows.install(dataset, RETITLE);
  });
  afterEach(() => unregisterOperations('wf-open'));

  it('keeps many runs on one record, each with its own params, and completes each once', async () => {
    const first = await workflows.open(dataset, 'Retitle', {
      to: 'agreed',
      record: task,
      params: { task, title: 'First' },
    });
    const second = await as(BOB, () =>
      workflows.open(dataset, 'Retitle', { to: 'agreed', record: task, params: { task, title: 'Second' } }),
    );
    expect(first.result).toMatchObject({ outcome: 'waiting', approvers: [ALICE] });
    expect(second.result).toMatchObject({ outcome: 'waiting', approvers: [BOB] });
    expect(first.run).not.toEqual(second.run);
    expect(await title()).toBe('Ship it');

    const view = await new Promise<WorkflowView>((resolve) => {
      void workflows.watch(dataset, 'Retitle', resolve);
    });
    expect(view.items.map((item) => item.opened)).toEqual([
      { record: task, params: { task, title: 'First' }, by: ALICE },
      { record: task, params: { task, title: 'Second' }, by: BOB },
    ]);

    // The second run is agreed first: its params are what the operation is called with.
    expect(await as(CAROL, () => workflows.move(dataset, 'Retitle', second.run!, 'agreed'))).toMatchObject({
      outcome: 'moved',
      completed: { call: 'wf-open.retitle', result: 'Second' },
    });
    expect(await title()).toBe('Second');
    expect(await as(CAROL, () => workflows.move(dataset, 'Retitle', first.run!, 'agreed'))).toMatchObject({
      outcome: 'moved',
      completed: { result: 'First' },
    });
    expect(await title()).toBe('First');
    // Each completed once: asking again moves nothing.
    expect(await as(BOB, () => workflows.move(dataset, 'Retitle', first.run!, 'agreed'))).toEqual({
      outcome: 'moved',
      state: 'agreed',
      moves: [],
    });
    expect(await workflows.history(dataset, 'Retitle', first.run!)).toHaveLength(1);
  });

  it('opens nothing when the ask is refused, and a record has no run of its own in such a workflow', async () => {
    expect(await workflows.open(dataset, 'Retitle', { to: 'nowhere', record: task })).toEqual({
      run: null,
      result: { outcome: 'refused', reason: 'not-allowed', state: null },
    });
    expect((await workflows.list(dataset)).find((w) => w.name === 'Retitle')?.records).toBe(0);
    expect(await workflows.move(dataset, 'Retitle', task, 'agreed')).toEqual({
      outcome: 'refused',
      reason: 'not-allowed',
      state: null,
    });
  });

  it('completes a run about no record with the params alone', async () => {
    await workflows.install(dataset, {
      name: 'Notes',
      entities: [],
      operation: 'wf-open.note',
      states: [
        { name: 'proposed' },
        { name: 'agreed', onComplete: { call: 'wf-open.note', args: { text: { $: 'receipt.params.text' } } } },
      ],
      transitions: [{ from: 'proposed', to: 'agreed' }],
    });
    const opened = await workflows.open(dataset, 'Notes', { to: 'agreed', params: { text: 'agreed note' } });
    expect(opened.result).toMatchObject({ outcome: 'moved', state: 'agreed' });
    const notes = await (
      getEntity('TextBlock') as unknown as { findAll(d: unknown): Promise<{ text?: string }[]> }
    ).findAll(dataset);
    expect(notes.filter((n) => n.text === 'agreed note')).toHaveLength(1);
  });

  describe('calling an operation that needs agreement', () => {
    const needing = (agreement?: OperationAgreement) =>
      registerOperations('wf-agree', {
        close: {
          description: 'Close a task.',
          params: { task: { type: 'string', required: true } },
          steps: [{ update: { entity: 'TaskBlock', id: { $: 'task' }, fields: { title: 'Closed' } } }],
          ...(agreement ? { agreement } : {}),
        },
      });
    const sneak = (
      requires?: WorkflowDefinition['states'][number]['requires'],
      arg = 'this.id',
    ): WorkflowDefinition => ({
      name: 'Sneak',
      entities: ['TaskBlock'],
      states: [
        { name: 'open' },
        {
          name: 'done',
          ...(requires ? { requires } : {}),
          onComplete: { call: 'wf-agree.close', args: { task: { $: arg } } },
        },
      ],
      transitions: [{ from: 'open', to: 'done' }],
    });
    afterEach(() => unregisterOperations('wf-agree'));

    it('refuses to install a workflow asking for less, and takes one asking for as much', async () => {
      needing({ count: 3 });
      await expect(workflows.install(dataset, sneak())).rejects.toThrow(/needsAgreement.*wf-agree\.close/);
      await expect(workflows.install(dataset, sneak([{ kind: 'approvals', count: 2 }]))).rejects.toThrow(
        'needsAgreement',
      );
      expect(await workflows.read(dataset, 'Sneak')).toBeNull();
      await workflows.install(dataset, sneak([{ kind: 'approvals', count: 3 }]));
      expect(await workflows.read(dataset, 'Sneak')).not.toBeNull();
    });

    it('holds a move when the operation asks for agreement only after the workflow was installed', async () => {
      needing();
      await workflows.install(dataset, sneak());
      unregisterOperations('wf-agree');
      needing({ count: 3 });
      expect(await workflows.move(dataset, 'Sneak', task, 'done')).toMatchObject({
        outcome: 'waiting',
        state: 'open',
        held: { by: 'operation', error: { class: 'static', code: 'needsAgreement' } },
      });
      expect(await title()).toBe('Ship it');
      // Installed again asking for as much, the record moves once three have asked.
      await workflows.install(dataset, sneak([{ kind: 'approvals', count: 3 }]));
      await as(BOB, () => workflows.move(dataset, 'Sneak', task, 'done'));
      expect(await as(CAROL, () => workflows.move(dataset, 'Sneak', task, 'done'))).toMatchObject({ outcome: 'moved' });
      expect(await title()).toBe('Closed');
    });

    it('refuses an operation that calls one needing agreement, whatever was agreed', () => {
      const ops: Record<string, OperationDefinition> = {
        'a.close': { description: 'Close.', steps: [], agreement: { count: 2 } },
        'a.wrap': { description: 'Close, through a call.', steps: [{ call: { operation: 'a.close' } }] },
      };
      expect(completionProblems({ call: 'a.wrap' }, (name) => ops[name], { atLeast: 5 })).toEqual([
        expect.stringMatching(/needsAgreement.*"a\.close"/),
      ]);
    });

    it('holds a move agreed by the people with a part in another record than the one the operation is on', async () => {
      needing({ count: 1, from: { part: 'reviewer' }, on: { param: 'task', entity: 'TaskBlock' } });
      const { id: other } = await (
        getEntity('TaskBlock') as unknown as { create(d: unknown, f: object): Promise<{ id: string }> }
      ).create(dataset, { title: 'Mine' });
      await (getEntity('Involvement') as unknown as { create(d: unknown, f: object): Promise<unknown> }).create(
        dataset,
        { kind: 'reviewer', agent: ALICE, node: other },
      );
      const definition = sneak([{ kind: 'approvals', rule: { atLeast: 1, of: { part: 'reviewer' } } }]);
      definition.states[1].onComplete!.args = { task };
      await workflows.install(dataset, definition);
      expect(await workflows.move(dataset, 'Sneak', other, 'done')).toMatchObject({
        outcome: 'waiting',
        held: { by: 'operation', error: { code: 'needsAgreement' } },
      });
      expect(await title()).toBe('Ship it');
    });

    // The run's params reach the task, so nothing but the record the part was counted on stops this.
    it.each([
      { part: 'reviewer' },
      { entity: 'Involvement', agentField: 'agent', where: { kind: 'reviewer' }, recordField: 'node' },
    ])('holds a run opened on one record to act on another, counting %o', async (from) => {
      needing({ count: 1, from, on: { param: 'task', entity: 'TaskBlock' } });
      const { id: other } = await (
        getEntity('TaskBlock') as unknown as { create(d: unknown, f: object): Promise<{ id: string }> }
      ).create(dataset, { title: 'Mine' });
      await (getEntity('Involvement') as unknown as { create(d: unknown, f: object): Promise<unknown> }).create(
        dataset,
        { kind: 'reviewer', agent: ALICE, node: other },
      );
      await workflows.install(
        dataset,
        sneak([{ kind: 'approvals', rule: { atLeast: 1, of: from } }], 'receipt.params.task'),
      );
      const opened = await workflows.open(dataset, 'Sneak', { to: 'done', record: other, params: { task } });
      expect(await title()).toBe('Ship it');
      expect(opened.result).toMatchObject({
        outcome: 'waiting',
        held: { by: 'operation', error: { code: 'needsAgreement' } },
      });
    });
  });

  it('a backend without the runs level refuses the workflow an operation is short for', () => {
    expect(
      validateWorkflowDefinition(RETITLE, { ...workflows.capabilities, requirements: ['approvals', 'completion'] }),
    ).toContain(
      '"Retitle" opens a run for each invocation of an operation needing agreement, which this backend cannot do.',
    );
  });
});

describe('acting as another member', () => {
  it('casts their vote, and leaves who is signed in alone', async () => {
    const own = createInMemoryWorkflowPort(() => ALICE);
    await own.install(dataset, WORKFLOW);
    await own.start(dataset, 'Tasks', task, { at: 'doing' });
    await own.as(BOB, (p) => p.move(dataset, 'Tasks', task, 'done'));
    expect(await own.move(dataset, 'Tasks', task, 'done')).toMatchObject({ outcome: 'moved', state: 'done' });
    expect((await own.history(dataset, 'Tasks', task))[0].approvers).toEqual([BOB, ALICE]);
  });
});
