/**
 * A drop on a board: a task's drop into a column bound to a state is a move of its state, handed to the
 * task workflow with the board's arrangement alongside; a drop into a lane writes the arrangement alone.
 * What a move then writes, and what it only asks, is the task workflow's (`taskMoves.test.ts`).
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { getEntity } from '@we/entities';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type BoardTasks, createBoardActions } from '../src/shared/boards';
import { testOperations } from './support/operations';

type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
    findOne(p: unknown, query: Record<string, unknown>): Promise<Row | null>;
    findAll(p: unknown, query?: Record<string, unknown>): Promise<Row[]>;
  };

let dataset: unknown;
const row = async (entity: string, id: string) => (await model(entity).findOne(dataset, { where: { id } }))!;
const arranges = async (id: string) => ((await row('CollectionBlock', id)).arranges as string[] | undefined) ?? [];
const made = async () => (await model('TaskBlock').findAll(dataset)).find((task) => task.id !== 't1')!;

function actions(asking = new Set(['done'])) {
  const move = vi.fn<BoardTasks['move']>(async () => 'waiting');
  const notify = vi.fn();
  const board = createBoardActions({
    operations: testOperations,
    dataset: () => dataset,
    invoker: () => 'did:test:me',
    offeredStates: () => [
      { name: 'To do', slug: 'todo' },
      { name: 'Done', slug: 'done' },
    ],
    notify,
    tasks: { asks: (slug) => asking.has(slug), entryFor: () => 'todo', move },
  });
  return { board, move, notify };
}

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => 'did:test:me' },
    { agent: { id: 'did:test:me', unlocked: true }, datasets: [{ id: 'ds-flow', name: 'Flow' }] },
  );
  dataset = (await ports.lifecycle.get('ds-flow'))!.handle;
  await model('TaskBlock').create(dataset, { title: 'One', status: 'todo' }, { id: 't1' });
  await model('CollectionBlock').create(
    dataset,
    { kind: 'column', slug: 'todo', arranges: ['t1'] },
    { id: 'col-todo' },
  );
  await model('CollectionBlock').create(dataset, { kind: 'column', slug: 'done' }, { id: 'col-done' });
  await model('CollectionBlock').create(dataset, { kind: 'column', title: 'Thursday' }, { id: 'col-lane' });
});

describe('a task dropped into a column bound to a state', () => {
  it('is a move of its state, with the column it joins, the one it leaves and where it landed', async () => {
    const { board, move } = actions();
    await board.moveCardToColumn('col-todo', 'col-done', 't1', ['t1']);
    expect(move).toHaveBeenCalledWith('t1', { to: 'done', column: 'col-done', leave: 'col-todo', ids: ['t1'] });
  });

  it('writes nothing itself: the move writes what happened', async () => {
    const { board } = actions();
    await board.moveCardToColumn('col-todo', 'col-done', 't1', ['t1']);
    expect(await arranges('col-done')).toEqual([]);
    expect((await row('TaskBlock', 't1')).status).toBe('todo');
  });

  it('says nothing more when the move fails, which says its own failure', async () => {
    const { board, move, notify } = actions();
    move.mockRejectedValueOnce(new Error('no'));
    await board.moveCardToColumn('col-todo', 'col-done', 't1', ['t1']);
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('a card dropped into a lane', () => {
  it('writes the arrangement alone, and asks nothing', async () => {
    const { board, move } = actions();
    await board.moveCardToColumn('col-todo', 'col-lane', 't1', ['t1']);
    expect(move).not.toHaveBeenCalled();
    expect(await arranges('col-lane')).toEqual(['t1']);
    expect((await row('TaskBlock', 't1')).status).toBe('todo');
  });
});

describe('a task made straight into a column', () => {
  it('is born in the first state that asks for nothing, and asks for the column it was made in', async () => {
    const { board, move } = actions();
    await board.addTaskToColumn('col-done', 'Ship it');
    const task = await made();
    expect(task.status).toBe('todo');
    expect(await arranges('col-done')).toEqual([]);
    expect(move).toHaveBeenCalledWith(task.id, { to: 'done', from: 'todo', column: 'col-done' });
  });

  it('is made in its column as before where that state asks for nothing', async () => {
    const { board, move } = actions();
    await board.addTaskToColumn('col-todo', 'Plan it');
    const task = await made();
    expect(task.status).toBe('todo');
    expect(await arranges('col-todo')).toEqual(['t1', task.id]);
    expect(move).not.toHaveBeenCalled();
  });
});
