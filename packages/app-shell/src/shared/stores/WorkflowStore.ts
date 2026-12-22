/**
 * WorkflowStore — the space's workflows, as the Workflows route, a record's inspector and a card read and change
 * them.
 *
 * Composed over two parts built before it (`workflow/`): the composition's one watch per workflow
 * (`watches.ts`), and the space's task states as a workflow (`taskStateWorkflow.ts`) — compiled,
 * installed and moved on the board — which the space store builds, since it compiles the space's task
 * states and its members are `spaceStore`'s. This file is the rest: the store over three
 * framework-neutral files: `shared/kernels/workflowLanes.ts` (a workflow as a main line,
 * branches and a sequence rule) and `shared/workflowViews.ts` (lanes, requirements and a record's
 * walk, in words). Everything a schema shows is computed there; this file decides only *when* — what
 * is being watched, and what a press does.
 *
 * Templates read most of it as the `workflows` host contract. A workflow being written is not here:
 * the template holds its draft and edits it with the `requirements` function catalog
 * (`shared/sources/workflowEdit.ts`, over `shared/workflowDraft.ts`), and saves it with
 * `saveWorkflow`. Saving and deleting, the stored definitions an edit opens from, and the list of what
 * is going on (`active`) are WE's own.
 *
 * ## What it watches
 *
 * Every workflow the space has not put away, the task-state one included, for as long as the space is
 * on screen: so `runs`, `byRecord` and `details` hold every one of them, and which workflow a page
 * shows is the page's own state rather than something opened here. One watch per workflow, through
 * `workflow/watches.ts`, which the board's watch of the task-state workflow goes through too, so a
 * workflow two of them follow is watched once. A space has a handful.
 *
 * The task-state workflow is listed and shown, but it is written from the space's task states, so it is
 * never edited or started from here. A task is moved through it with `move` like any record — the
 * board, the inspector and an agent all ask the same way — and the task-state part writes the task's
 * state once the move has happened.
 *
 * ## Who may change what
 *
 * Saving, deleting and archiving a workflow are for whoever administers the space — the same person the
 * space's other shared settings answer to. Anybody may start a workflow on a record, ask for a move, and
 * take back their own ask.
 */
import type { WorkflowCapabilities, WorkflowDefinition, WorkflowItem, WorkflowSummary } from '@we/backend-shared';
import {
  describeRefusal,
  isPolicyRefusal,
  nameFromProperties,
  namePropertyOf,
  validateWorkflowDefinition,
} from '@we/backend-shared';
import { getEntityForDataset } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import type { Accessor, ReactivityPort } from '@we/reactivity';
import { type ActionOutcome, done, LOADING, pending, type ReadStatus, READY, refused } from '@we/schema-shared';

import { distinctSignal } from '../distinctSignal';
import type { FirstScreen } from '../firstScreen';
import { kindSchemaOf } from '../kernels/recordCatalog';
import { flowShape, toLanes } from '../kernels/workflowLanes';
import { modelLabel } from '../shapes/recordDisplay';
import { CORE_CATALOG } from '../shapes/spaceShapes';
import { stableList } from '../stableList';
import { type MoveOutcome, readMoveResult, TASK_WORKFLOW } from '../taskWorkflow';
import type { Toasts } from '../toasts';
import { stateLabelOf, workflowLabelOf as labelOfName } from '../workflowDraft';
import { subjectLabel, type SubjectName, subjectTitleOf } from '../workflowSubjects';
import {
  editorView,
  movesView,
  type RecordMoveView,
  type RecordView,
  recordView,
  refusalWords,
  type WorkflowEditorView,
  type WorkflowLabels,
} from '../workflowViews';
import type { DatasetStore } from './DatasetStore';
import type { PolicyStore } from './PolicyStore';
import type { SessionStore } from './SessionStore';
import type { ShapeStore } from './ShapeStore';
import type { TaskStateWorkflow } from './workflow/taskStateWorkflow';
import type { WorkflowWatches } from './workflow/watches';

/** A workflow as a list shows it. */
export interface WorkflowSummaryView {
  name: string;
  label: string;
  /** It can be edited here: it reads back exactly, and nothing else writes it (the task states write theirs). */
  editable: boolean;
  /** How many records are going through it. */
  records: number;
  /**
   * How many of them are still running: not at a final step (one with no move out of it). From the
   * watched records, so it follows a run started or moved here or by anybody else; 0 for a workflow
   * that is not watched (an archived one) or whose definition is not read yet.
   */
  running: number;
  archived: boolean;
  /** The kinds of record it may be started on — empty for any, and until its definition has been read. */
  entities: string[];
  /** Its steps, in order — empty until its definition has been read. */
  steps: { name: string; label: string; final: boolean }[];
  /** The moves between them. */
  moves: { from: string; to: string }[];
  /**
   * The main path as one line, each step with the name of the move that brings it from the step before
   * (`move`, where it has one) and its other ways on (`forks`, with each move's name): what the space
   * panel's Flows card draws. Empty until the definition has been read.
   */
  path: {
    name: string;
    label: string;
    final: boolean;
    move?: string;
    forks: { name: string; label: string; move?: string }[];
  }[];
  /** States every step can reach (Blocked, Deferred): drawn once, as "from any step". */
  side: { name: string; label: string }[];
}

/** One workflow, drawn, and the records going through it. */
/**
 * A workflow as a host says it: its definition, what each step asks in words, the moves between them
 * and the records going through it. How it is laid out as lanes is not here — it is the
 * `workflowLanes` function's, over `definition` and `steps`.
 */
