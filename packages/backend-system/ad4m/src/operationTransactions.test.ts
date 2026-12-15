/**
 * A declared operation runs as one transaction on this backend: one batch opened, every write of
 * the operation and of the operations it calls sent into it together, and one commit — or, when a
 * step fails, no write sent and the batch discarded.
 *
 * The whole path is the production one: `runOperation`, the registered `runAd4mTransaction`, the
 * SDK's `Ad4mModel.transaction` (spied, not replaced), a generated model class and every patch the
 * ports install on it. Only the perspective is a stand-in, recording the calls the SDK makes on the
 * executor. The live conformance run holds a real executor to the same behaviour as a reader sees
 * it (`operationAtomicity.ts` in the conformance package).
 */
import { Ad4mModel, type PerspectiveProxy } from '@coasys/ad4m';
import type { OperationDefinition } from '@we/backend-shared';
import {
  isOperationError,
  registerEntity,
  registerOperations,
  registerTransactionRunner,
  runOperation,
  unregisterOperations,
} from '@we/entities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { installModelLayer } from './backendPortsAdapter';
import { CollectionBlock } from './entities';
import { runAd4mTransaction } from './transactions';

const NAMESPACE = 'tx-test';
const ME = 'did:test:me';

const OPERATIONS: Record<string, OperationDefinition> = {
  addColumns: {
    description: 'Make two columns and put them on the board given.',
    params: { board: { type: 'string', required: true }, refuse: { type: 'boolean' } },
    errors: { full: 'The board takes no more columns.' },
    steps: [
      { create: { as: 'todo', entity: 'CollectionBlock', fields: { kind: 'column', title: 'To do' } } },
      { link: { entity: 'CollectionBlock', id: { $: 'board' }, relation: 'children', target: { $: 'todo.id' } } },
      { create: { as: 'done', entity: 'CollectionBlock', fields: { kind: 'column', title: 'Done' } } },
      { link: { entity: 'CollectionBlock', id: { $: 'board' }, relation: 'children', target: { $: 'done.id' } } },
      { check: { condition: { $: 'refuse != true' }, error: 'full' } },
    ],
  },
  makeBoard: {
    description: 'Make a board, have its columns made by another operation, and retitle the board.',
    params: { refuse: { type: 'boolean' } },
    steps: [
      { create: { as: 'board', entity: 'CollectionBlock', fields: { kind: 'board', title: 'Plan' } } },
      { call: { operation: `${NAMESPACE}.addColumns`, args: { board: { $: 'board.id' }, refuse: { $: 'refuse' } } } },
      { update: { entity: 'CollectionBlock', id: { $: 'board.id' }, fields: { title: 'Plan, with columns' } } },
    ],
    returns: { $: 'board.id' },
  },
};

interface MutateOp {
  op: string;
  id?: string;
  [key: string]: unknown;
}

/** What the SDK asked of the executor, in order, and the ops each `mutate` carried. */
let calls: string[];
let mutated: MutateOp[][];

/** The executor's side of a perspective, as the SDK's transaction and a create under a chosen id use it. */
function perspective(): PerspectiveProxy {
  let batches = 0;
  const stand = {
    uuid: 'perspective-1',
    createBatch: () => {
      calls.push('createBatch');
      return Promise.resolve(`batch-${++batches}`);
    },
    mutate: (ops: MutateOp[], options: { batch?: string } = {}) => {
      calls.push(`mutate:${options.batch ?? 'none'}`);
      mutated.push(ops);
      return Promise.resolve({ ids: ops.filter((op) => op.op === 'create').map((op) => op.id) });
    },
    commitBatch: (id: string) => {
      calls.push(`commit:${id}`);
      return Promise.resolve();
    },
    discardBatch: (id: string) => {
      calls.push(`discard:${id}`);
      return Promise.resolve();
    },
    // A create under a chosen id first asks whether any link starts there: none does.
    get: () => Promise.resolve([]),
  };
  return stand as unknown as PerspectiveProxy;
}

beforeAll(() => {
  installModelLayer(Ad4mModel, () => ME);
  registerEntity('CollectionBlock', CollectionBlock);
  registerTransactionRunner(runAd4mTransaction);
  registerOperations(NAMESPACE, OPERATIONS);
});

afterAll(() => unregisterOperations(NAMESPACE));

beforeEach(() => {
  calls = [];
  mutated = [];
  vi.restoreAllMocks();
});

const run = (refuse: boolean) =>
  runOperation(`${NAMESPACE}.makeBoard`, { refuse }, { dataset: perspective(), invoker: ME });

describe('a declared operation on the graph backend', () => {
  it('runs in one transaction, its call included, and sends every write in one call before one commit', async () => {
    const transaction = vi.spyOn(Ad4mModel, 'transaction');
    const board = await run(false);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['createBatch', 'mutate:batch-1', 'commit:batch-1']);
    // The caller's create and update, and the callee's two creates and two links: all in the one call.
    const [ops] = mutated;
    expect(ops.map((op) => op.op)).toEqual(['create', 'create', 'update', 'create', 'update', 'update']);
    const columns = [ops[1].id, ops[3].id];
    expect(ops.filter((op) => op.add).map((op) => [op.id, op.add])).toEqual(
      columns.map((column) => [board, { children: [column] }]),
    );
    expect(ops[0].id).toBe(board);
  });

  it('when a step of the call fails after writing, sends nothing, commits nothing and discards the batch', async () => {
    const transaction = vi.spyOn(Ad4mModel, 'transaction');
    const error = await run(true).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(isOperationError(error)).toBe(true);
    expect(error).toMatchObject({ class: 'precondition', code: 'full' });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['createBatch', 'discard:batch-1']);
    expect(mutated).toEqual([]);
  });

  it('when the commit itself is refused, fails the operation and discards the batch', async () => {
    const dataset = perspective();
    (dataset as unknown as { commitBatch: () => Promise<void> }).commitBatch = () => {
      calls.push('commit refused');
      return Promise.reject(new Error('the executor refused the batch'));
    };
    const error = await runOperation(`${NAMESPACE}.makeBoard`, { refuse: false }, { dataset, invoker: ME }).then(
      () => null,
      (thrown: unknown) => thrown,
    );

    expect(error).toBeTruthy();
    expect(calls).toEqual(['createBatch', 'mutate:batch-1', 'commit refused', 'discard:batch-1']);
  });
});
