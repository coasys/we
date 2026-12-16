/**
 * The workflow store, built.
 *
 * Its logic lives in pure modules with their own tests, but the store wires those together with
 * memos, and a memo runs the moment it is made. One that read a signal declared further down the
 * file crashed the whole app at boot ("Cannot read properties of undefined (reading 'filter')"),
 * and nothing caught it, because nothing built the store. This does.
 *
 * Plain store tests, run once under each engine (Solid, the test port, Vue). Each case has a fresh
 * backend and fresh models.
 */
import { createInMemoryWorkflowPort } from '@we/backend-inmemory';
import type { WorkflowDefinition } from '@we/backend-shared';
import type { Accessor, ReactivityPort, Setter } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { createWorkflowStore, type WorkflowStore } from '../src/shared/stores/WorkflowStore';
import { TASK_WORKFLOW } from '../src/shared/taskWorkflow';
import { reactivityPorts } from './support/engines';

const dataset = { id: 'space-1' };
/** A space's own models, which exist for its dataset only once registered. */
const OWN_MODELS = new Set(['Proposal', 'Sighting', 'Pitch', 'Memo']);
const registered = new Set<string>();
/** How many more `findAll` calls on a model throw, as a dropped connection would. */
const failing = new Map<string, number>();
/** The records each model finds, by entity — what a `findAll` by id answers with. */
const stored: Record<string, Record<string, unknown>[]> = {};
vi.mock('@we/entities', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getEntityForDataset: (entity: string) =>
    OWN_MODELS.has(entity) && !registered.has(entity)
      ? undefined
      : {
          findAll: async (_d: unknown, q: { where: { id: string[] } }) => {
            const left = failing.get(entity) ?? 0;
            if (left > 0) {
              failing.set(entity, left - 1);
              throw new Error('connection dropped');
            }
            return (stored[entity] ?? []).filter((row) => q.where.id.includes(row.id as string));
          },
        },
}));

/** A model the space adopted, as `spaceDefined` lists it. */
const shape = (name: string, properties: Record<string, unknown>, display?: Record<string, string>) => ({
  id: `shape-${name}`,
  name,
  manifest: { entities: { [name]: { properties, ...(display ? { display } : {}) } } },
  problems: [],
});

/**
 * The in-memory port, plus the `watchDefinitions` a backend with other writers has: it fires,
 * asynchronously as a socket would, after a definition is installed or removed. Test-side only — the
 * in-memory backend has one writer and carries no watch of its own.
 */
