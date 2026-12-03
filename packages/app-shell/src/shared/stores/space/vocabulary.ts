/**
 * The words a space has for its work: the states it moves through and the kinds of part people have in
 * it, each list in the one order every host draws. Part of `SpaceStore` — see `../SpaceStore.ts`.
 *
 * Three live reads per space on screen, each the same question any other reader asks, so a template
 * asking it too shares the subscription: the space's `TaskState` records, its `InvolvementType`
 * records, and the space's own record — the navigation read's question (`spaceRowQuery`), which
 * includes `Space.taskStates`, the community's order. Every host reader of either list — a board's
 * columns, the workflow compiled from the states, the record layer's pickers, extraction's hint, the
 * labels a workflow run is described in — reads it here, so none of them keeps a copy that could
 * disagree.
 *
 * **The order is the space's own live read's,** never the row the spaces list held when the space came
 * on screen: the list's row may predate a reorder, and drawing it first would move the columns twice.
 * An operation that reorders the states is drawn by that read from the moment it is invoked, and a
 * peer's reorder arrives with it.
 *
 * **Nothing is drawn until all three have answered.** Until then both lists are empty and
 * `vocabularyLoaded` false, so a board never draws its columns in the order states take without one
 * and then moves them. A read that cannot open answers with what is stored (the states and kinds) or
 * with nothing (the order, so the states fall back to what each counts as); a pooled read that
 * recovers later applies its page then.
 *
 * The rules — the order, the tie-breaks, the defaults a record without a field reads as — are the
 * vocabulary kernel's (`kernels/vocabularyOrder.ts`), with its vectors beside it.
 */
import { InvolvementType, Space, TaskState } from '@we/entities';

import { distinctSignal } from '../../distinctSignal';
import { followLive } from '../../followLive';
import type { InvolvementTypeView } from '../../involvements';
import {
  type InvolvementKindRow,
  orderInvolvementKinds,
  orderTaskStates,
  type StoredInvolvementKind,
  type StoredTaskState,
  type TaskStateRow,
} from '../../kernels/vocabularyOrder';
import { spaceRowQuery } from '../../spaceSync';
import { stableList } from '../../stableList';
import { evidenceLabel } from '../../workflowViews';
import type { SpaceStore } from '../SpaceStore';
import type { SpaceContext } from './context';
import type { TaskStateView } from './types';

export type { InvolvementKindRow, TaskStateRow };

/** The ids of a space's ordered states, as its record holds them: ids, or the records when included. */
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

const sameKind = (a: InvolvementKindRow, b: InvolvementKindRow) =>
  a.id === b.id &&
  a.name === b.name &&
  a.slug === b.slug &&
  a.semantic === b.semantic &&
  a.reflexive === b.reflexive &&
  a.icon === b.icon &&
  a.color === b.color &&
  a.retired === b.retired &&
  a.appliesTo.join('\u0000') === b.appliesTo.join('\u0000');

/** A state as screens read it: the kernel's row, each requirement with a sentence saying it. */
function labelled(state: TaskStateRow): TaskStateView {
  return {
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
  };
}

