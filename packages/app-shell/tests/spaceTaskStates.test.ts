/**
 * The space store's task-states part: the space's states read live, one per slug, in the community's
 * order; the host's work around the operations that name, change, retire and reorder them; and what
 * the record layer is offered. The workflow over
 * them is `taskStateWorkflow.test.ts`'s.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { RoleGrant, Space, TaskState } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { createSpaceTaskStates, type SpaceTaskStates } from '../src/shared/stores/space/taskStates';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    // What one test predicted is drawn for a while after it lands; the next test's dataset has the same id.
    testPredictions.clear();
  });

  interface Built {
    h: SpaceHarness;
    spaces: SpaceList;
    states: SpaceTaskStates;
    setOnScreen: Setter<Space | null>;
    /** Invoke a core operation in the space on screen, as Settings does. */
    op: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    vocabulary: () => ((name: string) => string[] | undefined) | null;
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    for (const id of ['ds-a', 'ds-b']) {
      await Space.create((await h.datasets.get(id)).handle, { uuid: id, name: `Space ${id}` });
    }
    const { reactivity } = h;
    let spaces!: SpaceList;
    let states!: SpaceTaskStates;
    let setOnScreen!: Setter<Space | null>;
    disposers.push(
      reactivity.root(() => {
        const [onScreen, writeOnScreen] = reactivity.signal<Space | null>(null);
        setOnScreen = writeOnScreen;
        spaces = createSpaceList({
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        states = createSpaceTaskStates({
          ...h.ctx,
          // Every record shown here stands for one the space's own live read delivered.
          onScreen: { currentSpace: onScreen, pushedOnScreen: () => true },
        });
      }),
    );
    // As `wireHost` registers them.
    for (const [name, steps] of Object.entries(states.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    await spaces.members.loadSpaces();
    const op = (name: string, args: Record<string, unknown>) => h.ctx.runCore(name, args);
    return { h, spaces, states, setOnScreen, op, vocabulary: () => states.vocabularies };
  }

  async function enter(built: Built, id: string) {
    built.h.datasets.show(id);
    built.setOnScreen(built.spaces.heldSpace(await built.h.datasets.get(id))!);
    await flush();
  }

  it('reads the space’s states, ordered by what each counts as', async () => {
    const built = await build();
    const handle = (await built.h.datasets.get('ds-a')).handle;
    await TaskState.create(handle, { name: 'Done', slug: 'done', semantic: 'done' });
    await TaskState.create(handle, { name: 'To do', slug: 'todo', semantic: 'open' });
    await enter(built, 'ds-a');
    const { members } = built.states;
    expect(members.taskStatesLoaded()).toBe(true);
    expect(members.taskStates().map((s) => [s.slug, s.name])).toEqual([
      ['todo', 'To do'],
      ['done', 'Done'],
    ]);
  });

  it('follows a state somebody else names, and forgets them all in another space', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    expect(built.states.members.taskStates()).toEqual([]);
    await TaskState.create((await built.h.datasets.get('ds-a')).handle, {
      name: 'Blocked',
      slug: 'blocked',
      semantic: 'blocked',
    });
    await flush();
    expect(built.states.members.taskStates().map((s) => s.slug)).toEqual(['blocked']);
    await enter(built, 'ds-b');
    expect(built.states.members.taskStates()).toEqual([]);
    expect(built.states.members.taskStatesLoaded()).toBe(true);
  });

  it('names a state in the space it is invoked in, reads the states again, and refuses a name it has', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    // No space named: the host reads the space's own record, as for an agent's create.
    await built.op('createTaskState', { name: 'Doing', semantic: 'active' });
    expect(built.states.members.taskStates().map((s) => s.slug)).toEqual(['doing']);
    await expect(built.op('createTaskState', { name: 'Doing' })).rejects.toMatchObject({ code: 'slugTaken' });
    expect(built.states.members.taskStates()).toHaveLength(1);
  });

  it('offers the record layer the states in use, and not a retired one', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'To do', semantic: 'open' });
    await built.op('createTaskState', { name: 'Parked', semantic: 'blocked' });
    expect(built.vocabulary()?.('taskState')).toEqual(['to-do', 'parked']);
    expect(built.vocabulary()?.('somethingElse')).toBeUndefined();
    await built.op('setTaskStateRetired', { slug: 'parked', retired: true });
    expect(built.states.members.offeredTaskStates().map((s) => s.slug)).toEqual(['to-do']);
    expect(built.vocabulary()?.('taskState')).toEqual(['to-do']);
    expect(built.states.members.taskStates().map((s) => s.slug)).toEqual(['to-do', 'parked']);
  });

  it('reads the order the community set off the space’s record', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'To do', semantic: 'open' });
    await built.op('createTaskState', { name: 'Done', semantic: 'done' });
    const ds = await built.h.datasets.get('ds-a');
    const space = built.spaces.heldSpace(ds)!;
    await built.op('reorderTaskStates', { space: space.id, slugs: ['done', 'to-do'] });
    // As the live read of the record brings it — drawn from the press on, in the composed store.
    built.setOnScreen((await Space.findAll(ds.handle, { where: { uuid: 'ds-a' }, include: { taskStates: true } }))[0]);
    await flush();
    expect(built.states.members.taskStates().map((s) => s.slug)).toEqual(['done', 'to-do']);
  });

  // What moving into a state asks for is whoever administers the space's to change (`core.updateTaskState`).
  const administer = async (built: Awaited<ReturnType<typeof build>>) =>
    RoleGrant.create((await built.h.datasets.get('ds-a')).handle, { role: 'admin', agent: ME });

  it('changes a state it has — its name, what it counts as, the agreement it asks for — and keeps its slug', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await administer(built);
    await built.op('createTaskState', { name: 'Review', semantic: 'active' });
    await built.op('updateTaskState', { slug: 'review', name: 'In review', semantic: 'blocked', approvals: 2 });
    expect(built.states.members.taskStates()).toMatchObject([
      { slug: 'review', name: 'In review', semantic: 'blocked', approvals: 2 },
    ]);
  });

  it('lets a member rename a state, sending none of what it asks for when that is unchanged', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await administer(built);
    await built.op('createTaskState', { name: 'Review', semantic: 'active' });
    await built.op('updateTaskState', { slug: 'review', approvals: 2 });
    const handle = (await built.h.datasets.get('ds-a')).handle;
    for (const grant of (await RoleGrant.findAll(handle)) as RoleGrant[]) await RoleGrant.delete(handle, grant.id);
    // A form sends every field it shows; the approvals left as they were are not a change of them.
    await built.op('updateTaskState', { slug: 'review', name: 'In review', approvals: 2, approverKind: '' });
    expect(built.states.members.taskStates()).toMatchObject([{ slug: 'review', name: 'In review', approvals: 2 }]);
    await expect(built.op('updateTaskState', { slug: 'review', approvals: 3 })).rejects.toMatchObject({
      code: 'notAdmin',
    });
    expect(built.states.members.taskStates()).toMatchObject([{ approvals: 2 }]);
  });

  it('adds what a state asks to be there first, and takes it away again by position', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await administer(built);
    await built.op('createTaskState', { name: 'Done', semantic: 'done' });
    // As the requirement form names them: by its keys, which the host stores as requirements.
    await built.op('addTaskStateEvidence', {
      slug: 'done',
      requirement: { entity: 'comment', via: 'responses', min: 1 },
    });
    await built.op('addTaskStateEvidence', { slug: 'done', requirement: { entity: 'file', min: 2 } });
    const evidence = () => built.states.members.taskStates()[0].evidence;
    expect(evidence()).toHaveLength(2);
    expect(evidence()[0]).toMatchObject({ via: 'responses', min: 1 });
    await built.op('removeTaskStateEvidence', { slug: 'done', index: 0 });
    expect(evidence()).toHaveLength(1);
    expect(evidence()[0]).toMatchObject({ min: 2 });
  });

  it('brings a retired state back into use', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'Parked', semantic: 'blocked' });
    await built.op('setTaskStateRetired', { slug: 'parked', retired: true });
    expect(built.states.members.offeredTaskStates()).toEqual([]);
    await built.op('setTaskStateRetired', { slug: 'parked', retired: false });
    expect(built.states.members.offeredTaskStates().map((s) => s.slug)).toEqual(['parked']);
  });
});