function withDefinitionWatch(port: ReturnType<typeof createInMemoryWorkflowPort>) {
  const listeners = new Map<object, Set<() => void>>();
  const announce = (dataset: object) => {
    for (const listener of [...(listeners.get(dataset) ?? [])]) queueMicrotask(listener);
  };
  return {
    ...port,
    async install(...args: Parameters<typeof port.install>) {
      await port.install(...args);
      announce(args[0] as object);
    },
    async remove(...args: Parameters<typeof port.remove>) {
      await port.remove(...args);
      announce(args[0] as object);
    },

    async watchDefinitions(dataset: object, onChange: () => void) {
      const set = listeners.get(dataset) ?? new Set<() => void>();
      listeners.set(dataset, set);
      let stopped = false;
      const heard = () => {
        if (!stopped) onChange();
      };
      set.add(heard);
      return () => {
        stopped = true;
        set.delete(heard);
      };
    },
  };
}

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let workflowPort: ReturnType<typeof withDefinitionWatch>;
  /** The foreign-schema snapshot the dataset store reads on navigation. */
  let foreignModels: Accessor<unknown[]>;
  let setForeignModels: Setter<unknown[]>;
  /** The models the space has adopted, as the shape store publishes them. */
  let adoptedShapes: Accessor<unknown[]>;
  let setAdoptedShapes: Setter<unknown[]>;
  /** The space on screen. */
  let space: Accessor<{ id: string }>;
  let setSpace: Setter<{ id: string }>;
  const disposers: (() => void)[] = [];
  /** The workflows the space has put away. */
  let archived: string[] = [];

  beforeEach(() => {
    reactivity = makePort();
    workflowPort = withDefinitionWatch(createInMemoryWorkflowPort(() => 'did:test:me'));
    [foreignModels, setForeignModels] = reactivity.signal<unknown[]>([]);
    [adoptedShapes, setAdoptedShapes] = reactivity.signal<unknown[]>([]);
    [space, setSpace] = reactivity.signal(dataset);
    archived = [];
    registered.clear();
    failing.clear();
    for (const key of Object.keys(stored)) delete stored[key];
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  /** Builds the store with a workflow over `record` started. */
  async function startedOn(workflow: string, record: string, entities: string[] = []): Promise<WorkflowStore> {
    await workflowPort.install(dataset, { ...REVIEW, name: workflow, entities });
    const store = mount();
    await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain(workflow));
    await store.start(workflow, record);
    return store;
  }
  function mount({ admin = true }: { admin?: boolean } = {}): WorkflowStore {
    const spaceStub = {
      taskStates: () => [],
      involvementKinds: () => [],
    };
    let store!: WorkflowStore;
    disposers.push(
      reactivity.root(() => {
        const sessionStore = {
          me: () => ({ id: 'did:test:me', did: 'did:test:me' }),
          ownDids: () => ['did:test:me'],
          backendPorts: () => ({ workflows: workflowPort }),
        } as never;
        const datasetStore = {
          isWeSpace: () => true,
          currentDataset: () => ({ id: space().id, handle: space() }),
          currentDatasetEntities: foreignModels,
        } as never;
        store = createWorkflowStore({
          reactivity,
          firstScreen: { open: () => true },
          toasts: { error: () => {}, info: () => {} },
          sessionStore,
          datasetStore,
          spaceStore: spaceStub,
          policyStore: { canAdministerCurrentSpace: () => admin },
          shapeStore: { spaceDefined: adoptedShapes } as never,
          parts: {
            watches: createWorkflowWatches({ reactivity, sessionStore, datasetStore }),
            taskWorkflow: {
              archivedWorkflows: () => archived,
              moveTask: () => Promise.resolve('moved'),
              withdrawTask: () => Promise.resolve(),
              taskFlow: () => undefined,
              taskRuns: () => undefined,
            },
          },
        });
      }),
    );
    return store;
  }

  const REVIEW: WorkflowDefinition = {
    name: 'review',
    entities: [],
    states: [{ name: 'draft' }, { name: 'published' }],
    transitions: [{ from: 'draft', to: 'published' }],
  };

  describe('the workflow store, built', () => {
    it('mounts, and lists a workflow with its steps and moves', async () => {
      await workflowPort.install(dataset, REVIEW);
      const store = mount();

      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['review']));
      await vi.waitFor(() =>
        expect(store.list()[0]).toMatchObject({
          steps: [
            { name: 'draft', final: false },
            { name: 'published', final: true },
          ],
          moves: [{ from: 'draft', to: 'published' }],
        }),
      );
      expect(store.list().map((f) => f.name)).toEqual(['review']);
    });

    // The Social DNA graph draws a line from a workflow to each of these.
    it('says which models a workflow is for', async () => {
      await workflowPort.install(dataset, { ...REVIEW, entities: ['Post'] });
      const store = mount();

      await vi.waitFor(() => expect(store.list()[0]?.entities).toEqual(['Post']));
    });
  });

  describe('the list, loading', () => {
    // On a shared node the list takes seconds, and an empty list before it answers read as "no workflows".
    it('says it has not answered until it has', async () => {
      const store = mount();
      expect(store.listLoaded()).toBe(false);
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));
    });
  });

  describe('a workflow another member changes while the space is open', () => {
    // Their install reaches this space as links; the list read at open did not see them.
    it('lists one installed after the space was opened, without a switch', async () => {
      const store = mount();
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));
      expect(store.list()).toEqual([]);

      await workflowPort.install(dataset, REVIEW);

      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['review']));
      await vi.waitFor(() => expect(store.list()[0]?.steps.map((s) => s.name)).toEqual(['draft', 'published']));
    });

    it('draws a workflow they edited with its new steps, and drops one they removed', async () => {
      await workflowPort.install(dataset, REVIEW);
      const store = mount();
      await vi.waitFor(() => expect(store.list()[0]?.steps).toHaveLength(2));

      await workflowPort.install(dataset, {
        ...REVIEW,
        states: [...REVIEW.states, { name: 'archived' }],
        transitions: [...REVIEW.transitions, { from: 'published', to: 'archived' }],
      });
      await vi.waitFor(() => expect(store.list()[0]?.steps.map((s) => s.name)).toContain('archived'));

      await workflowPort.remove(dataset, 'review');
      await vi.waitFor(() => expect(store.list()).toEqual([]));
    });

    it('keeps the list on screen while it is read again', async () => {
      await workflowPort.install(dataset, REVIEW);
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['review']));

      await workflowPort.install(dataset, { ...REVIEW, name: 'second' });
      // Never an empty list between the two answers.
      for (let i = 0; i < 20 && store.list().length < 2; i++) {
        expect(store.list().length).toBeGreaterThan(0);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      await vi.waitFor(() =>
        expect(
          store
            .list()
            .map((f) => f.name)
            .sort(),
        ).toEqual(['review', 'second']),
      );
    });

    // A definition read for the space somebody just left lands after the switch; definitions are keyed by
    // workflow name alone, so it would draw the old steps in a new space's workflow of the same name.
    it('does not draw a definition read for the space it left in the one it is in', async () => {
      const other = { id: 'space-2' };
      await workflowPort.install(dataset, REVIEW);
      await workflowPort.install(other, { ...REVIEW, states: [{ name: 'only' }], transitions: [] });
      const store = mount();
      await vi.waitFor(() => expect(store.list()[0]?.steps).toHaveLength(2));

      const read = workflowPort.read.bind(workflowPort);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      workflowPort.read = async (h: never, name: string) => {
        const answer = await read(h, name);
        if (h === (dataset as never)) await gate;
        return answer;
      };
      await workflowPort.install(dataset, {
        ...REVIEW,
        states: [...REVIEW.states, { name: 'archived' }],
        transitions: [...REVIEW.transitions, { from: 'published', to: 'archived' }],
      });
      await new Promise((resolve) => setTimeout(resolve, 20));

      setSpace(other);
      await vi.waitFor(() => expect(store.list()[0]?.steps.map((step) => step.name)).toEqual(['only']));
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(store.list()[0]?.steps.map((step) => step.name)).toEqual(['only']);
    });

    // Two reads of one workflow in one space, the older finishing last: it must not draw over the newer.
    it('keeps the newer read of a definition when an older read of it finishes later', async () => {
      await workflowPort.install(dataset, REVIEW);
      const store = mount();
      await vi.waitFor(() => expect(store.list()[0]?.steps).toHaveLength(2));

      const read = workflowPort.read.bind(workflowPort);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      let reads = 0;
      workflowPort.read = async (h: never, name: string) => {
        const mine = ++reads;
        const answer = await read(h, name);
        if (mine === 1) await gate;
        return answer;
      };
      await workflowPort.install(dataset, {
        ...REVIEW,
        states: [...REVIEW.states, { name: 'archived' }],
        transitions: [...REVIEW.transitions, { from: 'published', to: 'archived' }],
      });
      await vi.waitFor(() => expect(reads).toBe(1));
      await workflowPort.install(dataset, {
        ...REVIEW,
        states: [...REVIEW.states, { name: 'archived' }, { name: 'retired' }],
        transitions: [
          ...REVIEW.transitions,
          { from: 'published', to: 'archived' },
          { from: 'archived', to: 'retired' },
        ],
      });
      await vi.waitFor(() => expect(store.list()[0]?.steps.map((step) => step.name)).toContain('retired'));

      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(store.list()[0]?.steps.map((step) => step.name)).toContain('retired');
    });

    it('lets go of the watch when the space changes, and hears nothing of the one it left', async () => {
      const store = mount();
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));
      const other = { id: 'space-2' };
      setSpace(other);
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));

      await workflowPort.install(dataset, REVIEW);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(store.list()).toEqual([]);

      await workflowPort.install(other, { ...REVIEW, name: 'there' });
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['there']));
    });
  });

  describe('a record, from its inspector', () => {
    // So a record can be moved where it is, rather than only from the Workflows page.
    it('says where it can be moved next', async () => {
      await workflowPort.install(dataset, REVIEW);
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('review'));
      await store.start('review', 'r1');
      await vi.waitFor(() =>
        expect(store.byRecord()['r1']?.[0]).toMatchObject({ next: [{ name: 'published' }], asks: [] }),
      );
    });
  });

  describe('saving a workflow the template wrote', () => {
    const CHECKS: WorkflowDefinition = { ...REVIEW, name: 'Checks' };

    it('writes it, holds its definition and lists it, answering its name', async () => {
      const store = mount();
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));
      await expect(store.save(CHECKS, true)).resolves.toBe('Checks');
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('Checks'));
      await vi.waitFor(() => expect(store.details().Checks?.definition).toEqual(CHECKS));
    });

    it('refuses a new one named like another, and one a backend would refuse', async () => {
      await workflowPort.install(dataset, CHECKS);
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('Checks'));
      await expect(store.save(CHECKS, true)).rejects.toThrow('There is already a workflow called "Checks".');
      await expect(store.save({ ...CHECKS, name: 'not a name' }, true)).rejects.toThrow('not a workflow name');
      // Saving an edit of it keeps its name.
      await expect(store.save({ ...CHECKS, hint: 'Checked first.' }, false)).resolves.toBe('Checks');
    });

    it('refuses anybody who does not administer the space', async () => {
      const store = mount({ admin: false });
      await vi.waitFor(() => expect(store.listLoaded()).toBe(true));
      await expect(store.save(CHECKS, true)).rejects.toThrow('Only whoever administers this space');
      expect(store.details().Checks).toBeUndefined();
    });
  });

  describe('the records running through a flow', () => {
    const COUNTED: WorkflowDefinition = { ...REVIEW, name: 'counted' };

    // A record at a final step has finished: Flows in the space tree counts what is running, not every
    // record that ever went through.
    it('leaves out records at a final step', async () => {
      await workflowPort.install(dataset, COUNTED);
      await workflowPort.start(dataset, 'counted', 'c1');
      await workflowPort.start(dataset, 'counted', 'c2');
      await workflowPort.move(dataset, 'counted', 'c2', 'published');
      const store = mount();
      await vi.waitFor(() => expect(store.list().find((f) => f.name === 'counted')?.running).toBe(1));
    });

    // The list is read once, so a count copied from it never moved: a run started here, or by
    // somebody else, has to show from the watched records.
    it('follows a run started here and one started by somebody else, with no refresh', async () => {
      const LIVE: WorkflowDefinition = { ...REVIEW, name: 'live' };
      await workflowPort.install(dataset, LIVE);
      const store = mount();
      await vi.waitFor(() => expect(store.list().find((f) => f.name === 'live')?.running).toBe(0));
      await store.start('live', 'l1');
      await vi.waitFor(() => expect(store.list().find((f) => f.name === 'live')?.running).toBe(1));
      await workflowPort.start(dataset, 'live', 'l2');
      await vi.waitFor(() => expect(store.list().find((f) => f.name === 'live')?.running).toBe(2));
      await store.move('live', 'l1', 'published');
      await vi.waitFor(() => expect(store.list().find((f) => f.name === 'live')?.running).toBe(1));
    });
  });

  describe('what is going on across the flows', () => {
    const STAGED: WorkflowDefinition = {
      name: 'staged',
      entities: [],
      states: [{ name: 'draft' }, { name: 'review' }, { name: 'published' }],
      transitions: [
        { from: 'draft', to: 'review' },
        { from: 'review', to: 'published' },
      ],
    };

    // The space tree lists every running record, the liveliest first: a run moved since another started
    // comes before it, and one at a final step has finished and is not listed.
    it('lists the records still running, the one with the latest activity first, finished ones left out', async () => {
      await workflowPort.install(dataset, STAGED);
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('staged'));
      await store.start('staged', 'a1');
      await store.start('staged', 'a2');
      await store.move('staged', 'a1', 'review');
      await workflowPort.start(dataset, 'staged', 'a3', { at: 'published' });

      const staged = () => store.active().filter((row) => row.workflow === 'staged');
      await vi.waitFor(() => expect(staged().map((row) => row.record)).toEqual(['a1', 'a2']));
      expect(staged()[0]).toMatchObject({ label: 'Staged', state: 'review', stateLabel: 'Review', waiting: 0 });
      expect(staged()[0]?.lastActivity).toMatch(/^\d{4}-/);
    });

    /*
      Reading a workflow again kept nothing in its place until the read landed: the workflow drawn went
      to nothing — the tree lit Active flows instead of the record chosen — and none of its records
      counted as running, so its rows went and came back. Each row has an id, so a list keeps it in place.
    */
    it('keeps a workflow drawn and its records listed while the list is read again', async () => {
      await workflowPort.install(dataset, { ...STAGED, name: 'kept' });
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('kept'));
      await store.start('kept', 'k1');
      await vi.waitFor(() => expect(store.active().find((row) => row.workflow === 'kept')?.id).toBe('kept|k1'));
      await vi.waitFor(() => expect(store.details().kept?.records.map((r) => r.id)).toEqual(['k1']));

      const reading = store.refreshWorkflows();
      expect(store.details().kept?.label).toBe('Kept');
      expect(store.active().filter((row) => row.workflow === 'kept')).toHaveLength(1);
      await reading;
      expect(store.details().kept?.records.map((r) => r.id)).toEqual(['k1']);
    });

    // Only the open workflow's records were named, so a list across every flow read "Record 3f9a2c".
    it('names a record of every workflow, not only one a page shows', async () => {
      stored.TaskBlock = [{ id: 'n1', title: 'Fix the roof' }];
      await workflowPort.install(dataset, { ...STAGED, name: 'unopened' });
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toContain('unopened'));
      await workflowPort.start(dataset, 'unopened', 'n1');
      await vi.waitFor(() =>
        expect(store.active().find((row) => row.record === 'n1')).toMatchObject({
          title: 'Fix the roof',
          kind: 'Task',
        }),
      );
    });
  });

  describe('a record going through a workflow, drawn', () => {
    // Every row read "Untitled": a record of the space's own model was looked for before that model was
    // registered, the miss was kept for good, and its naming field was not one the store knew.
    it("is named by its model's naming field once the space's models are read", async () => {
      stored.Proposal = [{ id: 'r9', headline: 'Fix the roof' }];
      const store = await startedOn('proposals', 'r9');
      await vi.waitFor(() => expect(store.details().proposals?.records.map((r) => r.title)).toEqual(['Record r9']));

      registered.add('Proposal');
      setForeignModels([
        {
          name: 'Proposal',
          targetClass: 'Proposal',
          properties: [
            {
              name: 'headline',
              predicate: 'x://headline',
              type: 'string',
              isCollection: false,
              required: true,
              writable: true,
            },
          ],
        },
      ]);
      await vi.waitFor(() =>
        expect(store.details().proposals?.records[0]).toMatchObject({
          title: 'Fix the roof',
          kind: 'Proposal',
          stateLabel: 'Draft',
        }),
      );
    });

    // The foreign snapshot is read on navigation; a model made in this session is only in `spaceDefined`.
    it('is found in a model the space adopts after its models were read', async () => {
      stored.Sighting = [{ id: 's1', title: 'Saw a fox' }];
      const store = await startedOn('sightings', 's1');
      await vi.waitFor(() => expect(store.details().sightings?.records.map((r) => r.title)).toEqual(['Record s1']));

      registered.add('Sighting');
      setAdoptedShapes([...adoptedShapes(), shape('Sighting', { title: { type: 'string' } })]);
      await vi.waitFor(() =>
        expect(store.details().sightings?.records[0]).toMatchObject({ title: 'Saw a fox', kind: 'Sighting' }),
      );
    });

    // `buildEntityManifest` names no property, so a declared title has to come from the adopted shape.
    it('is named by the field its model declares as its title, not the one called title', async () => {
      stored.Pitch = [{ id: 'p1', title: 'internal ref', headline: 'Fix the roof' }];
      registered.add('Pitch');
      setAdoptedShapes([
        ...adoptedShapes(),
        shape('Pitch', { title: { type: 'string' }, headline: { type: 'string' } }, { title: 'headline' }),
      ]);
      const store = await startedOn('pitches', 'p1');
      await vi.waitFor(() => expect(store.details().pitches?.records[0]).toMatchObject({ kind: 'Pitch' }));
      expect(store.details().pitches?.records[0]?.title).toBe('Fix the roof');
    });

    // A failed read is not an answer: the record is looked for again rather than kept as a miss.
    it('is looked for again after a read that failed', async () => {
      stored.Memo = [{ id: 'm1', title: 'Rent is due' }];
      registered.add('Memo');
      // The first read fails.
      failing.set('Memo', 1);
      const store = await startedOn('memos', 'm1', ['Memo']);
      await vi.waitFor(() => expect(failing.get('Memo')).toBe(0));
      expect(store.details().memos?.records[0]?.title).toBe('Record m1');

      // The run moving is the next time the list changes; the record is looked for again then.
      await store.move('memos', 'm1', 'published');
      await vi.waitFor(() => expect(store.details().memos?.records[0]?.title).toBe('Rent is due'));
    });
  });

  describe('another space', () => {
    // Forgetting the last space and reading the next were five sibling effects, right only in the
    // order Solid happened to run them; they are one now, forgetting first.
    it('forgets the last space’s workflows, definitions and history, and lists the new space’s', async () => {
      const other = { id: 'space-2' };
      await workflowPort.install(dataset, REVIEW);
      await workflowPort.install(other, { ...REVIEW, name: 'elsewhere', states: [{ name: 'only' }], transitions: [] });
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['review']));
      await store.start('review', 'r1');
      await store.loadMoves('review', 'r1');
      await vi.waitFor(() => expect(store.details().review?.label).toBe('Review'));

      setSpace(other);
      expect(store.details()).toEqual({});
      expect(store.moves()).toEqual({});
      expect(store.listLoaded()).toBe(false);
      await vi.waitFor(() => expect(store.list().map((f) => f.name)).toEqual(['elsewhere']));
      await vi.waitFor(() => expect(store.list()[0]?.steps.map((step) => step.name)).toEqual(['only']));
      expect(store.listLoaded()).toBe(true);
    });
  });

  describe('every workflow the space runs', () => {
    const TASKS: WorkflowDefinition = { ...REVIEW, name: TASK_WORKFLOW, entities: ['TaskBlock'] };

    // A card's chips and a record's inspector skipped the task states' own workflow, so a template had
    // no way to read a task's place in it but the board's own wrapper.
    it('holds the task-state workflow beside the rest, in runs, byRecord and details', async () => {
      await workflowPort.install(dataset, TASKS);
      await workflowPort.install(dataset, REVIEW);
      await workflowPort.start(dataset, TASK_WORKFLOW, 't1');
      await workflowPort.start(dataset, 'review', 't1');
      const store = mount();
      await vi.waitFor(() => expect(store.runs()[TASK_WORKFLOW]?.map((run) => run.record)).toEqual(['t1']));
      await vi.waitFor(() =>
        expect(
          store
            .byRecord()
            .t1?.map((chip) => chip.workflow)
            .sort(),
        ).toEqual([TASK_WORKFLOW, 'review'].sort()),
      );
      await vi.waitFor(() => expect(Object.keys(store.details()).sort()).toEqual([TASK_WORKFLOW, 'review'].sort()));
      expect(store.details()[TASK_WORKFLOW]?.editable).toBe(false);
      expect(store.list().find((f) => f.name === TASK_WORKFLOW)?.entities).toEqual(['TaskBlock']);
    });

    it('leaves a workflow put away out of runs and details, and lists it', async () => {
      archived = ['review'];
      await workflowPort.install(dataset, REVIEW);
      await workflowPort.start(dataset, 'review', 'r1');
      const store = mount();
      await vi.waitFor(() => expect(store.list().map((f) => [f.name, f.archived])).toEqual([['review', true]]));
      expect(store.runs()).toEqual({});
      expect(store.details()).toEqual({});
    });

    it('answers what a move came to, and reads a record’s moves into its workflow’s history', async () => {
      const store = await startedOn('review', 'r1');
      await expect(store.move('review', 'r1', 'published')).resolves.toMatchObject({
        status: 'done',
        value: { outcome: 'moved' },
      });
      await expect(store.move('review', 'r1', 'draft')).resolves.toMatchObject({
        status: 'refused',
        why: 'not-allowed',
      });
      await store.loadMoves('review', 'r1');
      expect(store.moves().review?.r1?.map((step) => [step.from, step.to])).toEqual([['draft', 'published']]);
    });
  });
});
