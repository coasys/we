/**
 * A task's agreement, kept where every write passes: the space store composed whole with the workflow
 * store over it, its one write check registered as the composition registers it, on the in-memory
 * backend's workflow port.
 *
 * - A write setting a task's state into a state that asks for agreement, made past the workflow, is
 *   refused, and nothing of it is drawn.
 * - While the space's states have not been read, a write changing a task's state is refused as
 *   unreadable, and a move waits for them, then asks.
 * - `move` asks, in the order the moves were asked for, and writes nothing to the task: its state is
 *   its run's, which every read a template makes fills in; a board's `core.moveCard` chained on it
 *   places the card and passes the check.
 * - Turning agreement off hands each governed task's state back to its field.
 * - What the check believes of an agreed move gives way to the watch once it reports on the task.
 * - Keeping a suggestion that would put a task into such a state asks for the move instead.
 * - Every write of a task's state settles a staged suggestion for it first, whoever makes it.
 * - A task made into a column that asks is in that column, where it was made, once agreed.
 */
import { runInMemoryTransaction } from '@we/backend-inmemory';
import type { InterpretationPort, InterpretationProposal } from '@we/backend-shared';
import { describeRefusal } from '@we/backend-shared';
import {
  CollectionBlock,
  getEntity,
  registerEntityWriteCheck,
  registerTransactionRunner,
  Space,
  TaskBlock,
  TaskState,
} from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { withRunStates } from '../src/shared/runStates';
import { createSpaceStore, type SpaceStore, type SpaceStoreLends } from '../src/shared/stores/SpaceStore';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { createWorkflowStore, type WorkflowStore } from '../src/shared/stores/WorkflowStore';
import { TASK_WORKFLOW } from '../src/shared/taskWorkflow';
import { reactivityPorts } from './support/engines';
import { testOperations, testPredictions } from './support/operations';
import { administrationSlot, policyBeside } from './support/policy';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

const PEER = 'did:key:z6MkPeer';
const NEEDS_AGREEMENT = describeRefusal({ reason: 'needs-agreement', action: 'TaskBlock.edit', state: 'Review' });
const UNREADABLE = describeRefusal({ reason: 'unreadable', action: 'TaskBlock.edit' });

/** The reactivity port the case runs under — each of them, in turn. */
let engine: () => ReactivityPort;
const disposers: (() => void)[] = [];
afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  registerTransactionRunner(runInMemoryTransaction);
  testPredictions.clear();
  vi.restoreAllMocks();
});

interface Built {
  h: SpaceHarness;
  store: SpaceStore;
  lends: SpaceStoreLends;
  workflows: WorkflowStore;
  handle: unknown;
}

