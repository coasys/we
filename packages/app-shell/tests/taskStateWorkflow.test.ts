/**
 * The workflow store's task-state part: the space's task states as a workflow, installed and watched
 * for the board; who may change how tasks move and put a workflow away; and one watch of the workflow
 * however many readers follow it — the board, and the Workflows page with it open.
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { Space, TaskState } from '@we/entities';
import { afterEach, describe, expect, it } from 'vitest';

import { createSpaceList, type SpaceList } from '../src/shared/stores/space/spaces';
import { createSpaceVocabulary } from '../src/shared/stores/space/vocabulary';
import { createTaskStateWorkflow, type TaskStateWorkflow } from '../src/shared/stores/workflow/taskStateWorkflow';
import { createWorkflowWatches } from '../src/shared/stores/workflow/watches';
import { createWorkflowStore, type WorkflowStore } from '../src/shared/stores/WorkflowStore';
import { TASK_WORKFLOW } from '../src/shared/taskWorkflow';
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
    workflow: TaskStateWorkflow;
    workflowStore: WorkflowStore;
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
    let spaces!: SpaceList;
    let workflow!: TaskStateWorkflow;
    let workflowStore!: WorkflowStore;
    disposers.push(
      reactivity.root(() => {
        // The space on screen, as the spaces list follows it: the same live read the navigation part's is.
        const onScreen = () => {
          const ds = h.ctx.datasetStore.currentDataset();
          return ds ? (spaces.heldSpace(ds) ?? null) : null;
        };
        spaces = createSpaceList({
          emailCheck: () => null,
          ...h.ctx,
          routeStore: { segments: () => [], navigate: () => {} },
          templateStore: { appTemplate: () => null, preloadSpaceTemplates: () => Promise.resolve() } as never,
          shapeStore: { addRecordTypes: () => Promise.resolve([]) } as never,
        });
        const states = createSpaceVocabulary(h.ctx);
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
          administersCurrentSpace: () => admin.yes,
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
            involvementKinds: () => [],
          },
          policyStore: { canAdministerCurrentSpace: () => admin.yes },
          shapeStore: { spaceDefined: () => [] } as never,
          parts: { watches, taskWorkflow: workflow },
        });
      }),
    );
    await spaces.members.loadSpaces();
    return { h, spaces, workflow, workflowStore, admin, watched };
  }

  async function enter(built: Built, id: string) {
    built.h.datasets.show(id);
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

  // Putting one away is `core.setWorkflowArchived`, which a template invokes itself.
  it('reads which workflows the space has put away, and one brought back', async () => {
    const built = await build();
    await enter(built, 'ds-a');
    const handle = (await built.h.datasets.get('ds-a')).handle;
    const [space] = (await Space.findAll(handle, {})) as Space[];
    const archive = (archived: boolean) =>
      built.h.ctx.operations.invoke(
        'core.setWorkflowArchived',
        { space: space.id, workflow: 'review', archived },
        { dataset: handle, invoker: ME },
      );
    await archive(true);
    await flush();
    expect(built.workflow.members.archivedWorkflows()).toEqual(['review']);
    await archive(false);
    await flush();
    expect(built.workflow.members.archivedWorkflows()).toEqual([]);
  });

  it('installs the task workflow and draws it on the board once its runs are watched', async () => {
    const built = await build();
    await withAgreement(built);
    await enter(built, 'ds-a');
    expect(built.workflow.members.taskFlow()).toBe('TaskStates');
    expect(built.workflow.taskRuns()).toEqual([]);
  });

  it('watches the task workflow once, with the board and the workflow store both following it', async () => {
    const built = await build();
    await withAgreement(built);
    await enter(built, 'ds-a');
    await built.workflowStore.refreshWorkflows();
    await flush();
    // Every workflow the space runs, the task states' own included, in the store's runs and drawn.
    expect(built.workflowStore.runs()[TASK_WORKFLOW]).toEqual([]);
    expect(built.workflowStore.details()[TASK_WORKFLOW]).toMatchObject({
      editable: false,
      recordsStatus: { state: 'ready' },
    });
    expect(built.watched.filter((name) => name === TASK_WORKFLOW)).toEqual([TASK_WORKFLOW]);
  });
});
