/**
 * The space store's vocabulary part: the space's task states and kinds of involvement read live, one
 * per slug, the states in the order the space's own live read carries; nothing drawn until all three
 * reads have answered; what the record layer is offered; and the task-states part's host work around
 * the operations that name, change and retire states. The workflow over them is
 * `taskStateWorkflow.test.ts`'s.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { getEntity, RoleGrant, RoleRevocation, Space, TaskState } from '@we/entities';
import type { LiveQuery } from '@we/query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSpaceTaskStates, type SpaceTaskStates } from '../src/shared/stores/space/taskStates';
import { createSpaceVocabulary, type SpaceVocabulary } from '../src/shared/stores/space/vocabulary';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

/** A live query that answers nothing until `gate` opens, then answers as `live` does. */
function held<T>(live: LiveQuery<T>, gate: Promise<void>): LiveQuery<T> {
  return {
    first: gate.then(() => live.first),
    getSnapshot: () => live.getSnapshot(),
    subscribe: (fn) => {
      let stop: (() => void) | undefined;
      let stopped = false;
      void gate.then(() => {
        if (!stopped) stop = live.subscribe(fn);
      });
      return () => {
        stopped = true;
        stop?.();
      };
    },
    dispose: () => live.dispose(),
  };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    // What one test predicted is drawn for a while after it lands; the next test's dataset has the same id.
    testPredictions.clear();
  });

  interface Built {
    h: SpaceHarness;
    vocabulary: SpaceVocabulary;
    /** Invoke a core operation in the space on screen, as Settings does. */
    op: (name: string, args: Record<string, unknown>) => Promise<unknown>;
    vocabularies: SpaceVocabulary['vocabularies'];
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    for (const id of ['ds-a', 'ds-b']) {
      await Space.create((await h.datasets.get(id)).handle, { uuid: id, name: `Space ${id}` });
    }
    let vocabulary!: SpaceVocabulary;
    let states!: SpaceTaskStates;
    disposers.push(
      h.reactivity.root(() => {
        vocabulary = createSpaceVocabulary(h.ctx);
        states = createSpaceTaskStates({ ...h.ctx, vocabulary });
      }),
    );
    // As `wireHost` registers them.
    for (const [name, steps] of Object.entries(states.hostSteps))
      disposers.push(h.ctx.operations.hostSteps(name, steps));
    const op = (name: string, args: Record<string, unknown>) => h.ctx.runCore(name, args);
    return { h, vocabulary, op, vocabularies: vocabulary.vocabularies };
  }

  async function enter(built: Built, id: string) {
    built.h.datasets.show(id);
    await flush();
  }

  /** The id of a dataset's own Space record. */
  const spaceId = async (built: Built, id: string) =>
    (await Space.findAll((await built.h.datasets.get(id)).handle, {}))[0]!.id;

  it('reads the space’s states, ordered by what each counts as', async () => {
    const built = await build();
    const handle = (await built.h.datasets.get('ds-a')).handle;
    await TaskState.create(handle, { name: 'Done', slug: 'done', semantic: 'done' });
    await TaskState.create(handle, { name: 'To do', slug: 'todo', semantic: 'open' });
    await enter(built, 'ds-a');
    const { members } = built.vocabulary;
    expect(members.vocabularyLoaded()).toBe(true);
    expect(members.taskStates().map((s) => [s.slug, s.name])).toEqual([
      ['todo', 'To do'],
      ['done', 'Done'],
    ]);
  });

  it('follows a state somebody else names, and forgets them all in another space', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    expect(built.vocabulary.members.taskStates()).toEqual([]);
    await TaskState.create((await built.h.datasets.get('ds-a')).handle, {
      name: 'Blocked',
      slug: 'blocked',
      semantic: 'blocked',
    });
    await flush();
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['blocked']);
    await enter(built, 'ds-b');
    expect(built.vocabulary.members.taskStates()).toEqual([]);
    expect(built.vocabulary.members.vocabularyLoaded()).toBe(true);
  });

  it('names a state in the space it is invoked in, reads the states again, and refuses a name it has', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    // No space named: the host reads the space's own record, as for an agent's create.
    await built.op('createTaskState', { name: 'Doing', semantic: 'active' });
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['doing']);
    await expect(built.op('createTaskState', { name: 'Doing' })).rejects.toMatchObject({ code: 'slugTaken' });
    expect(built.vocabulary.members.taskStates()).toHaveLength(1);
  });

  it('offers the record layer the states in use, and not a retired one', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'To do', semantic: 'open' });
    await built.op('createTaskState', { name: 'Parked', semantic: 'blocked' });
    expect(built.vocabularies('taskState')).toEqual(['to-do', 'parked']);
    expect(built.vocabularies('somethingElse')).toBeUndefined();
    await built.op('setTaskStateRetired', { slug: 'parked', retired: true });
    expect(built.vocabulary.members.offeredTaskStates().map((s) => s.slug)).toEqual(['to-do']);
    expect(built.vocabularies('taskState')).toEqual(['to-do']);
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['to-do', 'parked']);
  });

  it('reads the order the community set off the space’s own live read, and draws a reorder from the press', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'To do', semantic: 'open' });
    await built.op('createTaskState', { name: 'Done', semantic: 'done' });
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['to-do', 'done']);
    const ds = await built.h.datasets.get('ds-a');
    // Held before it lands: what is drawn meanwhile is the operation's prediction, through the read.
    let land!: () => void;
    const landing = built.h.ctx.operations.invoke(
      'core.reorderTaskStates',
      { space: await spaceId(built, 'ds-a'), slugs: ['done', 'to-do'] },
      { dataset: ds.handle, invoker: ME, before: () => new Promise<void>((resolve) => (land = resolve)) },
    );
    await vi.waitFor(() => expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['done', 'to-do']));
    land();
    await landing;
    await flush();
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['done', 'to-do']);
  });

  it('draws nothing until the states, the kinds and the space’s own read have all answered', async () => {
    const built = await build();
    const handle = (await built.h.datasets.get('ds-a')).handle;
    const todo = await TaskState.create(handle, { name: 'To do', slug: 'todo', semantic: 'open' });
    const done = await TaskState.create(handle, { name: 'Done', slug: 'done', semantic: 'done' });
    const [record] = await Space.findAll(handle, {});
    await Space.update(handle, record!.id, { taskStates: [done.id, todo.id] });
    // The space's own read is the only one that has not answered.
    const SpaceClass = getEntity('Space') as unknown as { query: (...a: unknown[]) => LiveQuery<unknown> };
    const real = SpaceClass.query.bind(SpaceClass);
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const spy = vi.spyOn(SpaceClass, 'query').mockImplementation((...args) => held(real(...args), gate));
    try {
      await enter(built, 'ds-a');
      expect(built.vocabulary.vocabularyLoaded()).toBe(false);
      expect(built.vocabulary.members.vocabularyLoaded()).toBe(false);
      // Never what the states would be in without the order, which would then move.
      expect(built.vocabulary.members.taskStates()).toEqual([]);
      open();
      await flush();
      expect(built.vocabulary.vocabularyLoaded()).toBe(true);
      expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['done', 'todo']);
    } finally {
      spy.mockRestore();
    }
  });

  it('breaks a tie between states of one meaning by slug, whatever order they were made in', async () => {
    const built = await build();
    const handle = (await built.h.datasets.get('ds-a')).handle;
    await TaskState.create(handle, { name: 'Zebra', slug: 'zebra', semantic: 'open' });
    await TaskState.create(handle, { name: 'Apple', slug: 'apple', semantic: 'open' });
    await enter(built, 'ds-a');
    expect(built.vocabulary.members.taskStates().map((s) => s.slug)).toEqual(['apple', 'zebra']);
  });

  it('keeps a state’s object while it reads the same', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.op('createTaskState', { name: 'To do', semantic: 'open' });
    const before = built.vocabulary.members.taskStates()[0];
    await built.op('createTaskState', { name: 'Done', semantic: 'done' });
    expect(built.vocabulary.members.taskStates()[0]).toBe(before);
  });

  it('reads the kinds per space, offers the ones in use, and names a new one', async () => {
    const { h, vocabulary } = await build();
    expect(vocabulary.members.vocabularyLoaded()).toBe(true);
    expect(vocabulary.members.involvementKinds()).toEqual([]);
    h.datasets.show('ds-a');
    await flush();
    expect(vocabulary.members.vocabularyLoaded()).toBe(true);
    await h.ctx.runCore('createInvolvementType', { name: 'Shepherd', semantic: 'responsible' });
    await h.ctx.runCore('createInvolvementType', { name: 'Reviewer', semantic: 'reviewing' });
    expect(vocabulary.members.involvementKinds().map((kind) => kind.slug)).toEqual(['shepherd', 'reviewer']);
    await h.ctx.runCore('setInvolvementTypeRetired', { slug: 'reviewer', retired: true });
    expect(vocabulary.members.offeredInvolvementKinds().map((kind) => kind.slug)).toEqual(['shepherd']);
    h.datasets.show('ds-b');
    await flush();
    expect(vocabulary.members.involvementKinds()).toEqual([]);
  });

  it('changes a kind it has and keeps its slug, and refuses a second of one name', async () => {
    const { h, vocabulary } = await build();
    h.datasets.show('ds-a');
    await flush();
    await h.ctx.runCore('createInvolvementType', { name: 'Shepherd', semantic: 'responsible' });
    await h.ctx.runCore('updateInvolvementType', {
      slug: 'shepherd',
      name: 'Steward',
      semantic: 'reviewing',
      appliesTo: ['TaskBlock', 'EventBlock'],
    });
    expect(vocabulary.members.involvementKinds()).toMatchObject([
      { slug: 'shepherd', name: 'Steward', semantic: 'reviewing', appliesTo: ['TaskBlock', 'EventBlock'] },
    ]);
    await expect(h.ctx.runCore('createInvolvementType', { name: 'Shepherd' })).rejects.toMatchObject({
      code: 'slugTaken',
    });
    expect(vocabulary.members.involvementKinds()).toHaveLength(1);
  });
  // What moving into a state asks for is whoever administers the space's to change (`core.updateTaskState`).
  const administer = async (built: Built) =>
    RoleGrant.create((await built.h.datasets.get('ds-a')).handle, { role: 'admin', agent: ME });

  it('changes a state it has — its name, what it counts as, the agreement it asks for — and keeps its slug', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await administer(built);
    await built.op('createTaskState', { name: 'Review', semantic: 'active' });
    await built.op('updateTaskState', { slug: 'review', name: 'In review', semantic: 'blocked', approvals: 2 });
    expect(built.vocabulary.members.taskStates()).toMatchObject([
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
    // Somebody else made admin, and every grant of this person's taken away: having made the space no longer counts.
    await RoleGrant.create(handle, { role: 'admin', agent: 'did:test:somebody' });
    for (const grant of (await RoleGrant.findAll(handle)) as RoleGrant[])
      if (grant.agent !== 'did:test:somebody') await RoleRevocation.create(handle, { grant: grant.id });
    // A form sends every field it shows; the approvals left as they were are not a change of them.
    await built.op('updateTaskState', { slug: 'review', name: 'In review', approvals: 2, approverKind: '' });
    expect(built.vocabulary.members.taskStates()).toMatchObject([{ slug: 'review', name: 'In review', approvals: 2 }]);
    await expect(built.op('updateTaskState', { slug: 'review', approvals: 3 })).rejects.toMatchObject({
      code: 'notAdmin',
    });
    expect(built.vocabulary.members.taskStates()).toMatchObject([{ approvals: 2 }]);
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
    const evidence = () => built.vocabulary.members.taskStates()[0].evidence;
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
    expect(built.vocabulary.members.offeredTaskStates()).toEqual([]);
    await built.op('setTaskStateRetired', { slug: 'parked', retired: false });
    expect(built.vocabulary.members.offeredTaskStates().map((s) => s.slug)).toEqual(['parked']);
  });
});
