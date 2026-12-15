/**
 * A declared operation lands whole or not at all, as a reader outside it sees it.
 *
 * The operations vectors hold what an operation leaves once it has run, and a failing one there
 * leaves nothing. What they cannot hold is the middle: a reader looking while the operation is
 * still running, or a live query answering between two of its writes. The execution spec's
 * atomicity rule is about exactly that — a successful operation's writes become visible together,
 * as one change — and a backend that committed each step as it went would pass every vector and
 * still show a board with half its columns.
 *
 * So these cases run an operation that writes in a step of its own and in an operation it calls,
 * and look from outside at two moments: when the operation's `find` reads, after most of its writes
 * and before the last one, and through a live query opened before it started. The outside read is
 * made by wrapping the entity's `findAll`, as the operations vectors interleave another writer:
 * that read is the one moment the contract lets a caller see inside a run.
 *
 * `CollectionBlock` is the entity, with `children` the relation: every backend's core schema holds
 * it, and its records carry nothing that could make a write fail for another reason.
 */
import type { DatasetHandle, OperationDefinition, RendererDataBindings } from '@we/backend-shared';
import {
  getEntityForDataset,
  isOperationError,
  registerOperations,
  runOperation,
  unregisterOperations,
} from '@we/entities';
import type { LivePage as Page, LiveQuery } from '@we/query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ConformanceHarness, ConformanceSubject } from './index';

export const OPERATION_ATOMICITY_CASES = [
  'operationAtomicity.lands-whole',
  'operationAtomicity.callee-fails-lands-nothing',
] as const;

export type OperationAtomicityCase = (typeof OPERATION_ATOMICITY_CASES)[number];

const NAMESPACE = 'conformance-atomic';
const BOARD = 'atomic-board';
const COLUMN = 'atomic-column';

const OPERATIONS: Record<string, OperationDefinition> = {
  addColumns: {
    description: 'Make two columns and put them on the board given.',
    params: { board: { type: 'string', required: true }, refuse: { type: 'boolean' } },
    errors: { full: 'The board takes no more columns.' },
    steps: [
      { create: { as: 'todo', entity: 'CollectionBlock', fields: { kind: COLUMN, title: 'To do' } } },
      { link: { entity: 'CollectionBlock', id: { $: 'board' }, relation: 'children', target: { $: 'todo.id' } } },
      { create: { as: 'done', entity: 'CollectionBlock', fields: { kind: COLUMN, title: 'Done' } } },
      { link: { entity: 'CollectionBlock', id: { $: 'board' }, relation: 'children', target: { $: 'done.id' } } },
      { check: { condition: { $: 'refuse != true' }, error: 'full' } },
    ],
  },
  makeBoard: {
    description: 'Make a board, have its columns made by another operation, look, and make one more record.',
    params: { refuse: { type: 'boolean' } },
    steps: [
      { create: { as: 'board', entity: 'CollectionBlock', fields: { kind: BOARD, title: 'Plan' } } },
      { call: { operation: `${NAMESPACE}.addColumns`, args: { board: { $: 'board.id' }, refuse: { $: 'refuse' } } } },
      { find: { as: 'look', entity: 'CollectionBlock', where: { kind: 'atomic-nothing' } } },
      { create: { entity: 'CollectionBlock', fields: { kind: COLUMN, title: 'Later' } } },
    ],
    returns: { $: 'board.id' },
  },
};

interface Row {
  id: string;
  kind?: string;
  children?: unknown;
  [field: string]: unknown;
}

type Rows = LiveQuery<Page<Row>>;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The operation's records among `rows`: the board and its columns. */
const ours = (rows: readonly Row[] | undefined) =>
  (rows ?? []).filter((row) => row.kind === BOARD || row.kind === COLUMN).map((row) => row.kind as string);