export interface WorkflowDetailView extends Omit<WorkflowEditorView, 'fits' | 'lanes' | 'exceptions'> {
  label: string;
  /** The workflow as stored — what the editor opens it from (`workflowDraftOpen`), and lanes are read from. */
  definition: WorkflowDefinition;
  /** Every move its definition allows, by step and in words. */
  transitions: { from: string; to: string; fromLabel: string; toLabel: string }[];
  editable: boolean;
  archived: boolean;
  /** Newest first. */
  records: RecordView[];
  /**
   * The records' read status. Until they have answered, an empty `records` is not yet an answer — so
   * Delete, which is offered only for a workflow nothing is going through, waits for it rather than
   * flashing.
   */
  recordsStatus: ReadStatus;
}

/** One workflow a record is going through, as a chip on its card says it. */
export interface RecordWorkflowChip {
  workflow: string;
  label: string;
  state: string | null;
  stateLabel: string;
  /** Moves asked for and not made. */
  waiting: number;
  stalled: boolean;
  /** Where it may be asked to go from here — empty until the workflow's definition is read. */
  next: RecordView['next'];
  /** Each move asked for, with who asked and whether the viewer did — what Agree and Withdraw act on. */
  asks: RecordView['waiting'];
}

/** One record still going through one of the space's workflows: a row of what is going on. */
export interface ActiveRunView {
  /**
   * `<workflow>|<record>`: one row for one record in one workflow. With an id each row keeps its place
   * in a list as the rows are rebuilt, which they are on every move anybody makes.
   */
  id: string;
  workflow: string;
  /** The workflow's name as a person reads it. */
  label: string;
  record: string;
  /** What the record is called: its name, else its kind and a short id. Never empty. */
  title: string;
  /** What kind of record it is ("Task"), or empty where that is not known yet. */
  kind: string;
  state: string | null;
  stateLabel: string;
  /** When anything last happened to it, as an ISO date; empty where the backend cannot say. */
  lastActivity: string;
  /** Moves asked for and not made. */
  waiting: number;
  stalled: boolean;
}

/** Every workflow not put away, with where each record stands in it: what `canAt()` judges workflow actions from. */
export interface WorkflowStanding {
  /** The space's workflows have been listed (or it has none to list). Until then nothing is known. */
  listed: boolean;
  workflows: {
    name: string;
    label: string;
    /** Undefined until it has been read. */
    definition: WorkflowDefinition | undefined;
    /** A record is put into it by a start; false for the task workflow, entered by a task's first move. */
    startable: boolean;
    /** By record id, where each record going through it stands; undefined until its runs are read. */
    items: ReadonlyMap<string, WorkflowItem> | undefined;
    /**
     * By the record each is about, the runs opened apart from records (an operation needing agreement
     * keeps one per invocation); undefined until its runs are read.
     */
    opened?: ReadonlyMap<string, readonly WorkflowItem[]>;
    stateLabel: (state: string) => string;
  }[];
}

export interface WorkflowStore {
  /** This space has workflows at all: its backend offers them and it is a WE space. */
  workflowsAvailable: Accessor<boolean>;
  /** What the backend can enforce, and how — see `WorkflowCapabilities`. `null` without workflows. */
  capabilities: Accessor<WorkflowCapabilities | null>;
  /** Every workflow in the space, archived ones included, by label. */
  list: Accessor<WorkflowSummaryView[]>;
  /**
   * The backend has answered with this space's workflows. Until it has, an empty `list` is not yet an
   * answer, and the list is drawn as loading rather than as "no workflows".
   */
  listLoaded: Accessor<boolean>;
  /**
   * The list's read status: `loading` until it has answered for the space on screen, `error` when
   * that first read failed, and `stale` when a later one did and the list held still stands. What a
   * template reads as `workflows.listStatus`.
   */
  listRead: Accessor<ReadStatus>;
  /** By workflow: every record going through each workflow not put away, the task-state one included. */
  runs: Accessor<Record<string, WorkflowItem[]>>;
  /** By record id: every workflow not put away the record is going through, the task-state one included. */
  byRecord: Accessor<Record<string, RecordWorkflowChip[]>>;
  /** By name: every workflow not put away, drawn, once its definition has been read. */
  details: Accessor<Record<string, WorkflowDetailView>>;
  /** By workflow, then record: a record's moves, once asked for with `loadMoves`. */
  moves: Accessor<Record<string, Record<string, RecordMoveView[]>>>;
  /**
   * Every record still going through a workflow it can be started on — not at a final step — across
   * all of them, the one with the latest activity first. A record in two workflows is two rows.
   */
  active: Accessor<ActiveRunView[]>;
  /** The workflows and where each record stands in them, indexed by record: what `canAt()` is lent. */
  standing: Accessor<WorkflowStanding>;

  refreshWorkflows: () => Promise<void>;
  loadMoves: (workflow: string, record: string) => Promise<void>;

