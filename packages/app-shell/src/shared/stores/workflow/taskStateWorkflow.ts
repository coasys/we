/**
 * The space's task states as a workflow: compiling them into one, installing it, watching its runs for
 * the board, asking for a move — and agreeing with one, or taking a vote back — and writing a task's
 * state after the move, keeping a task's agreement in the write check, and which of the space's
 * workflows are put away. Part of `WorkflowStore` — see `../WorkflowStore.ts`.
 *
 * **Built inside the space store.** It compiles the space's task states (the space store's
 * `stores/space/taskStates.ts`), the board drawing the space's work moves through it, and the
 * `spaceStore` members that front it (`approveTaskMove`, `setTaskWorkflowRule`, `archivedWorkflows` …)
 * are where templates read them. So the space store builds it after its task states and before its
 * content, and returns it; the composition hands it to the workflow store, built after, whose
 * `moveRecord` and `withdrawRecord` for the task workflow are this part's. Its runs are watched through
 * the composition's one watch registry (`./watches.ts`), so the workflow store's watch of the same
 * workflow is the same watch.
 *
 * ## Agreement in the write check
 *
 * Where a state asks for agreement, a task enters it only by a move through the workflow, and its
 * state field follows once the move has happened. The write check every backend asks before a write
 * holds that for every writer — a template writing the field raw, an agent, an operation, a form — with
 * {@link agreementCheck}, composed beside the space's policy into the one check the composition
 * registers. It reads only what is held here, never the workflow port, so it answers the same while an
 * operation is being worked out ahead of its run as in the run itself. The rule is the
 * `taskStatusWrite` kernel's.
 *
 * What it reads for "the workflow has this task there": first the moves this agent's own asks made
 * happen (the ledger below), then the watched workflow. The ledger covers the moment between the
 * backend answering "moved" and the watch reporting it; any report about the task after that is
 * believed instead, so a later move by somebody else cannot leave a stale "agreed" behind.
 *
 * See `shared/taskWorkflow.ts` for when a space has a task workflow and what it compiles to, and
 * docs/architecture/boards.md for what the board does with it.
 */
import type { DatasetHandle, InterpretationPort } from '@we/backend-shared';
import { isPolicyRefusal, itemFor, PolicyRefusal } from '@we/backend-shared';
import { type EntityWrite, getEntityForDataset, type Space, type TaskBlock } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { Accessor } from '@we/reactivity';

