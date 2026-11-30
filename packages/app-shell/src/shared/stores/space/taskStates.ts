/**
 * The states a space's work moves through: its `TaskState` records, followed live, in the community's
 * own order, and what the record layer and extraction are told about them. Part of `SpaceStore` — see
 * `../SpaceStore.ts`. Whether moving between them asks for agreement, and the workflow that counts it,
 * is the workflow store's part over this list (`../workflow/taskStateWorkflow.ts`).
 *
 * A new space's starter writes the first ones, once, at the create press — so they are the
 * community's own from the start, and editing "To do" is an edit like any other. There are no
 * defaults standing in for records: a space with no states has none, and its boards have no
 * columns, which is what a starter that seeds none asked for.
 *
 * Held here rather than queried in a template, because every board, picker and key reads the same
 * ordered list, and the order is the community's (`Space.taskStates`).
 */
import { Space, TaskState } from '@we/entities';

import { distinctSignal } from '../../distinctSignal';
import { evidenceSubjectOf } from '../../evidenceSubjects';
import { followLive } from '../../followLive';
import { hostSlot } from '../../hostSlot';
import { orderTaskStates } from '../../kernels/vocabularyOrder';
import { perSpace } from '../../perSpace';
import { stableList } from '../../stableList';
import { approvalsOf, needsAgreement, readTaskStateEvidence, storeTaskStateEvidence } from '../../taskWorkflow';
import { evidenceLabel } from '../../workflowViews';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';
import type { SpaceOnScreen } from './onScreen';
import type { TaskStateView } from './types';

export interface SpaceTaskStatesDeps extends SpaceContext {
  onScreen: Pick<SpaceOnScreen, 'currentSpace' | 'pushedOnScreen'>;
}

function taskStateIds(rows: unknown): string[] {
  return ((Array.isArray(rows) ? rows : []) as ({ id?: string } | string)[])
    .map((row) => (typeof row === 'string' ? row : (row?.id ?? '')))
    .filter(Boolean);
}

const sameState = (a: TaskStateView, b: TaskStateView) =>
  a.id === b.id &&
  a.name === b.name &&
  a.slug === b.slug &&
  a.semantic === b.semantic &&
  a.color === b.color &&
  a.icon === b.icon &&
  a.retired === b.retired &&
  a.approvals === b.approvals &&
  a.approverKind === b.approverKind &&
  JSON.stringify(a.evidence) === JSON.stringify(b.evidence);