export function describeOperationAtomicity(
  name: string,
  harness: ConformanceHarness,
  timeout: number,
  timing: { settle: number; quiet: number },
): void {
  describe(`backend conformance: ${name} — an operation lands whole or not at all`, () => {
    let subject: ConformanceSubject;
    let bindings: RendererDataBindings;
    let live: Rows | undefined;
    /** What a reader outside the operation saw of its records while it ran, once per `find`. */
    let seenDuring: string[][];
    let restoreRead: () => void;

    beforeEach(async () => {
      subject = await harness.setup();
      seenDuring = [];
      bindings = subject.ports.dataBindings({
        currentDataset: () => subject.dataset,
        currentDatasetEntities: () => [],
        profiles: () => [],
        fetchProfile: () => {},
        ephemeral: subject.ports.ephemeral,
      });
      registerOperations(NAMESPACE, OPERATIONS);
      restoreRead = lookFromOutside(subject.dataset, (kinds) => seenDuring.push(kinds));
      return async () => {
        restoreRead();
        unregisterOperations(NAMESPACE);
        await harness.teardown?.(subject);
      };
    }, timeout);

    afterEach(() => {
      live?.dispose();
      live = undefined;
    });

    const Collection = () =>
      getEntityForDataset('CollectionBlock', subject.dataset) as unknown as { findAll: Reader['findAll'] };

    /** A live query over every collection, opened before the operation, with each push's records. */
    const follow = async () => {
      const reader = bindings.$getEntity!('CollectionBlock') as unknown as Reader;
      live = reader.query(subject.dataset, {});
      await live.first;
      const pushes: string[][] = [];
      live.subscribe((snapshot) => {
        if (snapshot.data) pushes.push(ours(snapshot.data.results));
      });
      return pushes;
    };

    const run = (refuse: boolean) =>
      runOperation(`${NAMESPACE}.makeBoard`, { refuse }, { dataset: subject.dataset, invoker: subject.agent });

    const test = (id: OperationAtomicityCase, title: string, body: () => Promise<void>) => {
      const gap = harness.knownGaps?.[id];
      if (gap) it.fails(`${title} [known gap: ${gap}]`, body, timeout);
      else it(title, body, timeout);
    };

    test(
      'operationAtomicity.lands-whole',
      'nothing of an operation, its call included, is visible while it runs, and all of it is once it resolves',
      async () => {
        const pushes = await follow();
        const board = (await run(false)) as string;

        // At its `find`, three records were written (one in a step of its own, two by the call)
        // and none of them could be read from outside.
        expect(seenDuring).toEqual([[]]);

        const after = await Collection().findAll(subject.dataset, { include: { children: true } });
        expect(ours(after).sort()).toEqual([BOARD, COLUMN, COLUMN, COLUMN]);
        const children = (after.find((row) => row.id === board)?.children ?? []) as Row[];
        expect(children.map((child) => child.title).sort()).toEqual(['Done', 'To do']);

        // The live query comes round to all four, and never answers with some of them.
        const deadline = Date.now() + timing.settle;
        while (pushes.at(-1)?.length !== 4 && Date.now() < deadline) await sleep(25);
        expect(pushes.at(-1)).toHaveLength(4);
        for (const push of pushes) expect([0, 4]).toContain(push.length);
      },
    );

    test(
      'operationAtomicity.callee-fails-lands-nothing',
      'when an operation it calls fails after writing, nothing of either is ever visible',
      async () => {
        const pushes = await follow();
        const error = await run(true).then(
          () => null,
          (thrown: unknown) => thrown,
        );
        expect(isOperationError(error)).toBe(true);
        expect(error).toMatchObject({ class: 'precondition', code: 'full' });

        await sleep(timing.quiet);
        expect(ours(await Collection().findAll(subject.dataset, {}))).toEqual([]);
        for (const push of pushes) expect(push).toEqual([]);
      },
    );
  });
}

interface Reader {
  findAll(dataset: DatasetHandle, query?: Record<string, unknown>): Promise<Row[]>;
  query(dataset: DatasetHandle, query?: Record<string, unknown>): Rows;
}

/**
 * Read every collection from outside the operation each time one of its `find`s reads, and hand
 * over the operation's records that read saw. Returns the undo.
 */
function lookFromOutside(dataset: DatasetHandle, saw: (kinds: string[]) => void): () => void {
  const Model = getEntityForDataset('CollectionBlock', dataset) as unknown as Record<string, unknown>;
  const own = Object.getOwnPropertyDescriptor(Model, 'findAll');
  const read = Model.findAll as (...args: unknown[]) => Promise<Row[]>;
  Model.findAll = async function (this: unknown, ...args: unknown[]) {
    const rows = await read.apply(this, args);
    const where = (args[1] as { where?: { kind?: unknown } } | undefined)?.where;
    if (where?.kind === 'atomic-nothing') saw(ours(await read.call(this, dataset, {})));
    return rows;
  };
  return () => {
    if (own) Object.defineProperty(Model, 'findAll', own);
    else delete Model.findAll;
  };
}