  start: (workflow: string, record: string) => Promise<void>;
  /**
   * Ask for a record to move through a workflow, answering what the ask came to. For the space's task
   * workflow it is the one way a task's state changes: the move is asked for, and once it has happened
   * the task's state is written.
   */
  /**
   * Ask for a move, ending as an outcome: done once the record has moved (or already stood there),
   * pending while the ask waits for agreement (`approvals`), for the engine to answer (`unconfirmed`),
   * for one of two agreed moves to be withdrawn (`stalled`), or for an ask that can complete it
   * (`held`: agreed, and the final state's operation was refused to this person or failed — the detail's
   * `message` says which), refused when nothing was written (`not-allowed`, `unmet`). The detail is
   * `outcome`, as the engine said it.
   */
  move: (workflow: string, record: string, to: string, note?: string) => Promise<ActionOutcome>;
  /**
   * Vote against a move somebody has asked for, as this person's last vote on it — any ask of theirs
   * for it goes. Pending (`approvals`) once recorded; refused `not-asked` when nobody has asked for the
   * move, or by the space's rules, which judge it as a vote. Never moves the record.
   */
  reject: (workflow: string, record: string, to: string) => Promise<ActionOutcome>;
  /** Abstain on a move somebody has asked for: neither for nor against, as this person's last vote. As `reject`. */
  abstain: (workflow: string, record: string, to: string) => Promise<ActionOutcome>;
  withdraw: (workflow: string, record: string) => Promise<void>;

  /**
   * Save a workflow the template wrote (`workflowDefinition` of its draft), answering its name. Refused
   * from anybody who does not administer the space, for the task-state workflow and one this editor
   * cannot write, for a `isNew` one whose name another workflow has, and for anything the backend
   * would refuse — each said in a toast.
   */
  save: (definition: WorkflowDefinition, isNew: boolean) => Promise<string>;
  /** Delete a workflow nothing is going through. Refused as `save` is, and for one something is in. */
  remove: (name: string) => Promise<void>;
}

/** A workflow's name as a person reads it: "DesignReview" → "Design review"; the task states' own by what they are. */
const workflowLabelOf = (name: string): string => (name === TASK_WORKFLOW ? 'Task states' : labelOfName(name));

/** WE's own entities a record may be, searched for its name when a workflow names none. */
const ANY_RECORD = ['TaskBlock', 'TextBlock', 'CollectionBlock', 'EventBlock'];

/** A model a record's name is read from. */
type Finder = { findAll(d: unknown, q: unknown): Promise<Record<string, unknown>[]> };

/** A record not read yet: a row names it by a short id until it is. */
const NO_SUBJECT: SubjectName = { title: '', entity: '' };

/**
 * Which of a workflow's records are still running: those not at a final step (one nothing leaves). A
 * record the backend has not placed yet is running. Until the definition is read, which steps are
 * final is not known, so nothing is running rather than everything.
 */
const stillRunning = (definition: WorkflowDefinition | undefined) => {
  if (!definition) return () => false;
  const leaving = new Set(definition.transitions.map((t) => t.from));
  return (item: WorkflowItem) => !item.state || leaving.has(item.state);
};

/** A time from the backend as an ISO date, for a we-timestamp; empty where there is none. */
const isoOf = (ms: number | undefined): string => (ms === undefined ? '' : new Date(ms).toISOString());

/** What the workflow store reads of the space store: its words for steps. */
export interface WorkflowSpace {
  /** The space's task states, whose names the task-state workflow's steps read as. */
  taskStates: Accessor<{ slug: string; name: string }[]>;
  /** The space's involvement kinds, whose names an approval rule's kind reads as. */
  involvementKinds: Accessor<{ slug: string; name: string }[]>;
}

/**
 * The parts the workflow store is composed over that are built before it: the composition's one watch
 * per workflow, and the space's task-state workflow, which the space store builds (see
 * `workflow/taskStateWorkflow.ts`): this reads its archive list, and moves and withdraws a task through it.
 */
export interface WorkflowStoreParts {
  watches: Pick<WorkflowWatches, 'follow' | 'views'>;
  taskWorkflow: Pick<TaskStateWorkflow, 'archivedWorkflows' | 'moveTask' | 'withdrawTask' | 'taskFlow' | 'taskRuns'>;
}

export interface WorkflowStoreDeps {
  reactivity: ReactivityPort;
  /** The host's first-screen gate: the list is the sidebar's, and waits for it. */
  firstScreen: Pick<FirstScreen, 'open'>;
  toasts: Pick<Toasts, 'error' | 'info'>;
  sessionStore: Pick<SessionStore, 'backendPorts' | 'me' | 'ownDids'>;
  datasetStore: Pick<DatasetStore, 'isWeSpace' | 'currentDataset' | 'currentDatasetEntities'>;
  spaceStore: WorkflowSpace;
  /** Who may edit the space's workflows: whoever administers it. */
  policyStore: Pick<PolicyStore, 'canAdministerCurrentSpace'>;
  /** The models the space adopted, which name a record. */
  shapeStore: Pick<ShapeStore, 'spaceDefined'>;
  parts: WorkflowStoreParts;
}