/** A space whose Review asks for two people, with a task in To do on a board with a column for each state. */
async function build(options: { beforeEntering?: (h: SpaceHarness) => void; madeBy?: string } = {}): Promise<Built> {
  const reactivity = engine();
  const h = await spaceHarness(reactivity, [{ id: 'ds-a', name: 'Allotment' }]);
  const handle = (await h.datasets.get('ds-a')).handle;
  // Made by this agent, who then administers it, unless somebody else made it.
  const makeSpace = () => Space.create(handle, { uuid: 'ds-a', name: 'The Allotment' });
  await (options.madeBy ? h.as(options.madeBy, makeSpace) : makeSpace());
  await TaskState.create(handle, { name: 'To do', slug: 'todo', semantic: 'open' });
  await TaskState.create(handle, { name: 'Doing', slug: 'doing', semantic: 'active' });
  await TaskState.create(handle, { name: 'Review', slug: 'review', semantic: 'active', approvals: 2 });
  await TaskBlock.create(handle, { title: 'Ship it', status: 'todo' }, { id: 't1' });
  await CollectionBlock.create(handle, { kind: 'column', slug: 'todo', arranges: ['t1'] }, { id: 'col-todo' });
  await CollectionBlock.create(handle, { kind: 'column', slug: 'review' }, { id: 'col-review' });
  const { ctx } = h;
  let store!: SpaceStore;
  let lends!: SpaceStoreLends;
  let workflows!: WorkflowStore;
  let go!: (path: string) => void;
  disposers.push(
    reactivity.root(() => {
      const [path, setPath] = reactivity.signal('/');
      go = setPath;
      const watches = createWorkflowWatches({
        reactivity,
        sessionStore: ctx.sessionStore,
        datasetStore: ctx.datasetStore,
      });
      const slot = administrationSlot(reactivity);
      const built = createSpaceStore({
        operations: testOperations,
        workflowWatches: watches,
        reactivity,
        platform: h.platform,
        toasts: ctx.toasts,
        firstScreen: ctx.firstScreen,
        sessionStore: ctx.sessionStore,
        datasetStore: ctx.datasetStore,
        profileStore: {
          profileFor: () => undefined,
          fetchProfile: () => Promise.resolve(undefined),
          personOf: (did: string) => did,
          didsOf: (did: string) => [did],
        } as never,
        routeStore: {
          segments: () => path().split('/').filter(Boolean),
          currentPath: path,
          params: () => ({}),
          navigate: (to: string) => setPath(to.split('?')[0]),
          setParam: () => {},
        },
        shapeStore: {
          addRecordTypes: () => Promise.resolve([]),
          interpretationCandidatesFor: () => Promise.resolve({ candidates: [], installed: [] }),
          spaceDefined: () => [],
        } as never,
        recordStore: { interpretable: () => [], entitiesLoaded: () => true },
        shellStore: {
          activeView: () => '',
          closeView: () => {},
          dockGeometry: () => ({}),
          revealDock: () => {},
          toggleModulePanel: () => {},
        } as never,
        layoutStore: {
          dockGeometry: () => ({}),
          revealDock: () => {},
          toggleModulePanel: () => {},
        },
        templateStore: {
          appTemplate: () => ({ type: 'Column' }),
          preloadSpaceTemplates: () => Promise.resolve(),
          currentTemplate: { type: 'Column' },
          allTemplates: () => [],
          draftOf: () => undefined,
          defaultTemplateId: () => '',
        } as never,
        host: { signalOrder: { reset: () => {}, orders: () => ({}), hold: () => {} } },
        administration: slot.administration,
      });
      ({ store, lends } = built);
      const { policyStore, writeCheck } = policyBeside(
        {
          reactivity,
          platform: h.platform,
          toasts: ctx.toasts,
          sessionStore: ctx.sessionStore,
          datasetStore: ctx.datasetStore,
        },
        store,
        slot,
        lends.agreementCheck,
      );
      workflows = createWorkflowStore({
        reactivity,
        firstScreen: ctx.firstScreen,
        toasts: ctx.toasts,
        sessionStore: ctx.sessionStore,
        datasetStore: ctx.datasetStore,
        spaceStore: store,
        policyStore,
        shapeStore: { spaceDefined: () => [] } as never,
        parts: { watches, taskWorkflow: built.parts.taskWorkflow },
      });
      // Registered as the composition registers them (`wireHost`).
      reactivity.onCleanup(registerEntityWriteCheck(writeCheck));
      for (const [name, steps] of Object.entries(lends.hostSteps)) {
        reactivity.onCleanup(testOperations.hostSteps(name, steps));
      }
    }),
  );
  await store.loadSpaces();
  options.beforeEntering?.(h);
  h.datasets.show('ds-a');
  go('/space/ds-a');
  await flush();
  return { h, store, lends, workflows, handle };
}

/** The installed workflow, watched: the board can draw it, and a move can be asked for. */
const installed = async (built: Built) => {
  await vi.waitFor(() => expect(built.store.taskFlow()).toBe('TaskStates'));
  await vi.waitFor(async () => expect((await built.h.ports.workflows!.list(built.handle)).length).toBe(1));
  await flush();
};

/** What the task's field holds. */
const statusOf = async (built: Built, id = 't1') =>
  ((await TaskBlock.findOne(built.handle, { where: { id } })) as TaskBlock).status;