import type { BoardTasks } from '../../boards';
import { datasetOfHandle } from '../../datasetIdentity';
import { heldRecord } from '../../heldFirst';
import { taskStatusRefusal, type TaskStatusWorkflow } from '../../kernels/taskStatusWrite';
import { oneAtATime } from '../../oneAtATime';
import type { SpaceShapeView } from '../../shapes/spaceShapes';
import { stableList } from '../../stableList';
import { isSystemDataset } from '../../systemDatasets';
import {
  approvalsOf,
  compileTaskWorkflow,
  createTaskWorkflowActions,
  type MoveOutcome,
  needsAgreement,
  openMoveOf,
  readTaskStateEvidence,
  type RecordMove,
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

/** How long a move waits for the space's states to be read before it is refused as unreadable. */
const STATES_WAIT_MS = 10_000;
/** How long another dataset's states, read for a write there, are believed — see `workflowElsewhere`. */
const ELSEWHERE_TTL_MS = 5_000;
/** How long a move this agent's ask made happen is believed without the watch reporting on the task. */
const LEDGER_BACKSTOP_MS = 5 * 60_000;

const DISABLED: TaskStatusWorkflow = { status: 'disabled' };
const UNKNOWN: TaskStatusWorkflow = { status: 'unknown' };

/** A move this agent's own ask made happen, held until the watch says where the task is. */
interface AgreedMove {
  state: string;
  since: number;
  /** The state field has been written after it (or the write failed): a report about the task may retire it. */
  written: boolean;
}

export interface TaskStateWorkflowDeps extends Pick<
  SpaceContext,
  'reactivity' | 'platform' | 'toasts' | 'sessionStore' | 'datasetStore' | 'operations'
> {
  /** The space on screen, whose rule for moving tasks and archive list are read off its record. */
  currentSpace: Accessor<Space | null>;
  /** The space's task states, every one, in the community's order — the space store's list. */
  taskStates: Accessor<TaskStateView[]>;
  /**
   * Whether the space on screen's task states have been read — not merely answered, as an empty list
   * is when the read fails: until then nobody can say what asks for agreement.
   */
  taskStatesRead: Accessor<boolean>;
  /** The models the space on screen adopted, whose declarations say which field holds a record's state. */
  shapes?: Accessor<SpaceShapeView[]>;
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
    operations,
    currentSpace,
    taskStates,
    taskStatesRead,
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
    What the host knows of the space on screen's workflow, for the write check and for a move: nothing
    asks for agreement (no workflow port, not a space, or no state asks), the states have not been read
    yet, or which of them ask.
  */
  const workflowStatus = memo<TaskStatusWorkflow>(() => {
    if (!session.backendPorts()?.workflows || !datasetStore.isWeSpace() || !datasetStore.currentDataset())
      return DISABLED;
    if (!taskStatesRead()) return UNKNOWN;
    if (!taskWorkflowDefinition()) return DISABLED;
    const names = new Map(taskStates().map((state) => [state.slug, state.name]));
    return {
      status: 'enabled',
      states: taskWorkflowRules().map((rule) => ({
        slug: rule.slug,
        name: names.get(rule.slug) ?? rule.slug,
        needsAgreement: needsAgreement(rule),
      })),
    };
  });

  /*
    A move waits for the states to be read, rather than being refused the moment after somebody opens
    a space: whoever pressed is told only if they still cannot be read once the wait is over.
  */
  const waiting = new Set<() => void>();
  effect(() => {
    if (workflowStatus().status === 'unknown') return;
    untrack(() => {
      for (const wake of [...waiting]) wake();
    });
  });
  function settledStatus(): Promise<TaskStatusWorkflow> {
    const now = untrack(workflowStatus);
    if (now.status !== 'unknown') return Promise.resolve(now);
    return new Promise((resolve) => {
      const wake = () => {
        platform.timers.clearTimeout(timer);
        waiting.delete(wake);
        resolve(untrack(workflowStatus));
      };
      const timer = platform.timers.setTimeout(wake, STATES_WAIT_MS);
      waiting.add(wake);
    });
  }
  onCleanup(() => {
    for (const wake of [...waiting]) wake();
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

  // ─── The agreed moves, and the write check ──────────────────────────────────

  /** The moves this agent's asks made happen, by dataset, then by task. */
  const ledger = new Map<string, Map<string, AgreedMove>>();
  const ledgerOf = (datasetId: string) => {
    let entries = ledger.get(datasetId);
    if (!entries) ledger.set(datasetId, (entries = new Map<string, AgreedMove>()));
    return entries;
  };

  /*
    Any report of the watch about a task, once its state has been written after an agreed move, retires
    the ledger's entry for it, whatever state the report says: from then on the watch alone answers. A
    report that arrives while the write is still going is not counted, since the write is the one thing
    the entry is held for.
  */
  let lastReport: unknown;
  effect(() => {
    const held = watches.views()[TASK_WORKFLOW];
    const id = datasetStore.currentDataset()?.id;
    if (!held || !id || held.view === lastReport) return;
    lastReport = held.view;
    untrack(() => {
      const entries = ledger.get(id);
      if (!entries) return;
      for (const [task, entry] of entries) if (entry.written && itemFor(held.view, task)) entries.delete(task);
    });
  });

  /** Where the workflow is known to have a task in the space on screen: an agreed move first, then the watch. */
  function agreedState(task: string): string | undefined {
    const id = datasetStore.currentDataset()?.id;
    const entries = id ? ledger.get(id) : undefined;
    const entry = entries?.get(task);
    if (entry && platform.now() - entry.since < LEDGER_BACKSTOP_MS) return entry.state;
    if (entry) entries!.delete(task);
    return workflowStateOf(taskWorkflowLive.view(), task);
  }

  /**
   * The field holding a record's state, for an entity: the property whose declaration names the
   * `taskState` vocabulary, among WE's own entities and the models the space on screen adopted.
   * Matched by what the field means rather than what it or its entity is called, so a model a community
   * defines with a property of that vocabulary is held to the same rule.
   */
  function stateFieldOf(entity: string): string | null {
    const schema =
      CORE_MANIFEST.entities[entity] ??
      (deps.shapes ? untrack(deps.shapes).find((shape) => shape.name === entity)?.manifest?.entities[entity] : null);
    const [field] =
      Object.entries(schema?.properties ?? {}).find(
        ([, property]) => (property as { vocabulary?: string }).vocabulary === 'taskState',
      ) ?? [];
    return field ?? null;
  }

  /** Whether a handle is the space on screen's. */
  function onScreen(handle: unknown): boolean {
    const current = datasetStore.currentDataset();
    return Boolean(current && datasetOfHandle([current], handle));
  }

  /*
    Datasets other than the one on screen, read when a write reaching one sets a state, and believed a
    few seconds — long enough that a write of several records reads them once, short enough that a
    change to another space's states is not held over. A read that failed is not kept: the write it
    was for is refused as unreadable, and the next one reads again. No watched view exists there, so
    every state found there that asks for agreement is treated as not agreed.
  */
  const elsewhere = new Map<unknown, { at: number; workflow: Promise<TaskStatusWorkflow> }>();
  function workflowElsewhere(handle: unknown): Promise<TaskStatusWorkflow> {
    if (!session.backendPorts()?.workflows) return Promise.resolve(DISABLED);
    const known = [
      ...datasetStore.datasets(),
      datasetStore.rootDataset(),
      datasetStore.personalDataset(),
      datasetStore.testDataset(),
    ].filter((d): d is NonNullable<typeof d> => Boolean(d));
    const ds = datasetOfHandle(known, handle);
    if (ds && (isSystemDataset(ds.name) || datasetStore.systemDatasetUuids().includes(ds.id)))
      return Promise.resolve(DISABLED);
    const cached = elsewhere.get(handle);
    if (cached && platform.now() - cached.at < ELSEWHERE_TTL_MS) return cached.workflow;
    const workflow = readWorkflowOf(handle);
    elsewhere.set(handle, { at: platform.now(), workflow });
    void workflow.then((read) => {
      if (read.status === 'unknown') elsewhere.delete(handle);
    });
    return workflow;
  }
  async function readWorkflowOf(handle: unknown): Promise<TaskStatusWorkflow> {
    const Model = getEntityForDataset('TaskState', handle) as
      { findAll(d: unknown): Promise<Record<string, unknown>[]> } | undefined;
    if (!Model) return DISABLED;
    let rows: Record<string, unknown>[];
    try {
      rows = await Model.findAll(handle);
    } catch {
      return UNKNOWN;
    }
    const states = rows
      .filter((row) => typeof row.slug === 'string' && row.slug)
      .map((row) => ({
        slug: row.slug as string,
        name: typeof row.name === 'string' && row.name ? row.name : (row.slug as string),
        needsAgreement: needsAgreement({
          slug: row.slug as string,
          approvals: typeof row.approvals === 'number' ? row.approvals : undefined,
          approverKind: typeof row.approverKind === 'string' ? row.approverKind : undefined,
          evidence: readTaskStateEvidence(row.evidence),
        }),
      }));
    return states.some((state) => state.needsAgreement) ? { status: 'enabled', states } : DISABLED;
  }

  /**
   * The rule beside the space's policy in the one write check: a write setting a record's state into a
   * state that asks for agreement is refused unless the workflow has the record there — see the
   * `taskStatusWrite` kernel. Composed with the policy check by the space store; never registered on its
   * own.
   */
  async function agreementCheck(write: EntityWrite): Promise<void> {
    if (write.kind !== 'create' && write.kind !== 'edit') return;
    const stateField = stateFieldOf(write.entity);
    const value = stateField ? write.data?.[stateField] : undefined;
    if (typeof value !== 'string' || !value) return;
    const here = onScreen(write.dataset);
    const workflow = here ? untrack(workflowStatus) : await workflowElsewhere(write.dataset);
    if (workflow.status === 'disabled') return;
    const before = write.kind === 'edit' ? ((await write.record?.()) ?? null) : null;
    const refusal = taskStatusRefusal({
      action: `${write.entity}.${write.kind}`,
      kind: write.kind,
      data: write.data ?? {},
      before,
      stateField,
      workflow,
      agreed: here && write.id ? agreedState(write.id) : undefined,
    });
    if (refusal) throw new PolicyRefusal(refusal);
  }

  // ─── Asking for a move ──────────────────────────────────────────────────────

  /**
   * Drop a staged suggestion for one property of one record, if extraction left one there.
   *
   * A proposed task carries the model's state on its overlay until somebody presses Keep, and Keep
   * copies every staged value onto the record. So a card dragged to Doing and *then* kept jumped back
   * to To do: the older suggestion overwrote the decision a person had just made. A person's move is a
   * decision about any suggestion for the state, and this is how the move says so before it writes.
   * Checked against the proposal list first rather than rejected blind, since a reject on a record with
   * no overlay is refused, and most moves are of tasks nobody proposed. Best-effort: the move is the
   * thing that matters, and a suggestion that survives is visible on the card.
   */
  async function settleSuggestion(dataset: DatasetHandle, task: string): Promise<void> {
    const port = session.backendPorts()?.interpretation;
    const property = stateFieldOf('TaskBlock');
    if (!port || !property) return;
    try {
      const pending = await port.proposals(dataset);
      if (!pending.some((proposal) => proposal.id === task && property in proposal.values)) return;
      await port.reject(dataset, task, property);
    } catch (error) {
      console.warn('WorkflowStore: could not settle a staged suggestion before a move', error);
    }
  }

  /** What a task's state field holds, as the screen holds it. */
  async function stateOfTask(dataset: DatasetHandle, task: string): Promise<string> {
    // The registry answers untyped, but what it holds under 'TaskBlock' is the TaskBlock class.
    const Task = getEntityForDataset('TaskBlock', dataset) as typeof TaskBlock | undefined;
    const record = await heldRecord<TaskBlock>(operations.predictions, 'TaskBlock', dataset, task, async () =>
      Task?.findOne(dataset, { where: { id: task } }),
    );
    const status = (record as { status?: unknown } | null)?.status;
    return typeof status === 'string' ? status : '';
  }

  /**
   * Write the state a move left a task in — with its place on the board when the move was made on one,
   * as one transaction (`core.moveCard`), so no reader catches the card in two columns or in none;
   * otherwise the state alone (`core.setTaskState`). Invoked as the host invokes every operation, so it
   * is drawn before it lands and queued with the card's other moves.
   */
  async function writeMove(task: string, move: RecordMove, dataset: DatasetHandle, invoker: string) {
    if (move.column) {
      await operations.invoke(
        'core.moveCard',
        { to: move.column, from: move.leave, card: task, ids: move.ids },
        { dataset, invoker },
      );
    } else {
      await operations.invoke('core.setTaskState', { task, state: move.to }, { dataset, invoker });
    }
  }

  /** What a move came to, said once, in the community's words for its states. */
  function say(outcome: MoveOutcome, from: string, to: string): void {
    if (outcome === 'already-there') toasts.info('That card was already there — its column will catch up');
    else if (outcome === 'stalled')
      toasts.error('That card is stuck between two moves — one of them has to be withdrawn');
    // Not a failure: the vote is usually counted after the call gives up waiting, and the card moves when it is.
    else if (outcome === 'slow') toasts.info('The node is still counting that vote — the card will move when it has');
    else if (outcome === 'unmet')
      toasts.error(explainTaskMove(from, to, outcome) ?? 'Not yet — what that column asks for is not there');
    else if (outcome === 'not-allowed')
      toasts.error(explainTaskMove(from, to, outcome) ?? 'That card cannot move there from where it is');
  }

  // One move of one card at a time, so two quick drags ask, write and arrange in the order they were made.
  const cards = oneAtATime();

  /**
   * Ask for a task to move to another state, and write the move as it happened — the one way a task's
   * state changes in a space whose states ask for agreement.
   *
   * Steps, all inside the card's own queue:
   *
   * 1. Wait for the space's states while nobody can say what they ask (refused as unreadable once the
   *    wait is over). Where nothing asks for agreement, skip to the write: there is nothing to ask.
   * 2. Refuse a move the space's rule does not allow, before anything is sent.
   * 3. Settle a staged suggestion for the task's state, so a later Keep cannot overwrite the move.
   * 4. Ask the workflow, from where it has the task, else from the state field. A move that happened is
   *    noted, for the write check.
   * 5. Write it: the state, and the board's arrangement with it when the move was made on a board.
   * 6. Say what it came to, once, and answer with it.
   *
   * A move that is waiting writes nothing, so nothing is drawn ahead of it either.
   */
  function moveTask(task: string, move: RecordMove, options: { settle?: boolean } = {}): Promise<MoveOutcome> {
    return cards(`card ${task}`, () => moveTaskNow(task, move, options.settle ?? true));
  }

  async function moveTaskNow(task: string, move: RecordMove, settle: boolean): Promise<MoveOutcome> {
    const { to } = move;
    const workflow = await settledStatus();
    if (workflow.status === 'unknown') {
      const refusal = new PolicyRefusal({ reason: 'unreadable', action: 'TaskBlock.edit' });
      toasts.error(refusal.message);
      throw refusal;
    }
    const current = datasetStore.currentDataset();
    const invoker = session.me()?.did;
    if (!current?.handle || !invoker) throw new Error('A task moves in the space on screen, by whoever is signed in');
    const dataset = current.handle;
    try {
      if (workflow.status === 'disabled') {
        if (settle) await settleSuggestion(dataset, task);
        await writeMove(task, move, dataset, invoker);
        return 'moved';
      }
      const from = move.from ?? workflowStateOf(taskWorkflowLive.view(), task) ?? (await stateOfTask(dataset, task));
      const known = workflow.states.some((state) => state.slug === from);
      if (known && !taskWorkflow.allows(from, to)) {
        say('not-allowed', from, to);
        return 'not-allowed';
      }
      if (settle) await settleSuggestion(dataset, task);
      const outcome = (await taskWorkflow.move(task, from, to)) ?? 'moved';
      if (outcome === 'moved' || outcome === 'already-there') {
        const agreed: AgreedMove = { state: to, since: platform.now(), written: false };
        ledgerOf(current.id).set(task, agreed);
        try {
          await writeMove(task, move, dataset, invoker);
        } finally {
          agreed.written = true;
        }
      }
      say(outcome, from, to);
      return outcome;
    } catch (error) {
      // A refusal of the write was said by the write check already.
      if (!isPolicyRefusal(error)) {
        console.error('WorkflowStore: could not move that task', error);
        toasts.error('Could not move that card');
      }
      throw error;
    }
  }

  /** Take back this agent's vote on the move a task is waiting on. */
  async function withdrawTask(task: string): Promise<void> {
    try {
      await taskWorkflow.withdraw(task);
    } catch (error) {
      console.error('WorkflowStore: could not withdraw that vote', error);
      toasts.error('Could not withdraw that');
      throw error;
    }
  }

  /** Whether a task asking to enter this state has to ask — the space on screen's answer, now. */
  const asks = (slug: string): boolean => {
    const workflow = untrack(workflowStatus);
    return (
      workflow.status === 'enabled' && workflow.states.some((state) => state.slug === slug && state.needsAgreement)
    );
  };

  const boardTasks: BoardTasks = {
    asks,
    entryFor: (slug) => taskWorkflow.entryFor(slug),
    move: (task, move) => moveTask(task, move),
  };

  /**
   * Agree with the move a task is waiting on — which is asking for the same move, so it is exactly
   * what dragging the card there would do.
   */
  async function approveTaskMove(taskId: string): Promise<void> {
    const move = openMoveOf(taskWorkflowLive.view(), taskId);
    if (!move) return;
    // Said already, by the move or by the write check.
    await moveTask(taskId, { to: move.to }).catch(() => undefined);
  }

  /** Take back this agent's vote on the move a task is waiting on. */
  async function withdrawTaskMove(taskId: string): Promise<void> {
    // Said already.
    await withdrawTask(taskId).catch(() => undefined);
  }

  // ─── Keeping a suggestion ───────────────────────────────────────────────────

  /**
   * Keep a staged suggestion that would put a task into a state asking for agreement: the other staged
   * values are kept, the move is asked for as the person pressing Keep, and only once the ask has
   * answered is the staged state dropped. A failed ask leaves the suggestion staged and visible, rather
   * than silently gone. A record the suggestion makes is kept property by property, its state left at
   * the state it would have started in, unless the move happened.
   *
   * Answers `undefined` for a suggestion this does not concern — no state into a state that asks, or a
   * space other than the one on screen, where no move can be asked for — and the caller keeps it as it
   * is. Called by the host's one wrapper of a backend's `accept` (`moduleHostServices`); see there for
   * why it is the only guard on a backend whose accept commits without asking the write check.
   */
  async function keepWithAgreement(
    dataset: DatasetHandle,
    id: string,
    property: string | undefined,
    port: InterpretationPort,
  ): Promise<boolean | undefined> {
    if (!onScreen(dataset)) return undefined;
    const workflow = await settledStatus();
    if (workflow.status !== 'enabled') return undefined;
    const proposal = (await port.proposals(dataset)).find((p) => p.id === id);
    const field = proposal?.entity ? stateFieldOf(proposal.entity) : null;
    if (!proposal || !field || (property !== undefined && property !== field)) return undefined;
    const to = proposal.values[field];
    if (typeof to !== 'string' || !asks(to)) return undefined;
    if (property === undefined) {
      for (const name of Object.keys(proposal.values)) if (name !== field) await port.accept(dataset, id, name);
    }
    const creating = proposal.kind === 'create';
    const entry = taskWorkflow.entryFor(to);
    // A record the suggestion makes stands where it would have started; its staged state is not a place it has been.
    const outcome = await moveTask(id, { to, ...(creating ? { from: entry } : {}) }, { settle: false });
    await port.reject(dataset, id, field);
    if (creating && outcome !== 'moved' && outcome !== 'already-there') {
      const invoker = session.me()?.did;
      if (invoker) await operations.invoke('core.setTaskState', { task: id, state: entry }, { dataset, invoker });
    }
    return true;
  }

  // ─── Archived workflows and the rule ────────────────────────────────────────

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

  return {
    members,
    archivedWorkflows,
    boardTasks,
    agreementCheck,
    moveTask,
    withdrawTask,
    moduleHostServices: { keepWithAgreement },
  };
}

export type TaskStateWorkflow = ReturnType<typeof createTaskStateWorkflow>;