export function createSpaceTaskStates(deps: SpaceTaskStatesDeps) {
  const { reactivity, sessionStore: session, datasetStore, onScreen, runCore, reportOperation } = deps;
  const { memo, effect, untrack, batch } = reactivity;
  const { currentSpace, pushedOnScreen } = onScreen;

  /*
    Give the space's own board a column for a state just named. The boards are the content part's,
    and they read the states this part offers — so the content part is built after this one and lends
    the column write back through `provideSpaceBoard`, reached only when somebody names a state.
  */
  const spaceBoard = hostSlot<(slug: string, name: string) => Promise<void>>();
  const addStateToSpaceBoard = (slug: string, name: string) =>
    spaceBoard.need('SpaceStore: the space board (provideSpaceBoard)')(slug, name);

  const [ownTaskStates, setOwnTaskStates] = reactivity.signal<TaskState[]>([]);
  const [taskStatesLoaded, setTaskStatesLoaded] = distinctSignal(reactivity, false);
  /*
    Whether the space on screen's states have been read, rather than answered empty because they could
    not be: a board draws no columns either way, but what asks for agreement is unknown until a read
    succeeds, and the write check refuses a change of a task's state until it does.
  */
  const [taskStatesRead, setTaskStatesRead] = distinctSignal(reactivity, false);
  const [taskStateOrder, setTaskStateOrder] = reactivity.signal<string[]>([]);

  /*
    The space's own states, for the space on screen. A failed read empties the list and answers it:
    a space whose states cannot be read draws boards with no columns, rather than waiting forever.
  */
  const ownStates = perSpace(reactivity, {
    store: 'SpaceStore',
    what: 'task states',
    space: () => {
      const dataset = datasetStore.currentDataset();
      const schemas = session.backendPorts()?.schemas;
      return dataset?.handle && schemas && datasetStore.isWeSpace()
        ? { id: dataset.id, handle: { dataset: dataset.handle, schemas } }
        : undefined;
    },
    read: async ({ dataset, schemas }) => {
      // Every space predates this entity, so none of them have its shape installed. `ensure` is the
      // diff-first idempotent path — a read in the common case — and the same step `loadShapes`
      // takes for exactly this reason.
      await schemas.ensure(dataset, TaskState);
      return TaskState.findAll(dataset);
    },
    apply: (records) => {
      applyTaskStates(records);
      setTaskStatesRead(true);
    },
    empty: () => setOwnTaskStates([]),
    loaded: setTaskStatesLoaded,
    emptyOnFailure: true,
  });

  /**
   * Read the space's own states. `quiet` for a re-read after somebody changed one: the list is
   * already on screen, and dropping back to "not loaded" would flash every surface gated on it.
   */
  const loadTaskStates = (quiet = false) => ownStates.reload({ quiet });

  /**
   * The space's state records, as the store holds them — from a read, or from what a watch pushed.
   * Held as stored; the vocabulary kernel normalises and orders them (`taskStates` below).
   */
  function applyTaskStates(rows: TaskState[]): void {
    setOwnTaskStates([...rows]);
  }

  /*
    Followed from entering the space.

    Another member's rename, colour or new state has to reach everybody here: a member still holding
    an old rule would be offered Approve on a move their vote no longer counts toward.

    The watch starts after `ensure`, which installs the entity's shape on a space that predates it —
    a query against a shape the dataset does not hold has nothing to watch.
  */
  ownStates.each(({ handle: { dataset, schemas: ports } }) => {
    setTaskStatesLoaded(false);
    setTaskStatesRead(false);
    followLive(
      reactivity,
      async (current) => {
        // The shape is installed first — see above. After that the query's first result is the list.
        await ports.ensure(dataset, TaskState);
        return current() ? TaskState.query(dataset, {}) : undefined;
      },
      {
        store: 'SpaceStore',
        what: 'task states',
        // The pushed rows are the states, whole — the read `loadTaskStates` makes — so a change is
        // applied from them. The list is already on screen, so nothing drops back to "not loaded".
        apply: (rows) =>
          batch(() => {
            try {
              applyTaskStates(rows);
            } catch (error) {
              console.warn('SpaceStore: could not read task states', error);
            }
            setTaskStatesLoaded(true);
            setTaskStatesRead(true);
          }),
        stored: { read: () => TaskState.findAll(dataset), apply: applyTaskStates },
        // The states held are the previous space's (this effect runs per space), so a list that could
        // not be read is emptied; either way the list is answered.
        settled: (loaded) =>
          batch(() => {
            if (!loaded) setOwnTaskStates([]);
            setTaskStatesLoaded(true);
            setTaskStatesRead(loaded);
          }),
      },
    );
  });

  /*
    The community's chosen order — a separate fact from which states exist, see `Space.taskStates`.

    Read through an `include` on a fresh fetch rather than off a copy of the space record. A copy is
    whatever the last push carried, and reading one made by an optimistic write handed back the order
    from *before* the write — the list snapped to the old arrangement, then never caught up. A
    hydrated include goes through the backend's ordered read, so what comes back is the arrangement
    as every peer would read it.

    Re-run whenever the space record changes, which is how a peer's reorder reaches this screen, and
    how this agent's own write is confirmed after `reorderTaskStates` has already shown it.
  */

  /** The state order a pushed record carries, or null for a record that is not a push or carries none. */
  function pushedTaskStateOrder(space: Space): string[] | null {
    if (!pushedOnScreen(space) || !Array.isArray(space.taskStates)) return null;
    return taskStateIds(space.taskStates);
  }

  async function loadTaskStateOrder(spaceId: string): Promise<void> {
    const dataset = datasetStore.currentDataset()?.handle;
    if (!dataset) return;
    try {
      const record = await Space.findOne(dataset, { where: { id: spaceId }, include: { taskStates: true } });
      if (currentSpace()?.id !== spaceId) return; // moved on while loading
      setTaskStateOrder(taskStateIds(record?.taskStates));
    } catch (error) {
      console.warn('SpaceStore: could not read the task state order', error);
    }
  }

  effect(() => {
    const space = currentSpace();
    if (!space?.id) {
      setTaskStateOrder([]);
      return;
    }
    /*
      A record the live read pushed carries the order already: the read includes `taskStates`, and a
      push is the backend's hydrated, ordered read made after the change it reports — the same answer
      the fresh read below gets. A copy this store made for an optimistic write is not a push, and its
      `taskStates` may predate a reorder, so that one is read fresh.
    */
    const pushed = pushedTaskStateOrder(space);
    if (pushed) setTaskStateOrder(pushed);
    else untrack(() => void loadTaskStateOrder(space.id));
  });

  /**
   * The states this space uses, as screens read them.
   *
   * "To do" renamed to "Backlog" is one state with one slug, and every task holding `todo` follows it.
   *
   * Ordered by the community's own arrangement where it has one, and otherwise by semantic — what is
   * coming, what is happening, what is stuck, what is finished, what was dropped — then by slug and id,
   * so every host draws the same order. That is the only ordering that means anything across
   * communities, and a position number on each state would be a scalar two people editing at once
   * break — see the note on `TaskState`. The rules, and the defaults a record without a field reads
   * as, are the vocabulary kernel's (`kernels/vocabularyOrder.ts`).
   *
   * A state that has not changed keeps its object, matched by slug: the renderer keys `$each` rows by
   * reference, and a fresh object per state per recompute remounted every row — the flash — and with
   * it the sortable's own bookkeeping.
   */
  const taskStates = stableList<TaskStateView>(
    reactivity,
    () =>
      orderTaskStates({ states: ownTaskStates(), order: taskStateOrder() }).states.map((state) => ({
        ...state,
        evidence: state.evidence.map((requirement) => ({
          ...requirement,
          label: evidenceLabel({
            kind: 'evidence',
            entity: requirement.entity,
            ...(requirement.where ? { where: requirement.where } : {}),
            ...(requirement.via ? { via: { relation: requirement.via } } : {}),
            min: requirement.min,
          }),
        })),
      })),
    (state) => state.slug,
    sameState,
  );

  /** The states a person should be offered — the same list, without the withdrawn ones. */
  const offeredTaskStates = memo<TaskStateView[]>(() => taskStates().filter((s) => !s.retired));

  /*
    Hand the record layer the vocabularies this community owns.

    A property whose declaration names a `vocabulary` has an `options` list that is only a floor —
    `TaskBlock.status` declares the three defaults because an extraction model has to be shown words
    it can use, and nothing enforces them, so a space that has named "Blocked" holds tasks in a state
    that list does not contain. A picker built from the declaration alone would refuse to offer the
    state the record is already in.

    Slugs, because a slug is what `TaskBlock.status` stores and what the declaration's own options
    are. Withdrawn states are left out for the reason `offeredTaskStates` exists: a picker should not
    offer a state the community has stopped using, even though work already sitting in one keeps it.

    Lent rather than read: this lives on records in the space, and the record store is composed
    before this one. Returned, and handed over by the composition (`wireHost`).
  */
  const vocabularies = (vocabulary: string) =>
    vocabulary === 'taskState' ? offeredTaskStates().map((state) => state.slug) : undefined;

  /**
   * Tell extraction which states this space actually uses.
   *
   * A model fills `TaskBlock.status` from the vocabulary it is shown, and what it is shown is the
   * hint on the *stored shape* — which the backend reads instead of the model class, so a space is
   * already the override point (see `interpretationHints.ts`). Without this, a community could add
   * "Blocked", get a Blocked column, and watch extraction keep writing the three defaults forever,
   * because nothing connected naming a state to telling the model it existed.
   *
   * Only for a space that has written a state of its own. One still on the defaults already matches
   * the declared hint, so writing it would customise every space to say what it already said — and a
   * customised hint stops receiving improvements from releases, which is a real cost to pay for a
   * no-op. Once a space has any state of its own the hint lists everything it offers, virtual
   * defaults included, since those are states too.
   *
   * Withdrawn states are left out: a state nobody may pick is not one a model should write.
   *
   * Known limitation, and it is the one `interpretationHints.ts` documents for every hint: a
   * *structural* shape refresh — the model gaining a property in a release — rewrites the stored
   * shape and drops customised hints with it. This is re-derived the next time a state changes
   * rather than watched for, because the alternative is a read on every space open to check whether
   * a hint the community may never have touched still says what we last wrote.
   */
  async function syncTaskStateHint(): Promise<void> {
    const dataset = datasetStore.currentDataset()?.handle;
    const ports = session.backendPorts()?.schemas;
    /*
      Only the states a task may simply be put in. A pass's writes are the backend's own, made past the
      write check, so a state that asks for agreement is not offered to it at all: work a conversation
      says is done is suggested in a state that asks for nothing, and somebody asks for the rest.
    */
    const offered = untrack(offeredTaskStates).filter(
      (state) =>
        !needsAgreement({
          slug: state.slug,
          approvals: state.approvals,
          approverKind: state.approverKind,
          evidence: readTaskStateEvidence(storeTaskStateEvidence(state.evidence)),
        }),
    );
    if (!dataset || !ports || !untrack(ownTaskStates).length || !offered.length) return;
    const list = offered.map((state) => `"${state.slug}"`).join(', ');
    /*
      Where a task lands when the conversation does not say.

      **The community's first column**, not "the first state that counts as open" — which any
      second open state could take over.

      Reading it as the first column makes it something the community can *see* and change: the
      leftmost column of the board is where new work arrives. `offered` is already in their order.
      Blocked and cancelled are refused outright — whatever is at the front, an interpretation pass has no
      business declaring work stuck or dropped before anybody has looked at it.
    */
    const entry = offered.find((state) => state.semantic === 'open' || state.semantic === 'active');
    try {
      await ports.setInterpretationHints(dataset, 'TaskBlock', {
        propHints: {
          'we://status': `Exactly one of: ${list}.${
            entry ? ` Use "${entry.slug}" unless the speaker says work has begun.` : ''
          }`,
        },
      });
    } catch (error) {
      // A space whose shape predates the property, or a peer without write access. The states still
      // work; extraction just keeps using the vocabulary it already had.
      console.warn('SpaceStore: could not update the interpretation hint for task states', error);
    }
  }

  /**
   * A change to the space's states, then the two things only the host does after one: read them
   * again for what follows on this screen (the board and the interpretation hint read the list), and
   * tell interpretation which states there are. The watch would bring the same rows a moment later.
   */
  async function changeTaskState(operation: string, args: Record<string, unknown>, failure: string): Promise<void> {
    try {
      await runCore(operation, args);
    } catch (error) {
      reportOperation('change a task state', failure, error);
      return;
    }
    await loadTaskStates(true);
    await syncTaskStateHint();
  }

  /**
   * Name a state this community's work moves through — `core.createTaskState`, which derives the
   * slug and refuses one the space already has.
   *
   * The space's own board — Everything, the catch-all — gains a column for the new state in the same
   * act, so the one board whose job is to show all the work never lags the vocabulary. Boards people
   * made are left alone; theirs offer the column from Unplaced when work in the state shows up.
   */
  async function createTaskState(config: {
    name: string;
    semantic?: TaskStateView['semantic'];
    color?: string;
    icon?: string;
  }): Promise<void> {
    if (!config?.name?.trim()) return;
    let slug: string;
    try {
      ({ slug } = await runCore<{ slug: string }>('createTaskState', {
        name: config.name,
        semantic: config.semantic,
        color: config.color,
        icon: config.icon,
      }));
    } catch (error) {
      reportOperation('create a task state', 'Could not add that state', error);
      return;
    }
    await loadTaskStates(true);
    await Promise.all([syncTaskStateHint(), addStateToSpaceBoard(slug, config.name.trim())]);
  }

  /**
   * Change a state the community already has — its name, its colour, its glyph, what it counts as,
   * and what agreement moving into it asks for. `core.updateTaskState` holds the rules: the slug is
   * not in the update (it is what every task stores; renaming is what `name` is for), `semantic` is
   * (the field most likely chosen wrongly at creation, and otherwise unfixable), and an empty string
   * clears where an absent key leaves a field alone.
   *
   * Normalised here: the approvals into their range, and the evidence form's keys ("comment") into
   * requirements as the state stores them. What moving into the state asks for is sent only where it
   * changes: only whoever administers the space may change it (`core.updateTaskState` checks), and a
   * form sends every field it shows, so a member renaming a state would otherwise be refused for
   * approvals they left as they were.
   */
  async function updateTaskState(
    slug: string,
    updates: {
      name?: string;
      icon?: string;
      color?: string;
      semantic?: TaskStateView['semantic'];
      approvals?: number;
      approverKind?: string;
      evidence?: { entity: string; where?: Record<string, string | number | boolean>; via?: string; min?: number }[];
    },
  ): Promise<void> {
    if (!slug || !updates) return;
    const held = untrack(taskStates).find((state) => state.slug === slug);
    const approvals = updates.approvals === undefined ? undefined : approvalsOf({ slug, approvals: updates.approvals });
    // None at all is stored as nothing, which is a clear.
    const evidence = Array.isArray(updates.evidence)
      ? (storeTaskStateEvidence(
          updates.evidence.map((requirement) => ({ ...requirement, ...evidenceSubjectOf(requirement.entity) })),
        ) ?? '')
      : undefined;
    const heldEvidence = held ? (storeTaskStateEvidence(held.evidence) ?? '') : undefined;
    await changeTaskState(
      'updateTaskState',
      {
        slug,
        name: updates.name,
        icon: updates.icon,
        color: updates.color,
        semantic: updates.semantic,
        approverKind:
          held && (updates.approverKind ?? '') === (held.approverKind ?? '') ? undefined : updates.approverKind,
        approvals: held && approvals === approvalsOf({ slug, approvals: held.approvals }) ? undefined : approvals,
        evidence: held && JSON.stringify(evidence) === JSON.stringify(heldEvidence) ? undefined : evidence,
      },
      'Could not save that change',
    );
  }

  async function addTaskStateEvidence(
    slug: string,
    requirement: { entity: string; via?: string; min?: number },
  ): Promise<void> {
    if (!slug || !requirement?.entity) return;
    // `entity` is what the requirement form picked — a key such as "comment" — or an entity name.
    const [stored] = storeTaskStateEvidence([{ ...requirement, ...evidenceSubjectOf(requirement.entity) }]) ?? [];
    if (!stored) return;
    await changeTaskState('addTaskStateEvidence', { slug, requirement: stored }, 'Could not save that change');
  }

  async function removeTaskStateEvidence(slug: string, index: number): Promise<void> {
    if (!slug || !Number.isInteger(index) || index < 0) return;
    await changeTaskState('removeTaskStateEvidence', { slug, index }, 'Could not save that change');
  }

  /**
   * Set the order this community reads its states in — what a column drag on the board writes.
   *
   * An ordered relation rather than a number on each state, which is the difference between a
   * reorder that survives two people doing it at once and one where the second write silently
   * discards the first. Takes slugs, which is what a screen holds; `core.reorderTaskStates` writes
   * the relation over the records' ids.
   */
  async function reorderTaskStates(orderedSlugs: string[]): Promise<void> {
    const space = currentSpace();
    if (!space?.id || !Array.isArray(orderedSlugs)) return;
    const ids = new Map(untrack(taskStates).map((state) => [state.slug, state.id]));
    const shown = orderedSlugs.map((slug) => ids.get(slug)).filter((id): id is string => Boolean(id));
    if (!shown.length) return;
    const before = untrack(taskStateOrder);
    // Shown before it is written, and kept until the space record's next push carries the order the
    // backend holds — this one, or a peer's concurrent one that beat it.
    setTaskStateOrder(shown);
    try {
      setTaskStateOrder(await runCore<string[]>('reorderTaskStates', { space: space.id, slugs: orderedSlugs }));
    } catch (error) {
      setTaskStateOrder(before);
      reportOperation('reorder task states', 'Could not save that order', error);
    }
  }

  /**
   * Withdraw a state from use, or bring it back — without touching the work sitting in it.
   *
   * The same decision `setSignalTypeRetired` makes, for the same reason one layer along: a task
   * names its state by slug, so deleting the state leaves every task holding a word nothing
   * defines. Retiring stops it being offered and leaves everything readable.
   */
  async function setTaskStateRetired(slug: string, retired: boolean): Promise<void> {
    if (!slug) return;
    await changeTaskState('setTaskStateRetired', { slug, retired }, 'Could not update that state');
  }

  const members: Pick<
    SpaceStore,
    | 'taskStates'
    | 'offeredTaskStates'
    | 'taskStatesLoaded'
    | 'createTaskState'
    | 'updateTaskState'
    | 'setTaskStateRetired'
    | 'reorderTaskStates'
    | 'addTaskStateEvidence'
    | 'removeTaskStateEvidence'
  > = {
    taskStates,
    offeredTaskStates,
    taskStatesLoaded,
    createTaskState,
    updateTaskState,
    setTaskStateRetired,
    reorderTaskStates,
    addTaskStateEvidence,
    removeTaskStateEvidence,
  };

  return {
    members,
    taskStates,
    taskStatesRead,
    offeredTaskStates,
    provideSpaceBoard: spaceBoard.provide,
    vocabularies,
  };
}

export type SpaceTaskStates = ReturnType<typeof createSpaceTaskStates>;