/** The task's state, as every read a template makes has it: its run's where it has one, else its field's. */
const stateOf = async (built: Built, id = 't1') =>
  (
    (await withRunStates(built.store.runStates, TaskBlock, ['TaskBlock']).findOne(built.handle, {
      where: { id },
    })) as TaskBlock
  ).status;
const arranged = async (built: Built, column: string) =>
  ((await CollectionBlock.findOne(built.handle, { where: { id: column } })) as CollectionBlock).arranges ?? [];

/** A raw write of the task's state, as a template or an agent could make it. */
const writeStatus = (built: Built, status: string) =>
  testOperations.invoke(
    'core.editRecord',
    { entity: 'TaskBlock', id: 't1', fields: { status } },
    { dataset: built.handle, invoker: ME },
  );

/** Somebody else's vote for the move, so the next ask completes it. */
const peerAsks = (built: Built, to: string) =>
  built.h.as(PEER, () => built.h.ports.workflows!.move(built.handle, TASK_WORKFLOW, 't1', to, { from: 'todo' }));

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  beforeEach(() => {
    engine = makePort;
  });

  describe('the write check keeps a task’s agreement', () => {
    it('refuses a raw write of the state into a state that asks for two people, and draws nothing of it', async () => {
      const built = await build();
      await installed(built);
      const seen: unknown[] = [];
      testPredictions.onChange(() => seen.push(...testPredictions.for(built.handle)));
      await expect(writeStatus(built, 'review')).rejects.toThrow(NEEDS_AGREEMENT);
      expect(seen).toEqual([]);
      expect(testPredictions.for(built.handle)).toEqual([]);
      expect(await statusOf(built)).toBe('todo');
      expect(built.h.toasts.said).toContain(`error: ${NEEDS_AGREEMENT}`);
      // A state that asks for nothing is written as before.
      await writeStatus(built, 'doing');
      expect(await statusOf(built)).toBe('doing');
    });

    it('refuses a member lowering what a state asks for through core.editRecord, under the open preset', async () => {
      // A space somebody else made, with no policy written: open, where a member may edit anything.
      const built = await build({ madeBy: PEER });
      await installed(built);
      const review = (await TaskState.findOne(built.handle, { where: { slug: 'review' } })) as TaskState;
      const lower = testOperations.invoke(
        'core.editRecord',
        { entity: 'TaskState', id: review.id, fields: { approvals: 0 } },
        { dataset: built.handle, invoker: ME },
      );
      await expect(lower).rejects.toThrow(describeRefusal({ reason: 'not-permitted', action: 'TaskState.edit' }));
      expect(((await TaskState.findOne(built.handle, { where: { slug: 'review' } })) as TaskState).approvals).toBe(2);
      // And it still moves into Review only by agreement.
      await expect(writeStatus(built, 'review')).rejects.toThrow(NEEDS_AGREEMENT);
    });

    it('refuses a change of state as unreadable before the states are read, and a move waits for them, then asks', async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let held: { mockRestore(): void } | undefined;
      const built = await build({
        // The states' read is held where the store starts it: the live query of `TaskState`.
        beforeEntering: () => {
          const states = getEntity('TaskState');
          const query = states.query.bind(states);
          held = vi
            .spyOn(states, 'query')
            .mockImplementation(((...args: Parameters<typeof query>) => gate.then(() => query(...args))) as never);
        },
      });
      expect(built.store.vocabularyLoaded()).toBe(false);
      await expect(writeStatus(built, 'doing')).rejects.toThrow(UNREADABLE);
      // A write leaving the state alone is not held up.
      await testOperations.invoke(
        'core.editRecord',
        { entity: 'TaskBlock', id: 't1', fields: { title: 'Ship it today' } },
        { dataset: built.handle, invoker: ME },
      );
      const move = vi.spyOn(built.h.ports.workflows!, 'move');
      const asked = built.workflows.move(TASK_WORKFLOW, 't1', 'review');
      await flush();
      expect(move).not.toHaveBeenCalled();
      release();
      await installed(built);
      held?.mockRestore();
      await expect(asked).resolves.toMatchObject({ status: 'pending', why: 'approvals', outcome: 'waiting' });
      expect(move).toHaveBeenCalledTimes(1);
      expect(await statusOf(built)).toBe('todo');
    });
  });

  describe('move, for a task', () => {
    it('moves a task without writing its state, and a board placing the card after it passes the check', async () => {
      const built = await build();
      await installed(built);
      await peerAsks(built, 'review');
      const invoked = vi.spyOn(testOperations, 'invoke');
      const outcome = await built.workflows.move(TASK_WORKFLOW, 't1', 'review');
      expect(outcome).toMatchObject({ status: 'done', value: { outcome: 'moved' } });
      // Nothing is written to the task: its state is its run's, and every read has it at once.
      expect(invoked).not.toHaveBeenCalled();
      expect(await statusOf(built)).toBe('todo');
      expect(await stateOf(built)).toBe('review');
      // What a board chains on `moved`: the card's place, leaving its state to the run.
      let transactions = 0;
      registerTransactionRunner((dataset, fn) => {
        transactions += 1;
        return runInMemoryTransaction(dataset, fn);
      });
      await testOperations.invoke(
        'core.moveCard',
        { to: 'col-review', from: 'col-todo', card: 't1', ids: ['t1'], keepState: true },
        { dataset: built.handle, invoker: ME },
      );
      expect(transactions).toBe(1);
      expect(await statusOf(built)).toBe('todo');
      expect(await stateOf(built)).toBe('review');
      expect(await arranged(built, 'col-review')).toEqual(['t1']);
      expect(await arranged(built, 'col-todo')).toEqual([]);
      // A template written before, chaining the move without `keepState`, writes the agreed state and passes.
      await testOperations.invoke(
        'core.moveCard',
        { to: 'col-review', from: 'col-review', card: 't1', ids: ['t1'] },
        { dataset: built.handle, invoker: ME },
      );
      expect(await statusOf(built)).toBe('review');
    });

    it('fills the state from the run in a read that filters on it', async () => {
      const built = await build();
      await installed(built);
      await TaskBlock.create(built.handle, { title: 'Other', status: 'todo' }, { id: 't2' });
      await peerAsks(built, 'review');
      await built.workflows.move(TASK_WORKFLOW, 't1', 'review');
      const Read = withRunStates(built.store.runStates, TaskBlock, ['TaskBlock']);
      const ids = async (where: Record<string, unknown>, limit?: number) =>
        ((await Read.findAll(built.handle, { where, ...(limit ? { limit } : {}) })) as TaskBlock[]).map((t) => t.id);
      expect(await ids({ status: 'review' })).toEqual(['t1']);
      expect((await ids({ status: 'todo' })).sort()).toEqual(['t2']);
      expect(await ids({ status: { not: 'todo' } })).toEqual(['t1']);
      expect(await ids({ status: 'todo', title: 'Other' }, 1)).toEqual(['t2']);
    });

    it('writes nothing while the move is waiting, and draws nothing ahead of it', async () => {
      const built = await build();
      await installed(built);
      const invoked = vi.spyOn(testOperations, 'invoke');
      const outcome = await built.workflows.move(TASK_WORKFLOW, 't1', 'review');
      expect(outcome).toMatchObject({ status: 'pending', why: 'approvals', outcome: 'waiting' });
      expect(invoked).not.toHaveBeenCalled();
      expect(testPredictions.for(built.handle)).toEqual([]);
      expect(await statusOf(built)).toBe('todo');
      expect(await arranged(built, 'col-review')).toEqual([]);
    });

    it('moves a task into a state that asks for nothing through the workflow too, writing nothing', async () => {
      const built = await build();
      await installed(built);
      const invoked = vi.spyOn(testOperations, 'invoke');
      expect(await built.workflows.move(TASK_WORKFLOW, 't1', 'doing')).toMatchObject({
        status: 'done',
        value: { outcome: 'moved' },
      });
      expect(invoked).not.toHaveBeenCalled();
      expect(await stateOf(built)).toBe('doing');
    });

    it('hands each task’s state back to its field when agreement is turned off', async () => {
      const built = await build();
      await installed(built);
      await built.workflows.move(TASK_WORKFLOW, 't1', 'doing');
      await flush();
      expect(await statusOf(built)).toBe('todo');
      // The last state that asked for agreement stops asking.
      const review = (await TaskState.findAll(built.handle)).find((s) => s.slug === 'review')!;
      await TaskState.update(built.handle, review.id, { approvals: 1 });
      await vi.waitFor(() => expect(built.store.taskFlow()).toBeUndefined());
      await vi.waitFor(async () => expect(await statusOf(built)).toBe('doing'));
      expect(await stateOf(built)).toBe('doing');
    });

    it('resolves two quick moves of one card in the order they were asked for', async () => {
      const built = await build();
      await installed(built);
      const port = built.h.ports.workflows!;
      const move = port.move.bind(port);
      let first = true;
      // The first ask is the slow one: without a queue per card, the second would land before it.
      vi.spyOn(port, 'move').mockImplementation(async (...args: Parameters<typeof move>) => {
        if (first) {
          first = false;
          await new Promise((resolve) => setTimeout(resolve, 30));
        }
        return move(...args);
      });
      const order: string[] = [];
      const a = built.workflows.move(TASK_WORKFLOW, 't1', 'doing').then(() => order.push('doing'));
      const b = built.workflows.move(TASK_WORKFLOW, 't1', 'todo').then(() => order.push('todo'));
      await Promise.all([a, b]);
      expect(order).toEqual(['doing', 'todo']);
      expect(await statusOf(built)).toBe('todo');
    });

    it('believes the watch over its own agreed move once the watch reports on the task again', async () => {
      const built = await build();
      await installed(built);
      await peerAsks(built, 'review');
      expect(await built.workflows.move(TASK_WORKFLOW, 't1', 'review')).toMatchObject({
        status: 'done',
        value: { outcome: 'moved' },
      });
      expect(await stateOf(built)).toBe('review');
      await flush();
      // Somebody moves it on.
      await built.h.as(PEER, () => built.h.ports.workflows!.move(built.handle, TASK_WORKFLOW, 't1', 'todo'));
      await flush();
      expect(await stateOf(built)).toBe('todo');
      // Writing it back past the workflow is refused: the agreed move is not believed any more.
      await expect(writeStatus(built, 'review')).rejects.toThrow(NEEDS_AGREEMENT);
      expect(await stateOf(built)).toBe('todo');
    });
  });

  describe('a write of a task’s state, whoever makes it', () => {
    /** A staged suggestion for t1's state, on an interpretation port the backend offers, and its rejects. */
    function stagedOnPort(built: Built) {
      const reject = vi.fn((_d: unknown, _id: string, _property?: string) => Promise.resolve(true));
      (built.h.ports as { interpretation?: unknown }).interpretation = {
        proposals: () =>
          Promise.resolve([{ id: 't1', kind: 'update', entity: 'TaskBlock', values: { status: 'review' } }]),
        reject,
      } as unknown as InterpretationPort;
      return reject;
    }

    // A card dragged to Doing and then kept jumped back: the older suggestion overwrote the decision.
    it('settles a staged suggestion for the state before a board’s drop into a bound column writes it', async () => {
      const built = await build();
      await installed(built);
      await CollectionBlock.create(built.handle, { kind: 'column', slug: 'doing' }, { id: 'col-doing' });
      const reject = stagedOnPort(built);
      await testOperations.invoke(
        'core.moveCard',
        { to: 'col-doing', from: 'col-todo', card: 't1' },
        { dataset: built.handle, invoker: ME },
      );
      expect(reject).toHaveBeenCalledWith(built.handle, 't1', 'status');
      expect(await statusOf(built)).toBe('doing');
    });

    it('leaves the suggestion for a drop into a lane, which says nothing about the state', async () => {
      const built = await build();
      await installed(built);
      await CollectionBlock.create(built.handle, { kind: 'column', title: 'Thursday' }, { id: 'col-lane' });
      const reject = stagedOnPort(built);
      await testOperations.invoke(
        'core.moveCard',
        { to: 'col-lane', from: 'col-todo', card: 't1' },
        { dataset: built.handle, invoker: ME },
      );
      expect(reject).not.toHaveBeenCalled();
    });

    it('settles it before a state written alone', async () => {
      const built = await build();
      await installed(built);
      const reject = stagedOnPort(built);
      await testOperations.invoke(
        'core.setTaskState',
        { task: 't1', state: 'doing' },
        {
          dataset: built.handle,
          invoker: ME,
        },
      );
      expect(reject).toHaveBeenCalledWith(built.handle, 't1', 'status');
    });
  });

  describe('a task made into a column that asks for agreement', () => {
    it('is in that column, where it was made, once the move is agreed', async () => {
      const built = await build();
      await installed(built);
      // As the board makes it: in the state that asks for nothing, arranged into the column it was made in.
      const id = (await testOperations.invoke(
        'core.addTaskToColumn',
        { column: 'col-review', title: 'Fix the gate', status: 'todo' },
        { dataset: built.handle, invoker: ME },
      )) as string;
      expect(await arranged(built, 'col-review')).toEqual([id]);
      await built.h.as(PEER, () =>
        built.h.ports.workflows!.move(built.handle, TASK_WORKFLOW, id, 'review', { from: 'todo' }),
      );
      expect(await built.workflows.move(TASK_WORKFLOW, id, 'review')).toMatchObject({
        status: 'done',
        value: { outcome: 'moved' },
      });
      expect(await stateOf(built, id)).toBe('review');
      expect(await arranged(built, 'col-review')).toEqual([id]);
    });
  });

  describe('keeping a suggestion that asks for agreement', () => {
    /** A backend's interpretation port holding one staged change to the task. */
    function staged(values: Record<string, unknown>, kind: InterpretationProposal['kind'] = 'update') {
      const calls: string[] = [];
      const port = {
        proposals: () => Promise.resolve([{ id: 't1', kind, entity: 'TaskBlock', values }]),
        accept: (_d: unknown, id: string, property?: string) => (
          calls.push(`accept ${id} ${property}`),
          Promise.resolve(true)
        ),
        reject: (_d: unknown, id: string, property?: string) => (
          calls.push(`reject ${id} ${property}`),
          Promise.resolve(true)
        ),
      } as unknown as InterpretationPort;
      return { port, calls };
    }

    it('keeps the rest, asks for the move as whoever pressed Keep, and only then drops the staged state', async () => {
      const built = await build();
      await installed(built);
      const { port, calls } = staged({ title: 'Ship it now', status: 'review' });
      const kept = await built.lends.moduleHostServices.keepWithAgreement!(
        built.handle as never,
        't1',
        undefined,
        port,
      );
      expect(kept).toBe(true);
      expect(calls).toEqual(['accept t1 title', 'reject t1 status']);
      // One vote of two: the move waits, and the task stays where it was.
      expect(await statusOf(built)).toBe('todo');
    });

    it('leaves the suggestion staged when the ask fails', async () => {
      const built = await build();
      await installed(built);
      vi.spyOn(built.h.ports.workflows!, 'move').mockRejectedValue(new Error('offline'));
      const { port, calls } = staged({ status: 'review' });
      await expect(
        built.lends.moduleHostServices.keepWithAgreement!(built.handle as never, 't1', 'status', port),
      ).rejects.toThrow('offline');
      expect(calls).toEqual([]);
    });

    it('leaves a suggestion into a state that asks for nothing to be kept as it is', async () => {
      const built = await build();
      await installed(built);
      const { port, calls } = staged({ status: 'doing' });
      expect(
        await built.lends.moduleHostServices.keepWithAgreement!(built.handle as never, 't1', undefined, port),
      ).toBe(undefined);
      expect(calls).toEqual([]);
    });
  });
});
