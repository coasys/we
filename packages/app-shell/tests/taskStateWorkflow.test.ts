/**
 * The workflow store's task-state part: the space's task states as a workflow, installed and watched
 * for the board; who may change how tasks move and put a workflow away; and one watch of the workflow
 * however many readers follow it — the board, and the Workflows page with it open.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { Space, TaskState } from '@we/entities';
import type { Setter } from '@we/reactivity';
import { afterEach, describe, expect, it } from 'vitest';

import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { createSpaceTaskStates } from '../src/shared/stores/space/taskStates';
import { createSpaceWrites } from '../src/shared/stores/space/writes';
import { createTaskStateWorkflow, type TaskStateWorkflow } from '../src/shared/stores/workflow/taskStateWorkflow';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { createWorkflowStore, type WorkflowStore } from '../src/shared/stores/WorkflowStore';
import { TASK_WORKFLOW } from '../src/shared/taskWorkflow';
import { createTaskWorkflowLive, type TaskWorkflowLive } from '../src/shared/taskWorkflowLive';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, type SpaceHarness, spaceHarness } from './support/spaceParts';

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
    workflow: TaskStateWorkflow;
    workflowStore: WorkflowStore;
    live: TaskWorkflowLive;
    setOnScreen: Setter<Space | null>;
    admin: { yes: boolean };
    /** Every watch the backend was asked to begin, by workflow name. */
    watched: string[];
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [{ id: 'ds-a', name: 'Allotment' }]);
    await Space.create((await h.datasets.get('ds-a')).handle, { uuid: 'ds-a', name: 'Space ds-a' });
    const { reactivity } = h;
    const admin = { yes: true };
    const watched: string[] = [];
    // Counted where the backend is asked, so every reader's watch shows up here, whoever began it.
    const port = h.ports.workflows!;
    const watch = port.watch.bind(port);
    port.watch = (dataset, name, onChange) => {
      watched.push(name);
      return watch(dataset, name, onChange);
    };
    const live = createTaskWorkflowLive(reactivity.signal);
    let spaces!: SpaceList;
    let workflow!: TaskStateWorkflow;
    let workflowStore!: WorkflowStore;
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
        const writes = createSpaceWrites({
          ...h.ctx,
          spaces,
          onScreen: {
            currentSpace: onScreen,
            // What a write shows lands on the record on screen, as the navigation part's would.
            showOnScreen: (_ds, fields) => {
              const shown = reactivity.untrack(onScreen);
              if (shown)
                writeOnScreen(Object.assign(Object.create(Object.getPrototypeOf(shown) as object), shown, fields));
            },
          },
        });
        const states = createSpaceTaskStates({
          ...h.ctx,
          onScreen: { currentSpace: onScreen, pushedOnScreen: () => false },
        });
        // Built as the composition builds them: the watches first, then this part, then the store.
        const watches = createWorkflowWatches({
          reactivity,
          sessionStore: h.ctx.sessionStore,
          datasetStore: h.ctx.datasetStore,
        });
        workflow = createTaskStateWorkflow({
          ...h.ctx,
          currentSpace: onScreen,
          taskStates: states.taskStates,
          taskStatesRead: states.taskStatesRead,
          writes,
          canAdministerCurrentSpace: () => admin.yes,
          taskWorkflowLive: live,
          watches,
        });
        workflowStore = createWorkflowStore({
          reactivity,
          firstScreen: { open: () => true },
          toasts: h.ctx.toasts,
          sessionStore: h.ctx.sessionStore,
          datasetStore: h.ctx.datasetStore,
          spaceStore: {
            taskStates: states.taskStates,
            involvementTypes: () => [],
            canAdministerCurrentSpace: () => admin.yes,
          },
          shapeStore: { spaceShapes: () => [] } as never,
          parts: { watches, taskWorkflow: workflow },
        });
      }),
    );
    await spaces.members.loadSpaces();
    return { h, spaces, workflow, workflowStore, live, setOnScreen, admin, watched };
  }

  async function enter(built: Built, id: string) {
    built.h.datasets.show(id);
    built.setOnScreen(built.spaces.heldSpace(await built.h.datasets.get(id))!);
    await flush();
  }

  /** A space whose "Review" state asks for two approvals, so it has a task workflow. */
  async function withAgreement(built: Built) {
    await TaskState.create((await built.h.datasets.get('ds-a')).handle, {
      name: 'Review',
      slug: 'review',
      semantic: 'active',
      approvals: 2,
    });
  }

  it('lets only whoever administers the space change how tasks move', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    built.admin.yes = false;
    await expect(built.workflow.members.setTaskWorkflowRule('next')).rejects.toThrow(/administers/);
    await expect(built.workflow.members.setWorkflowArchived('review', true)).rejects.toThrow(/administers/);
    expect(built.workflow.members.taskWorkflowEnabled()).toBe(false);
  });

  it('lets whoever administers the space set how tasks move and put a workflow away', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.workflow.members.setTaskWorkflowRule('next');
    await built.workflow.members.setWorkflowArchived('review', true);
    expect(built.workflow.members.archivedWorkflows()).toEqual(['review']);
    const handle = (await built.h.datasets.get('ds-a')).handle;
    const [stored] = (await Space.findAll(handle, {})) as Space[];
    expect(stored.taskWorkflowRule).toBe('next');
    await built.workflow.members.setWorkflowArchived('review', false);
    expect(built.workflow.members.archivedWorkflows()).toEqual([]);
  });

  it('agrees with or withdraws from nothing, quietly, when no move is waiting', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    await built.workflow.members.approveTaskMove('task-1');
    await built.workflow.members.withdrawTaskMove('task-1');
    expect(built.h.toasts.said).toEqual([]);
  });

  it('installs the task workflow and draws it on the board once its runs are watched', async () => {
    const built = await build();
    await withAgreement(built);
    await enter(built, 'ds-a');
    expect(built.workflow.members.taskWorkflowEnabled()).toBe(true);
    expect(built.live.view()).toMatchObject({ view: { workflow: TASK_WORKFLOW }, rules: { review: { approvals: 2 } } });
  });

  it('watches the task workflow once, with the board and the Workflows page both following it', async () => {
    const built = await build();
    await withAgreement(built);
    await enter(built, 'ds-a');
    await built.workflowStore.openWorkflow(TASK_WORKFLOW);
    await flush();
    expect(built.workflowStore.open()).toMatchObject({ managedBy: 'task-states', recordsLoaded: true });
    expect(built.watched.filter((name) => name === TASK_WORKFLOW)).toEqual([TASK_WORKFLOW]);
    // Closed on the page, the board still has it — the same watch, not a new one.
    built.workflowStore.closeWorkflow();
    await flush();
    expect(built.live.view()).not.toBeNull();
    expect(built.watched.filter((name) => name === TASK_WORKFLOW)).toEqual([TASK_WORKFLOW]);
  });
});