export function createSpaceVocabulary(deps: SpaceContext) {
  const { reactivity, sessionStore: session, datasetStore } = deps;
  const { memo, effect, batch, untrack } = reactivity;

  const [storedStates, setStoredStates] = reactivity.signal<readonly StoredTaskState[]>([]);
  const [storedKinds, setStoredKinds] = reactivity.signal<readonly StoredInvolvementKind[]>([]);
  const [order, setOrder] = reactivity.signal<string[]>([]);
  const [statesAnswered, setStatesAnswered] = distinctSignal(reactivity, true);
  const [kindsAnswered, setKindsAnswered] = distinctSignal(reactivity, true);
  const [orderAnswered, setOrderAnswered] = distinctSignal(reactivity, true);
  /*
    Whether the states were read, rather than answered empty because they could not be: a board draws
    no columns either way, but what asks for agreement is unknown until a read succeeds, and the write
    check refuses a change of a task's state until it does.
  */
  const [statesRead, setStatesRead] = distinctSignal(reactivity, false);

  /** All three reads have answered for the space on screen, or there is no space to read. */
  const vocabularyLoaded = memo(() => statesAnswered() && kindsAnswered() && orderAnswered());

  /*
    Per space on screen, the three reads. Followed on what they ask of — the dataset, whether it is one
    of WE's spaces, the backend — so a backend reached afresh reads them again. Every space predates
    the two vocabulary entities, so each is installed first (`ensure`, a read in the common case); a
    query against a shape the dataset does not hold has nothing to watch.
  */
  effect(() => {
    const ds = datasetStore.currentDataset();
    const schemas = session.backendPorts()?.schemas;
    const weSpace = datasetStore.isWeSpace();
    const reading = Boolean(ds?.handle && schemas && weSpace);
    untrack(() =>
      batch(() => {
        setStoredStates([]);
        setStoredKinds([]);
        setOrder([]);
        setStatesRead(false);
        setStatesAnswered(!reading);
        setKindsAnswered(!reading);
        setOrderAnswered(!reading);
      }),
    );
    if (!ds?.handle || !schemas || !weSpace) return;
    const dataset = ds.handle;

    followLive(
      reactivity,
      async (current) => {
        await schemas.ensure(dataset, TaskState);
        return current() ? TaskState.query(dataset, {}) : undefined;
      },
      {
        store: 'SpaceStore',
        what: 'task states',
        apply: (rows: TaskState[]) =>
          batch(() => {
            setStoredStates(rows);
            setStatesRead(true);
          }),
        stored: { read: () => TaskState.findAll(dataset) },
        // A list that could not be read is answered empty: a space whose states cannot be read draws
        // boards with no columns, rather than waiting forever.
        settled: (loaded) =>
          batch(() => {
            if (!loaded) setStoredStates([]);
            setStatesRead(loaded);
            setStatesAnswered(true);
          }),
      },
    );

    followLive(
      reactivity,
      async (current) => {
        await schemas.ensure(dataset, InvolvementType);
        return current() ? InvolvementType.query(dataset, {}) : undefined;
      },
      {
        store: 'SpaceStore',
        what: 'involvement types',
        apply: (rows: InvolvementType[]) => setStoredKinds(rows as unknown as StoredInvolvementKind[]),
        stored: { read: () => InvolvementType.findAll(dataset) },
        settled: (loaded) =>
          batch(() => {
            if (!loaded) setStoredKinds([]);
            setKindsAnswered(true);
          }),
      },
    );

    // The navigation read's question, so the navigation read's subscription — see above.
    followLive(reactivity, Space.query(dataset, spaceRowQuery(ds)), {
      store: 'SpaceStore',
      what: 'the order of the task states',
      apply: (rows: Space[]) => setOrder(taskStateIds(rows[0]?.taskStates)),
      // Nothing else answers for the order: the states fall back to what each counts as until the
      // read opens again and answers.
      settled: () => setOrderAnswered(true),
    });
  });

  /**
   * The states this space uses, as screens read them — empty until the vocabulary has loaded.
   *
   * "To do" renamed to "Backlog" is one state with one slug, and every task holding `todo` follows it.
   * Ordered by the community's own arrangement where it has one, and otherwise by what each counts as
   * — what is coming, what is happening, what is stuck, what is finished, what was dropped — then by
   * slug and id, so every host draws the same order. A position number on each state would be a
   * scalar two people editing at once break — see the note on `TaskState`.
   *
   * A state that has not changed keeps its object, matched by slug: the renderer keys `$each` rows by
   * reference, and a fresh object per state per recompute remounted every row — the flash — and with
   * it the sortable's own bookkeeping.
   */
  const taskStates = stableList<TaskStateView>(
    reactivity,
    () => (vocabularyLoaded() ? orderTaskStates({ states: storedStates(), order: order() }).states.map(labelled) : []),
    (state) => state.slug,
    sameState,
  );

  /** The states a person should be offered — the same list, without the withdrawn ones. */
  const offeredTaskStates = memo<TaskStateView[]>(() => taskStates().filter((state) => !state.retired));

  /** The kinds of part this space names, ordered by what each means, then by slug and id. */
  const involvementTypes = stableList<InvolvementTypeView>(
    reactivity,
    () => (vocabularyLoaded() ? orderInvolvementKinds({ kinds: storedKinds() }).kinds : []),
    (kind) => kind.slug,
    sameKind,
  );

  /** The kinds a person should be offered — the same list, without the withdrawn ones. */
  const offeredInvolvementTypes = memo<InvolvementTypeView[]>(() => involvementTypes().filter((kind) => !kind.retired));

  /** Whether the space on screen's states were read — see `statesRead` above. */
  const taskStatesRead = memo(() => vocabularyLoaded() && statesRead());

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

  const members: Pick<
    SpaceStore,
    | 'taskStates'
    | 'offeredTaskStates'
    | 'taskStatesLoaded'
    | 'involvementTypes'
    | 'offeredInvolvementTypes'
    | 'involvementTypesLoaded'
  > = {
    taskStates,
    offeredTaskStates,
    taskStatesLoaded: vocabularyLoaded,
    involvementTypes,
    offeredInvolvementTypes,
    involvementTypesLoaded: vocabularyLoaded,
  };

  return {
    members,
    taskStates,
    offeredTaskStates,
    involvementTypes,
    taskStatesRead,
    vocabularyLoaded,
    vocabularies,
  };
}

export type SpaceVocabulary = ReturnType<typeof createSpaceVocabulary>;
