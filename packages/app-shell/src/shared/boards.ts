/**
 * What a board write means.
 *
 * A board's columns are records: the board's ordered `children` are its columns, and each column's
 * ordered `arranges` are the cards somebody put in it. The reasoning — why a column is a saved query
 * with an arrangement rather than a container, why arrangement is its own relation rather than more
 * meaning on `children`, and why that is what survives a partition — is `docs/architecture/boards.md`.
 *
 * **The ordering is not here.** An ordered relation is an RGA in the executor: it diffs a written
 * list against what it holds, records only what moved, and converges when two people drag at the
 * same moment. Nothing in this file indexes, renumbers, merges or breaks a tie — which is the whole
 * reason a column's arrangement is a relation rather than a `position` scalar on each card.
 *
 * **The writes are declared operations** (`core.createBoard`, `core.moveCard` … in `@we/entities`'
 * manifest), so every host, an agent and a template make the same ones, and a template invokes them
 * itself: opening the space's board, adding a column or a task, arranging and removing one. A drop
 * into a column bound to a state is a move of the task through the task workflow
 * (`workflowStore.moveRecord` with the column), which writes the state and the arrangement together.
 *
 * What stays here is the two board writes only the host makes, because nobody asks for them: a
 * board for a container once extraction leaves work in it, and a column on the space's own board for
 * a state somebody has just named. Each is invoked as the host invokes every operation, so what it
 * writes is drawn before it lands.
 *
 * Framework-neutral, per `CONVENTIONS.md`: which dataset, who is acting and what the community's
 * states are arrive as `BoardDeps` rather than as imports.
 */
import type { DatasetProxy } from '@we/entities';

import type { Operations } from './invokeOperation';
import { readSpaceLandmarks } from './spaceLandmarks';

/** What the board actions need from the app around them. */
export interface BoardDeps {
  /** How the composition runs declared operations, and the predictions its reads hold. */
  operations: Operations;
  /**
   * The dataset a write means: the one named, or the space on screen.
   *
   * Named rather than assumed, because a board is not always made where the reader is looking — the
   * extraction hook runs wherever the election landed, and a board must not land somewhere its own
   * cards did not.
   */
  dataset: (uri?: string) => DatasetProxy | undefined;
  /** The signed-in agent, whom the writes are made as; nothing is written while there is none. */
  invoker: () => string | undefined;
  /** The states this community offers, in its own order — what a new board's columns are seeded from. */
  offeredStates: () => { name: string; slug: string }[];
}

/** The board actions the host makes itself, as the store lends them. */
export interface BoardActions {
  ensureBoardFor: (collectionId: string, dataset?: string) => Promise<string>;
  addStateToSpaceBoard: (slug: string, name: string) => Promise<void>;
}

export function createBoardActions(deps: BoardDeps): BoardActions {
  const { dataset, offeredStates } = deps;

  /**
   * Run one of the board operations as the signed-in agent, in the dataset given — the way the host
   * runs every operation, so what it writes is drawn before it lands.
   */
  async function run<T>(name: string, args: Record<string, unknown>, p: DatasetProxy): Promise<T> {
    const invoker = deps.invoker();
    if (!invoker) throw new Error(`${name}: nobody is signed in`);
    return (await deps.operations.invoke(name, args, { dataset: p, invoker })) as T;
  }

  /** The states a new board gets a column for: the community's order, each slug once. */
  const offeredSlugs = () => [
    ...new Set(
      offeredStates()
        .map((state) => state.slug)
        .filter(Boolean),
    ),
  ];
  /** The states as an operation reads a column's title against them. */
  const statesArg = () => offeredStates().map(({ slug, name }) => ({ slug, name }));

  /**
   * Make sure a container has a board, but only once it has work for one.
   *
   * The hook extraction calls. A call gets no board until a pass leaves it holding a task — which is
   * the rule worth stating in those words, because the alternative ("any record at all") would give
   * an events-only call an empty kanban and nobody could say why.
   *
   * `InterpretationResult` carries ids and no types, so the pass cannot answer this on its own; one
   * query does, and it runs after an LLM round trip, where its cost is nothing.
   */
  async function ensureBoardFor(collectionId: string, datasetUri?: string): Promise<string> {
    const p = dataset(datasetUri);
    if (!p || !collectionId) return '';
    try {
      // One read of the collection's children's ids asks whether any is a task, inside the operation.
      return (await run<string>('core.ensureBoardFor', { collection: collectionId, states: offeredSlugs() }, p)) ?? '';
    } catch (error) {
      console.error('SpaceStore: could not prepare a board for that collection', error);
      return '';
    }
  }

  /**
   * Give the space's own board a column for a state, if it has a board and lacks one.
   *
   * Called when a state is named, so Everything — the catch-all — keeps up with the vocabulary
   * rather than freezing it as of the day the board was made. One write, by the one person who
   * acted, on the one board whose job is to show all of the work: the fan-out to every board that
   * this design refuses is precisely what this is not. A board somebody made is left alone; its
   * Unplaced column offers the new state the first time work in it turns up there.
   */
  async function addStateToSpaceBoard(slug: string, name: string): Promise<void> {
    const p = dataset();
    if (!p || !slug) return;
    try {
      const boardId = (await readSpaceLandmarks(p)).board;
      if (!boardId) return;
      await run('core.addStateColumn', { board: boardId, slug, name, states: statesArg() }, p);
    } catch (error) {
      // Not worth a toast: the state was named, which is what the person asked for. The board
      // offers the column itself the first time the state's work appears in Unplaced.
      console.warn('SpaceStore: could not add the new state to the space board', error);
    }
  }

  return {
    ensureBoardFor,
    addStateToSpaceBoard,
  };
}
