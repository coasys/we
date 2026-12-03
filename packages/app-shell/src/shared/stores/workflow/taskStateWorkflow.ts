/**
 * The space's task states as a workflow: compiling them into one, installing it, watching its runs for
 * the board, agreeing with a move or taking a vote back, writing a task's `status` after a move, and
 * which of the space's workflows are put away. Part of `WorkflowStore` — see `../WorkflowStore.ts`.
 *
 * **Built inside the space store.** It compiles the space's task states (the space store's
 * `stores/space/taskStates.ts`), the board drawing the space's work moves through it, and the
 * `spaceStore` members that front it (`approveTaskMove`, `setTaskWorkflowRule`, `archivedWorkflows` …)
 * are where templates read them. So the space store builds it after its task states and before its
 * content, and returns it; the composition hands it to the workflow store, built after, which reads the
 * archive list from it. Its runs are watched through the composition's one watch registry
 * (`./watches.ts`), so the workflow store's watch of the same workflow is the same watch.
 *
 * See `shared/taskWorkflow.ts` for when a space has a task workflow and what it compiles to, and
 * docs/architecture/boards.md for what the board does with it.
 */
import { trace } from '@we/backend-shared';
import { getEntityForDataset, type Space, type TaskBlock } from '@we/entities';
import type { Accessor } from '@we/reactivity';

import type { BoardWorkflow } from '../../boards';
import { stableList } from '../../stableList';
import {
  approvalsOf,
  compileTaskWorkflow,
  createTaskWorkflowActions,
  needsAgreement,
  openMoveOf,
  readTaskStateEvidence,
  storeTaskStateEvidence,
  TASK_WORKFLOW,
  type TaskStateRule,
  type TaskWorkflowRule,
  workflowStateOf,
} from '../../taskWorkflow';
import type { TaskWorkflowLive } from '../../taskWorkflowLive';
import { idListOf } from '../../viewResolution';
import { refusalWords } from '../../workflowViews';
import type { SpaceContext } from '../space/context';
import type { TaskStateView } from '../space/types';
import type { SpaceWrites } from '../space/writes';
import type { SpaceStore } from '../SpaceStore';
import type { WorkflowWatches } from './watches';

export interface TaskStateWorkflowDeps extends Pick<
  SpaceContext,
  'reactivity' | 'platform' | 'toasts' | 'sessionStore' | 'datasetStore'
> {
  /** The space on screen, whose rule for moving tasks and archive list are read off its record. */
  currentSpace: Accessor<Space | null>;
  /** The space's task states, every one, in the community's order — the space store's list. */
  taskStates: Accessor<TaskStateView[]>;
  writes: Pick<SpaceWrites, 'writeSpaceFields' | 'writeSpaceSetting'>;
  /** Whether this agent administers the space on screen — the roles' answer. */
  canAdministerCurrentSpace: () => boolean;
  /** The space's task workflow as the board draws it — the app's one, published here. */
  taskWorkflowLive: TaskWorkflowLive;
  /** The composition's one watch per workflow. */
  watches: Pick<WorkflowWatches, 'hold' | 'views'>;
}