export function createWorkflowStore(deps: WorkflowStoreDeps): WorkflowStore {
  const { reactivity, firstScreen, toasts } = deps;
  const { signal, memo, effect, untrack, batch } = reactivity;
  const session = deps.sessionStore;
  const datasetStore = deps.datasetStore;
  const spaceStore = deps.spaceStore;
  const shapeStore = deps.shapeStore;
  const { watches, taskWorkflow } = deps.parts;

  const port = () => (datasetStore.isWeSpace() ? (session.backendPorts()?.workflows ?? null) : null);
  const handle = () => datasetStore.currentDataset()?.handle;
  const datasetId = () => datasetStore.currentDataset()?.id ?? '';
  // Every DID that is me: an ask made on my other computer is mine here too.
  const me = () => session.ownDids();

  const workflowsAvailable = () => Boolean(port() && handle());
  const capabilities = () => port()?.capabilities ?? null;
  const canEdit = () => workflowsAvailable() && deps.policyStore.canAdministerCurrentSpace();

  /**
   * Words for a workflow's steps. The task-state workflow's steps are the space's task states, so they read as
   * the community named them; any other workflow's read from their names.
   */
  const taskStateNames = memo(() => new Map(spaceStore.taskStates().map((s) => [s.slug, s.name])));
  const kindNames = memo(() => new Map(spaceStore.involvementKinds().map((k) => [k.slug, k.name])));
  const labelsFor = (workflow: string): WorkflowLabels => ({
    state: (name) => (workflow === TASK_WORKFLOW ? taskStateNames().get(name) : undefined) ?? stateLabelOf(name),
    kind: (slug) => kindNames().get(slug) ?? stateLabelOf(slug),
  });

  // ─── The list ────────────────────────────────────────────────────────────────

  const [summaries, setSummaries] = signal<WorkflowSummary[]>([]);
  /*
    Which space the list last answered for, rather than a flag: a switch of space has to make the list
    unanswered again at once, and a slow answer for the space somebody just left must not count for
    the one they are in. On a shared node listing workflows takes seconds, and "no workflows" for those
    seconds read as the space having lost them.
  */
  const [listedFor, setListedFor] = distinctSignal<string | null>(reactivity, null);
  const listLoaded = () => listedFor() === datasetId();
  /** How the last read went wrong, or null when it answered: about the space `listedFor` names. */
  const [listFailure, setListFailure] = distinctSignal<ReadStatus | null>(reactivity, null);
  const listRead = (): ReadStatus => (listLoaded() ? (listFailure() ?? READY) : LOADING);

  async function refreshWorkflows(): Promise<void> {
    const p = port();
    const h = handle();
    const asked = datasetId();
    if (!p || !h) {
      setSummaries([]);
      setListFailure(null);
      setListedFor(asked);
      return;
    }
    try {
      const listed = await p.list(h);
      if (datasetId() !== asked) return;
      setSummaries(listed);
      setListFailure(null);
      setListedFor(asked);
      // Every definition, once: the list says which workflows there are, and a map of the space's workflows
      // draws their steps — a handful of workflows, each read once and kept until the space changes.
      for (const summary of listed) void definitionOfWorkflow(summary.name).catch(() => {});
    } catch (error) {
      console.warn('WorkflowStore: could not list the workflows', error);
      if (datasetId() !== asked) return;
      // An answer of a kind, since waiting on a list that failed would spin for ever, and one that
      // says it failed. A list already read for this space stands; any other is another space's.
      const held = untrack(listedFor) === asked && untrack(listFailure)?.state !== 'error';
      if (!held) setSummaries([]);
      setListFailure({ state: held ? 'stale' : 'error', why: error instanceof Error ? error.message : String(error) });
      setListedFor(asked);
    }
  }

  // ─── Definitions, read once per workflow and kept ────────────────────────────────

  // Declared before `list`, which reads them: a memo runs as soon as it is made, and a signal
  // declared below it does not exist yet at that moment.
  const [definitions, setDefinitions] = signal<Record<string, WorkflowDefinition>>({});
  /** Hold one more definition, beside those already held. */
  const holdDefinition = (name: string, definition: WorkflowDefinition) =>
    setDefinitions({ ...untrack(definitions), [name]: definition });
  /**
   * A workflow's definition: the one already read, or — `fresh`, or none read yet — the backend's.
   * A fresh read leaves the one held in place until it lands, so nothing reading it goes without.
   */
  const definitionOfWorkflow = async (name: string, fresh = false): Promise<WorkflowDefinition | null> => {
    const known = untrack(definitions)[name];
    if (known && !fresh) return known;
    const p = port();
    const h = handle();
    if (!p || !h) return null;
    const read = await p.read(h, name);
    if (read) holdDefinition(name, read);
    return read;
  };

  /*
    The workflows the space has not put away, the task-state one included: every one is watched, and
    each is in `runs`, `byRecord` and `details`. The same list while the names read the same: the
    watches follow it, and a list rebuilt on every move anybody makes would close and open every
    watch each time.
  */
  const activeNames = stableList(
    reactivity,
    () => {
      const archived = new Set(taskWorkflow.archivedWorkflows());
      const listed = summaries().map((summary) => summary.name);
      /*
        The task-state workflow is installed once the space is entered, after its list may have been
        read; that the space keeps one is enough to hold it, before the list names it.
      */
      const kept = taskWorkflow.taskFlow() && !listed.includes(TASK_WORKFLOW) ? [TASK_WORKFLOW] : [];
      return [...listed, ...kept].filter((name) => !archived.has(name));
    },
    (name) => name,
  );

  /*
    The ones a record can be started on: the task-state workflow is entered by a task's first move, and
    one an operation needing agreement is short for has only the runs its invocations open.
  */
  const startableNames = stableList(
    reactivity,
    () => activeNames().filter((name) => name !== TASK_WORKFLOW && !definitions()[name]?.operation),
    (name) => name,
  );

  /*
    What each watched workflow holds, by its name, out of the composition's watches (below). The
    task-state workflow, where the space's states ask for agreement, is read under the definition the
    board installed (`workflow/taskStateWorkflow.ts`), so its runs are never those of the last
    definition beside the rules of the next; absent until that watch answers.
  */
  const runs = memo<Record<string, WorkflowItem[]>>(() => {
    const held = watches.views();
    const out: Record<string, WorkflowItem[]> = {};
    for (const name of activeNames()) {
      const items =
        name === TASK_WORKFLOW && taskWorkflow.taskFlow() ? taskWorkflow.taskRuns() : held[name]?.view.items;
      if (items) out[name] = items;
    }
    return out;
  });

  /** Two labels in the same order on every host: by code point, never by the reader's collation. */
  const byLabel = (a: { label: string }, b: { label: string }) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);

  /** A definition as the Flows card draws it: see `flowShape`. */
  const pathOf = (
    definition: WorkflowDefinition | undefined,
    label: (state: string) => string,
    leaving: Set<string>,
  ): Pick<WorkflowSummaryView, 'path' | 'side'> => {
    if (!definition) return { path: [], side: [] };
    const shape = flowShape(definition);
    return {
      path: shape.main.map((name, i) => {
        const into = definition.transitions.find((t) => t.from === shape.main[i - 1] && t.to === name)?.name;
        return {
          name,
          label: label(name),
          final: !leaving.has(name),
          ...(into ? { move: into } : {}),
          forks: (shape.forks[name] ?? []).map((f) => ({
            name: f.to,
            label: label(f.to),
            ...(f.name ? { move: f.name } : {}),
          })),
        };
      }),
      side: shape.side.map((name) => ({ name, label: label(name) })),
    };
  };

  const list = memo<WorkflowSummaryView[]>(() => {
    const archived = new Set(taskWorkflow.archivedWorkflows());
    const defs = definitions();
    const watched = runs();
    return summaries()
      .map((s) => {
        const definition = defs[s.name];
        const labels = labelsFor(s.name);
        const leaving = new Set(definition?.transitions.map((t) => t.from) ?? []);
        return {
          name: s.name,
          label: workflowLabelOf(s.name),
          // Written from the operation it is short for, as the task-state one is from the task states.
          editable: s.editable && s.name !== TASK_WORKFLOW && !definition?.operation,
          records: s.records,
          running: (watched[s.name] ?? []).filter(stillRunning(definition)).length,
          archived: archived.has(s.name),
          entities: definition?.entities ?? [],
          steps: (definition?.states ?? []).map((state) => ({
            name: state.name,
            label: labels.state(state.name),
            final: !leaving.has(state.name),
          })),
          moves: (definition?.transitions ?? []).map((t) => ({ from: t.from, to: t.to })),
          ...pathOf(definition, labels.state, leaving),
        };
      })
      .sort(byLabel);
  });

  // ─── Watching ────────────────────────────────────────────────────────────────

  /*
    Every workflow not put away, for as long as the space is on screen: one watch each, shared with
    any other reader of the same workflow (`workflow/watches.ts`). A definition is read for each as it
    is first watched.
  */
  /*
    The task-state workflow, where the space's states ask for agreement, is held by the board's part
    under the definition it installed, and read from there (`runs`); held here without one it would
    be watched twice, once under each.
  */
  watches.follow(() =>
    taskWorkflow.taskFlow() ? activeNames().filter((name) => name !== TASK_WORKFLOW) : activeNames(),
  );
  effect(() => {
    if (!port() || !handle()) return;
    // Read again once the task-state workflow's watch answers: it may not have been installed before.
    void taskWorkflow.taskRuns();
    for (const name of activeNames()) void definitionOfWorkflow(name).catch(() => {});
  });

  /*
    The list again, once, when the space's task-state workflow is first there to watch and the list
    read before it was installed does not name it — so `list` holds every workflow the space runs.
  */
  let listedTaskFlowFor = '';
  effect(() => {
    if (!taskWorkflow.taskFlow() || !taskWorkflow.taskRuns() || !listLoaded()) return;
    const space = datasetId();
    untrack(() => {
      if (listedTaskFlowFor === space || summaries().some((s) => s.name === TASK_WORKFLOW)) return;
      listedTaskFlowFor = space;
      void refreshWorkflows();
    });
  });

  // ─── Subjects ────────────────────────────────────────────────────────────────

  /**
   * What each record going through a watched workflow is called, by record id. Only records that were found are kept: one not
   * found yet — its model not registered for this space when it was looked for — is looked for again
   * when the space's models arrive, rather than read as nameless for good.
   */
  const [subjects, setSubjects] = signal<Record<string, SubjectName>>({});
  /**
   * Which models each record was already looked for in and not found, so a run moving does not ask
   * again. A read that failed is not kept, and opening a workflow forgets them all.
   */
  const searched = new Map<string, string>();

  /**
   * The property that names a record of each of the space's models. A model the space adopted is named
   * as it declares (`namePropertyOf` reads `display.title` first), and wins over the foreign snapshot,
   * which carries no declaration and so only ever gives the guess — the same precedence as
   * `kindSchemaOf` (`shared/kernels/recordCatalog.ts`).
   */
  const nameProperties = memo(() => {
    const out = new Map<string, string>();
    for (const entry of datasetStore.currentDatasetEntities()) {
      out.set(entry.name, nameFromProperties(entry.properties.filter((p) => !p.isCollection)));
    }
    for (const shape of shapeStore.spaceDefined()) {
      const schema = shape.manifest?.entities[shape.name];
      if (schema) out.set(shape.name, namePropertyOf(schema));
      else if (!out.has(shape.name)) out.set(shape.name, '');
    }
    return out;
  });
  const namePropertyFor = (entity: string): string => {
    const core = CORE_MANIFEST.entities[entity];
    return nameProperties().get(entity) ?? (core ? namePropertyOf(core) : '');
  };

  /*
    Every watched workflow's records, looked for in the models each workflow names — or, naming none,
    WE's own and the space's. Records of workflows that look in the same models are looked for together,
    and every model is read at once rather than one after another: a workflow over any record asks a
    dozen models on a space with a dozen of its own.
  */
  effect(() => {
    const h = handle();
    const watched = runs();
    const defs = definitions();
    // Tracked so a record whose model was not registered yet is looked for again once it is. The
    // foreign snapshot is read on navigation; a model adopted since is only in the shape store's list.
    const spaceDefined = [...nameProperties().keys()];
    if (!h) return;
    const known = untrack(subjects);
    const byModels = new Map<string, { models: { entity: string; Model: Finder }[]; missing: Set<string> }>();
    for (const [name, list] of Object.entries(watched)) {
      if (!list.length) continue;
      const definition = defs[name];
      const candidates = definition?.entities.length
        ? definition.entities
        : [...new Set([...ANY_RECORD, ...spaceDefined])];
      const models = candidates.flatMap((entity) => {
        const Model = getEntityForDataset(entity, h) as Finder | undefined;
        return Model ? [{ entity, Model }] : [];
      });
      const looking = models.map((m) => m.entity).join(',');
      const group = byModels.get(looking) ?? { models, missing: new Set<string>() };
      for (const { record } of list) {
        if (!(record in known) && searched.get(record) !== looking) group.missing.add(record);
      }
      if (group.missing.size) byModels.set(looking, group);
    }
    for (const [looking, { models, missing }] of byModels) {
      const wanted = [...missing];
      for (const id of wanted) searched.set(id, looking);
      void (async () => {
        const reads = await Promise.allSettled(
          models.map(async ({ entity, Model }) => ({
            entity,
            rows: await Model.findAll(h, { where: { id: wanted } }),
          })),
        );
        // In the order the models are listed, so a record two of them answer for is named by the first.
        const found: Record<string, SubjectName> = {};
        for (const read of reads) {
          if (read.status !== 'fulfilled') continue;
          for (const row of read.value.rows) {
            if (typeof row.id !== 'string' || found[row.id]) continue;
            found[row.id] = {
              title: subjectTitleOf(row, namePropertyFor(read.value.entity)),
              entity: read.value.entity,
              kind: kindSchemaOf(CORE_CATALOG, shapeStore.spaceDefined(), read.value.entity)?.label,
            };
          }
        }
        /*
          A record no model answered for while a read failed is not answered: forget it was looked for,
          so the next change to the list — a run moving, the workflow reopened — asks again. Bounded by
          those changes, not by renders.
        */
        if (reads.some((read) => read.status === 'rejected')) {
          for (const id of wanted) if (!found[id] && searched.get(id) === looking) searched.delete(id);
        }
        if (Object.keys(found).length) setSubjects({ ...untrack(subjects), ...found });
      })();
    }
  });

  // ─── Each workflow, drawn ─────────────────────────────────────────────────────

  const details = memo<Record<string, WorkflowDetailView>>(() => {
    const defs = definitions();
    const all = runs();
    const summaries = new Map(list().map((summary) => [summary.name, summary]));
    const named = subjects();
    const out: Record<string, WorkflowDetailView> = {};
    for (const name of activeNames()) {
      const definition = defs[name];
      if (!definition) continue;
      const labels = labelsFor(name);
      const { model } = toLanes(definition);
      const summary = summaries.get(name);
      const { fits: _fits, lanes: _lanes, exceptions: _exceptions, ...view } = editorView(definition, labels);
      out[name] = {
        ...view,
        definition,
        transitions: definition.transitions.map(({ from, to }) => ({
          from,
          to,
          fromLabel: labels.state(from),
          toLabel: labels.state(to),
        })),
        label: workflowLabelOf(name),
        editable: summary?.editable ?? false,
        archived: summary?.archived ?? false,
        records: [...(all[name] ?? [])]
          .sort((a, b) => (b.since ?? 0) - (a.since ?? 0))
          .map((item) => recordView(definition, model, item, named[item.record] ?? NO_SUBJECT, me(), labels)),
        recordsStatus: name in all ? READY : LOADING,
      };
    }
    return out;
  });

  const [moves, setMoves] = signal<Record<string, Record<string, RecordMoveView[]>>>({});

  async function loadMoves(workflow: string, record: string): Promise<void> {
    const p = port();
    const h = handle();
    if (!p || !h || !workflow || !record) return;
    const asked = datasetId();
    try {
      const made = await p.history(h, workflow, record);
      if (datasetId() !== asked) return;
      const held = untrack(moves);
      setMoves({ ...held, [workflow]: { ...held[workflow], [record]: movesView(made, labelsFor(workflow)) } });
    } catch (error) {
      console.error('WorkflowStore: could not read that record’s history', error);
      toasts.error('Could not read what happened to that record');
      throw error;
    }
  }

  // ─── Records ─────────────────────────────────────────────────────────────────

  const byRecord = memo<Record<string, RecordWorkflowChip[]>>(() => {
    const out: Record<string, RecordWorkflowChip[]> = {};
    const all = runs();
    const defs = definitions();
    for (const name of activeNames()) {
      const definition = defs[name];
      const model = definition ? toLanes(definition).model : null;
      const labels = labelsFor(name);
      for (const item of all[name] ?? []) {
        const view = definition && model ? recordView(definition, model, item, NO_SUBJECT, me(), labels) : null;
        (out[item.record] ??= []).push({
          workflow: name,
          label: workflowLabelOf(name),
          state: item.state,
          stateLabel: item.state ? labels.state(item.state) : '',
          waiting: item.waiting.length,
          stalled: item.stalled,
          next: view?.next ?? [],
          asks: view?.waiting ?? [],
        });
      }
    }
    return out;
  });

  /*
    What is going on: every record still running through a startable workflow, the liveliest first. A
    backend that cannot say when a record last saw activity is read by when it started; a tie goes to
    the record's id, so two readers holding the same runs list them alike.
  */
  const active = memo<ActiveRunView[]>(() => {
    const all = runs();
    const defs = definitions();
    const named = subjects();
    const rows: (ActiveRunView & { at: number })[] = [];
    for (const name of startableNames()) {
      const labels = labelsFor(name);
      for (const item of (all[name] ?? []).filter(stillRunning(defs[name]))) {
        const subject = named[item.record] ?? NO_SUBJECT;
        const at = item.lastActivity ?? item.since;
        rows.push({
          id: `${name}|${item.record}`,
          workflow: name,
          label: workflowLabelOf(name),
          record: item.record,
          title: subjectLabel(subject, item.record),
          kind: subject.kind || (subject.entity ? modelLabel(subject.entity) : ''),
          state: item.state,
          stateLabel: item.state ? labels.state(item.state) : '',
          lastActivity: isoOf(at),
          waiting: item.waiting.length,
          stalled: item.stalled,
          at: at ?? 0,
        });
      }
    }
    return rows
      .sort((a, b) => b.at - a.at || (a.record < b.record ? -1 : a.record > b.record ? 1 : 0))
      .map(({ at: _at, ...row }) => row);
  });

  /** Opened runs by the record each is about; one about no record is under no record. */
  const openedByRecord = (items: readonly WorkflowItem[]) => {
    const out = new Map<string, WorkflowItem[]>();
    for (const item of items) {
      const about = item.opened?.record;
      if (about !== undefined) out.set(about, [...(out.get(about) ?? []), item]);
    }
    return out;
  };

  /*
    What `canAt()` reads, by record: indexed once per change of the runs, so asking about every card
    on a board is a lookup per card.
  */
  const standing = memo<WorkflowStanding>(() => {
    const defs = definitions();
    const all = runs();
    return {
      listed: !workflowsAvailable() || listLoaded(),
      workflows: activeNames().map((name) => ({
        name,
        label: workflowLabelOf(name),
        definition: defs[name],
        startable: name !== TASK_WORKFLOW && !defs[name]?.operation,
        items: all[name]
          ? new Map(all[name].filter((item) => !item.opened).map((item) => [item.record, item]))
          : undefined,
        opened: all[name] ? openedByRecord(all[name]) : undefined,
        stateLabel: labelsFor(name).state,
      })),
    };
  });

  const writable = (workflow: string) => {
    // Written from the space's task states, and entered by a task's first move: never saved, started or deleted here.
    if (workflow === TASK_WORKFLOW) throw new Error('The task workflow is written from the space’s task states');
    const p = port();
    const h = handle();
    if (!p || !h) throw new Error('This space has no workflows');
    return { p, h };
  };

  async function start(workflow: string, recordId: string): Promise<void> {
    try {
      const { p, h } = writable(workflow);
      await p.start(h, workflow, recordId);
    } catch (error) {
      // A refusal by the space's rules was said where it was judged.
      if (!isPolicyRefusal(error)) {
        console.error('WorkflowStore: could not start that workflow', error);
        toasts.error('Could not start that workflow');
      }
      throw error;
    }
  }

  async function move(workflow: string, recordId: string, to: string, note?: string): Promise<ActionOutcome> {
    if (!to) throw new Error('A move says where to');
    // The task workflow's own: asked, then written as it happened — see `workflow/taskStateWorkflow.ts`.
    if (workflow === TASK_WORKFLOW)
      return asOutcome(await taskWorkflow.moveTask(recordId, { to, ...(note ? { note } : {}) }));
    let outcome: MoveOutcome;
    let refusedBy: string | undefined;
    try {
      const { p, h } = writable(workflow);
      const result = await p.move(h, workflow, recordId, to, note ? { note } : undefined);
      outcome = readMoveResult(result);
      // Refused by the space's rules: said where it was judged, and its sentence ends the action.
      if (result.outcome === 'refused' && 'refusal' in result) refusedBy = describeRefusal(result.refusal);
      // Agreed, and completing it did not land: why, in the policy's words or the operation's.
      if (result.outcome === 'waiting' && result.held)
        refusedBy = result.held.by === 'policy' ? describeRefusal(result.held.refusal) : result.held.error.message;
    } catch (error) {
      console.error('WorkflowStore: could not ask for that move', error);
      toasts.error('Could not ask for that move');
      throw error;
    }
    const from = untrack(runs)[workflow]?.find((item) => item.record === recordId)?.state;
    const why = refusalWords(untrack(definitions)[workflow], from, to, outcome, labelsFor(workflow));
    if (outcome === 'unmet') toasts.error(why ?? 'Not yet — what that step asks for is not there');
    else if (outcome === 'not-allowed') toasts.error(why ?? 'It cannot move there from where it is');
    else if (outcome === 'unwired') toasts.error(why ?? 'Not yet — nobody in this space is wired to agree to that');
    else if (outcome === 'stalled') toasts.error('Stuck between two agreed moves — one of them has to be withdrawn');
    else if (outcome === 'slow') toasts.info('Still being counted — it will move when it has');
    else if (outcome === 'held')
      toasts.error(`Agreed, but it could not be completed${refusedBy ? `: ${refusedBy}` : ''}`);
    return asOutcome(outcome, outcome === 'held' ? refusedBy : (why ?? refusedBy));
  }

  async function vote(
    workflow: string,
    recordId: string,
    to: string,
    value: 'reject' | 'abstain',
  ): Promise<ActionOutcome> {
    if (!to) throw new Error('A vote says which move it is on');
    let outcome: MoveOutcome;
    let refusedBy: string | undefined;
    try {
      // The task workflow's too: a vote never moves a task, so nothing is written to it either way.
      const p = port();
      const h = handle();
      if (!p || !h) throw new Error('This space has no workflows');
      const result = await p.vote(h, workflow, recordId, to, value);
      outcome = readMoveResult(result);
      if (result.outcome === 'refused' && 'refusal' in result) refusedBy = describeRefusal(result.refusal);
    } catch (error) {
      console.error('WorkflowStore: could not record that vote', error);
      toasts.error('Could not record that vote');
      throw error;
    }
    if (outcome === 'not-asked') toasts.error('Nobody has asked for that move');
    return asOutcome(outcome, refusedBy);
  }

  async function withdraw(workflow: string, recordId: string): Promise<void> {
    if (workflow === TASK_WORKFLOW) return taskWorkflow.withdrawTask(recordId);
    try {
      const { p, h } = writable(workflow);
      await p.withdraw(h, workflow, recordId);
    } catch (error) {
      console.error('WorkflowStore: could not withdraw that', error);
      toasts.error('Could not withdraw that');
      throw error;
    }
  }

  // ─── Writing a workflow ──────────────────────────────────────────────────────────

  /*
    The draft is the template's own (`workflowDraftOpen` and the rest of the `requirements` catalog):
    nothing outside the editor sees it until it is saved here. This is the one place a workflow is
    written, so every rule about who may write which is judged here, whatever the template drew.
  */
  async function saveWorkflow(definition: WorkflowDefinition, isNew: boolean): Promise<string> {
    if (!canEdit()) throw new Error('Only whoever administers this space can save its workflows');
    if (!definition?.name) throw new Error('There is no workflow to save');
    const existing = untrack(list).find((f) => f.name === definition.name);
    const problems = [
      ...(isNew && existing ? [`There is already a workflow called "${workflowLabelOf(definition.name)}".`] : []),
      ...(!isNew && existing && !existing.editable
        ? ['This workflow was written by something that uses more than this editor can show']
        : []),
      ...validateWorkflowDefinition(definition, capabilities() ?? undefined),
    ];
    if (problems.length) {
      toasts.error(problems[0]);
      throw new Error(problems.join(' '));
    }
    try {
      const { p, h } = writable(definition.name);
      await p.install(h, definition);
    } catch (error) {
      console.error('WorkflowStore: could not save that workflow', error);
      toasts.error('Could not save that workflow');
      throw error;
    }
    holdDefinition(definition.name, definition);
    await refreshWorkflows();
    return definition.name;
  }

  async function deleteWorkflow(name: string): Promise<void> {
    if (!canEdit()) throw new Error('Only whoever administers this space can delete its workflows');
    try {
      const { p, h } = writable(name);
      await p.remove(h, name);
    } catch (error) {
      console.error('WorkflowStore: could not delete that workflow', error);
      toasts.error('A workflow can only be deleted once nothing is going through it — archive it instead');
      throw error;
    }
    await refreshWorkflows();
  }

  /*
    What the space on screen holds: forgotten when the space changes, and the list asked again
    whenever the space changes or workflows become available; after a write, the write asks. Not
    before the first screen is up (`shared/firstScreen.ts`): the list is the sidebar's, and each
    workflow brings a definition read. Started late, it reads the space on screen then — and
    `workflowsLoaded` stays false until it has, so nothing reads "no workflows" meanwhile.

    One effect, forgetting first and then reading. They were five, and correct only because Solid ran
    them in the order they were made — a definition read before the old space's were dropped would
    have found the old one held. The port promises no order between siblings, so forgetting happens
    here, in one update, before the list is asked for.
  */
  let seenSpace: string | undefined;
  effect(() => {
    const space = datasetId();
    workflowsAvailable();
    const open = firstScreen.open();
    untrack(() => {
      batch(() => {
        if (space !== seenSpace) {
          seenSpace = space;
          setDefinitions({});
          setMoves({});
          setSubjects({});
          searched.clear();
        }
        setSummaries([]);
      });
      if (open) void refreshWorkflows();
    });
  });

  const store: WorkflowStore = {
    workflowsAvailable,
    capabilities,
    list,
    listLoaded,
    listRead,
    runs,
    byRecord,
    details,
    moves,
    active,
    standing,
    refreshWorkflows,
    loadMoves,
    start,
    move,
    reject: (workflow, record, to) => vote(workflow, record, to, 'reject'),
    abstain: (workflow, record, to) => vote(workflow, record, to, 'abstain'),
    withdraw,
    save: saveWorkflow,
    remove: deleteWorkflow,
  };

  return store;
}

/**
 * What asking for a move came to, as the one outcome every action ends in. `outcome` keeps the
 * engine's own word, for a template that says more than done, pending or refused.
 */
function asOutcome(outcome: MoveOutcome, message?: string): ActionOutcome {
  switch (outcome) {
    case 'moved':
    case 'already-there':
      return done({ outcome });
    case 'waiting':
    case 'already-approved':
      return pending('approvals', { outcome });
    case 'slow':
      return pending('unconfirmed', { outcome });
    case 'held':
      // Agreed, and the run could not be completed by this ask: somebody else's may.
      return pending('held', { outcome, ...(message ? { message } : {}) });
    case 'stalled':
      return pending('stalled', { outcome });
    default:
      // `not-allowed`, `unmet`, or the space's rules' own reason for refusing the ask.
      return refused(outcome, message, { outcome });
  }
}