export function createTaskStateWorkflow(deps: TaskStateWorkflowDeps) {
  const {
    reactivity,
    platform,
    toasts,
    sessionStore: session,
    datasetStore,
    currentSpace,
    taskStates,
    writes,
    canAdministerCurrentSpace,
    taskWorkflowLive,
    watches,
  } = deps;
  const { memo, effect, untrack, onCleanup } = reactivity;
  const { writeSpaceFields, writeSpaceSetting } = writes;

  /*
    The space's task states as a workflow — see `shared/taskWorkflow.ts` for when a space has one and
    what it compiles to.

    Every state, withdrawn ones included: work still sits in a withdrawn state, and a workflow that did
    not know it could not move that work out of it.

    The same list while the rules read the same, so a rename or a colour wakes nothing that follows
    the workflow.
  */
  const taskWorkflowRules = stableList<TaskStateRule>(
    reactivity,
    () =>
      taskStates().map((s) => ({
        slug: s.slug,
        approvals: s.approvals,
        approverKind: s.approverKind,
        evidence: readTaskStateEvidence(storeTaskStateEvidence(s.evidence)),
      })),
    (rule) => rule.slug,
    (a, b) => JSON.stringify(a) === JSON.stringify(b),
  );
  const taskWorkflowRule = memo<TaskWorkflowRule>(() => {
    const rule = currentSpace()?.taskWorkflowRule ?? '';
    return rule === 'next' || rule === 'next-and-back' ? rule : '';
  });
  const taskWorkflowDefinition = memo(() => compileTaskWorkflow(taskWorkflowRules(), taskWorkflowRule()));
  /** Why a task's move was refused, naming the rule — in the community's own words for its states. */
  const explainTaskMove = (from: string, to: string, outcome: string): string | null => {
    const names = new Map(taskStates().map((state) => [state.slug, state.name]));
    return refusalWords(untrack(taskWorkflowDefinition), from, to, outcome, {
      state: (slug) => names.get(slug) ?? slug,
      kind: (slug) => slug,
    });
  };
  const taskWorkflowEnabled = (): boolean =>
    Boolean(taskWorkflowDefinition() && session.backendPorts()?.workflows && datasetStore.isWeSpace());

  const taskWorkflow = createTaskWorkflowActions({
    dataset: () => datasetStore.currentDataset()?.handle,
    port: () => (taskWorkflowEnabled() ? session.backendPorts()?.workflows : undefined),
    states: () => taskWorkflowRules(),
    rule: () => taskWorkflowRule(),
    elapsed: () => platform.elapsed(),
  });

  /*
    Keep the definition installed, and watch the runs.

    Keyed on the space and the definition's text, so a recompute of the states that changes nothing
    about agreement — a rename, a colour — neither reinstalls nor re-subscribes.

    **Installed only by whoever administers the space.** The definition is shared: every member's
    board derives from the one copy the space holds, so one person owns writing it — the same person
    the space's other shared settings answer to. A member's device only watches. The port diffs
    before writing, so an administrator opening a space whose definition is already current writes
    nothing.

    Watched after the install, under the key as its generation: the watch registry starts a watch
    already running under another key again, so the runs drawn are always read after this
    definition was installed.
  */
  const taskWorkflowKey = memo(() => {
    const definition = taskWorkflowDefinition();
    const id = datasetStore.currentDataset()?.id;
    return definition && id && taskWorkflowEnabled() ? `${id}\u0000${JSON.stringify(definition)}` : '';
  });
  effect(() => {
    const key = taskWorkflowKey();
    if (!key) return;
    const port = session.backendPorts()?.workflows;
    const current = datasetStore.currentDataset();
    const definition = untrack(taskWorkflowDefinition);
    if (!port || !current?.handle || !definition) return;
    const dataset = current.handle;
    let release: (() => void) | undefined;
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
      release?.();
    });
    void (async () => {
      if (untrack(canAdministerCurrentSpace)) {
        try {
          await port.install(dataset, definition);
        } catch (error) {
          console.error('WorkflowStore: could not install the task workflow', error);
          toasts.error('Could not save which moves need agreement');
        }
      }
      if (cancelled) return;
      release = watches.hold(TASK_WORKFLOW, { port, datasetId: current.id, dataset }, key);
    })();
  });

  /*
    What the board draws from — the view and the rules, together, or nothing.

    A view is published only under the key it was watched under, so a view of the last definition is
    never drawn beside the rules of the next, whichever of the two hears the change first.
  */
  effect(() => {
    const held = watches.views()[TASK_WORKFLOW];
    const key = taskWorkflowKey();
    const rules = Object.fromEntries(
      taskWorkflowRules().map((rule) => [
        rule.slug,
        { approvals: approvalsOf(rule), approverKind: rule.approverKind ?? '' },
      ]),
    );
    taskWorkflowLive.set(key && held?.generation === key ? { view: held.view, rules } : null);
  });
  onCleanup(() => taskWorkflowLive.set(null));

  /** What a board asks of the workflow: whether there is one, and a move through it. */
  const boardWorkflow: BoardWorkflow = {
    enabled: () => taskWorkflow.enabled(),
    needsAgreement: (slug) => needsAgreement(taskWorkflowRules().find((state) => state.slug === slug)),
    stateOf: (taskId) => workflowStateOf(taskWorkflowLive.view(), taskId),
    move: (taskId, from, to) => taskWorkflow.move(taskId, from, to),
    entryFor: (to) => taskWorkflow.entryFor(to),
    explain: (from, to, outcome) => explainTaskMove(from, to, outcome ?? ''),
  };

  /**
   * Write `status` to follow a move that happened, for every surface that reads it rather than the run.
   * Whoever's action made the move writes it, so it is written once and by somebody who saw it happen.
   */
  async function mirrorTaskStatus(taskId: string, slug: string): Promise<void> {
    const p = datasetStore.currentDataset()?.handle;
    // The registry answers untyped, but what it holds under 'TaskBlock' is the TaskBlock class.
    const Task = p ? (getEntityForDataset('TaskBlock', p) as typeof TaskBlock | undefined) : undefined;
    if (!p || !Task) return;
    const task = await Task.findOne(p, { where: { id: taskId } });
    if (!task || task.status === slug) return;
    task.status = slug;
    const started = platform.elapsed();
    await task.save();
    trace('workflows', 'mirror', { taskId, slug, ms: Math.round(platform.elapsed() - started) });
  }

  /**
   * Agree with the move a task is waiting on — which is asking for the same move, so it is exactly
   * what dragging the card there would do.
   */
  async function approveTaskMove(taskId: string): Promise<void> {
    const view = taskWorkflowLive.view();
    const move = openMoveOf(view, taskId);
    const from = workflowStateOf(view, taskId);
    if (!move || !from) return;
    try {
      const outcome = await taskWorkflow.move(taskId, from, move.to);
      if (outcome === 'moved' || outcome === 'already-there') await mirrorTaskStatus(taskId, move.to);
      else if (outcome === 'stalled') {
        toasts.error('That card is stuck between two moves — one of them has to be withdrawn');
      } else if (outcome === 'slow') {
        // Not a failure: the vote is usually counted after the call gives up waiting, and the board
        // moves the card when it is.
        toasts.info('The node is still counting your approval — the card will move when it has');
      } else if (outcome === 'unmet') {
        toasts.error(explainTaskMove(from, move.to, outcome) ?? 'Not yet — what that column asks for is not there');
      } else if (outcome === 'not-allowed') {
        toasts.error(explainTaskMove(from, move.to, outcome) ?? 'That card cannot move there from where it is');
      }
    } catch (error) {
      console.error('WorkflowStore: could not agree with that move', error);
      toasts.error('Could not agree with that move');
    }
  }

  /** Take back this agent's vote on the move a task is waiting on. */
  async function withdrawTaskMove(taskId: string): Promise<void> {
    try {
      await taskWorkflow.withdraw(taskId);
    } catch (error) {
      console.error('WorkflowStore: could not withdraw that vote', error);
      toasts.error('Could not withdraw that');
    }
  }

  // The same list while the names read the same, so a push that changes something else wakes nothing.
  const archivedWorkflows = stableList(
    reactivity,
    () => idListOf(currentSpace()?.archivedWorkflows),
    (name) => name,
  );

  /**
   * Put a workflow away or bring it back — `core.setWorkflowArchived`, cached and republished the
   * way every setting on the space is.
   */
  async function setWorkflowArchived(name: string, archived: boolean): Promise<void> {
    const ds = datasetStore.currentDataset();
    const space = currentSpace();
    if (!ds || !space) return;
    if (!canAdministerCurrentSpace()) throw new Error('Only whoever administers this space can archive its workflows');
    if (!name || idListOf(space.archivedWorkflows).includes(name) === archived) return;
    await writeSpaceSetting(ds, space, 'setWorkflowArchived', 'archivedWorkflows', { workflow: name, archived });
  }

  /** See the interface. Persisted on the space the way `setWorkflowArchived` is. */
  async function setTaskWorkflowRule(rule: '' | 'next' | 'next-and-back'): Promise<void> {
    const ds = datasetStore.currentDataset();
    const space = currentSpace();
    if (!ds || !space) return;
    if (!canAdministerCurrentSpace()) throw new Error('Only whoever administers this space can change how tasks move');
    const next = rule === 'next' || rule === 'next-and-back' ? rule : '';
    if ((space.taskWorkflowRule ?? '') === next) return;
    await writeSpaceFields(ds, space, { taskWorkflowRule: next });
  }

  const members: Pick<
    SpaceStore,
    | 'taskWorkflowEnabled'
    | 'archivedWorkflows'
    | 'setWorkflowArchived'
    | 'setTaskWorkflowRule'
    | 'approveTaskMove'
    | 'withdrawTaskMove'
  > = {
    taskWorkflowEnabled,
    archivedWorkflows,
    setWorkflowArchived,
    setTaskWorkflowRule,
    approveTaskMove,
    withdrawTaskMove,
  };

  return { members, boardWorkflow, archivedWorkflows };
}

export type TaskStateWorkflow = ReturnType<typeof createTaskStateWorkflow>;
