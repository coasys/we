/**
 * What the board fragment asks for, press by press: a task's drop into a column bound to a state is a
 * move of its state through the task workflow, with the board's arrangement alongside; a drop into a
 * lane writes the card's place alone; a task made into a column that asks for agreement is born in a
 * state that asks for nothing and then asks. What a move then writes, and what it only asks, is the
 * task workflow's (`taskMoves.test.ts`).
 *
 * The fragment's own handlers, resolved as the renderer resolves them, against a bag whose actions are
 * spies — so what is pinned is what `taskBoard` from `@we/template-kit` sends, not a copy of it.
 */
import { effectSummary } from '@we/entities';
import { CORE_OPERATIONS } from '@we/entities/manifest';
import { resolveProp } from '@we/schema-shared';
import { taskBoard } from '@we/template-kit';
import { describe, expect, it, vi } from 'vitest';

import { operationSurface } from '../src/shared/registries/operationGroups';
import { entryFor } from '../src/shared/sources/entryFor';

type Node = Record<string, unknown>;

const BOARD = taskBoard({ boardId: { $: 'local.boardId' }, empty: { type: 'we-text', children: ['Empty'] } });

/** Every object in the fragment, depth first. */
function* walk(value: unknown): Generator<Node> {
  if (Array.isArray(value)) for (const entry of value) yield* walk(entry);
  else if (value && typeof value === 'object') {
    yield value as Node;
    for (const entry of Object.values(value)) yield* walk(entry);
  }
}
const find = (test: (node: Node) => boolean): Node => {
  for (const node of walk(BOARD)) if (test(node)) return node;
  throw new Error('not in the fragment');
};
const props = (node: Node) => (node.props ?? {}) as Node;

/** The sortable every column's cards sit in, and Unplaced's. */
const columnZone = find((n) => n.type === 'we-sortable' && JSON.stringify(props(n).zone) === '{"$":"col.id"}');
const unplacedZone = find((n) => n.type === 'we-sortable' && props(n).zone === 'unplaced');
const moveMenu = find((n) => n.type === 'DropdownMenu' && props(n).triggerTitle === 'Move this card');
const columnMenu = find((n) => n.type === 'DropdownMenu' && props(n).triggerTitle === 'Column options');
const button = (label: string) =>
  find((n) => n.type === 'we-button' && Array.isArray(n.children) && n.children.includes(label));
/** The add modal's submit: the handler on its primary button. */
const addSubmit = find(
  (n) =>
    n.type === 'we-button' &&
    JSON.stringify(props(n).onClick ?? '').includes('ops.core.addTaskToColumn') &&
    !JSON.stringify(props(n).onClick).includes('$touch'),
);

const STATES = [
  { slug: 'todo', name: 'To do', approvals: 1, approverKind: '', evidence: [] },
  { slug: 'done', name: 'Done', approvals: 2, approverKind: '', evidence: [] },
];
const COLUMNS = [
  { id: 'col-todo', slug: 'todo' },
  { id: 'col-done', slug: 'done' },
  { id: 'col-lane', title: 'Thursday' },
];

function bag(orders: Record<string, string[]> = {}) {
  const moveRecord = vi.fn(async () => 'waiting');
  const withdrawRecord = vi.fn(async () => undefined);
  const core = {
    moveCard: vi.fn(async () => undefined),
    arrangeColumn: vi.fn(async () => undefined),
    addTaskToColumn: vi.fn(async () => 'new-task'),
    removeBoardColumn: vi.fn(async () => undefined),
  };
  const stores = {
    workflowStore: { moveRecord, withdrawRecord },
    ops: { core },
    spaceStore: {
      taskStates: STATES,
      offeredTaskStates: STATES,
      taskWorkflowEnabled: true,
    },
    $me: () => ({ did: 'did:test:me' }),
    $sources: {
      // The board as `arrangedBoard` works it out, reduced to the one answer a drop reads.
      arrangedBoard: () => ({
        contents: Object.fromEntries(Object.entries(orders).map(([id, order]) => [id, { order }])),
      }),
      entryFor,
    },
  };
  return { stores, moveRecord, withdrawRecord, core };
}

const context = (extra: Node = {}) => ({
  $local: { columns: () => COLUMNS, boardId: () => 'board' },
  ...extra,
});

/** Resolve a handler as the renderer does, fire it, and let what it settles run. */
async function fire(handler: unknown, stores: Node, ctx: Node, arg?: unknown) {
  const resolved = resolveProp(handler, stores, ctx) as ((arg?: unknown) => unknown) | ((arg?: unknown) => unknown)[];
  for (const fn of Array.isArray(resolved) ? resolved : [resolved]) fn(arg);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const drop = (from: string, to: string, id: string, ids: string[]) => ({ detail: { from, to, id, ids } });

describe('a task dropped into a column bound to a state', () => {
  it('asks the task workflow for the move, with the column it joins, the one it leaves and where it landed', async () => {
    const { stores, moveRecord, core } = bag({ 'col-done': [] });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-done', 't1', ['t1']));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', {
      to: 'done',
      column: 'col-done',
      leave: 'col-todo',
      ids: ['t1'],
    });
    expect(core.moveCard).not.toHaveBeenCalled();
  });

  it('asks from Unplaced with no column to leave', async () => {
    const { stores, moveRecord } = bag({ 'col-done': ['a'] });
    await fire(props(unplacedZone).onMoved, stores, context(), drop('unplaced', 'col-done', 't1', ['a', 't1']));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', {
      to: 'done',
      column: 'col-done',
      leave: '',
      ids: ['a', 't1'],
    });
  });

  it('asks from the move menu, appending', async () => {
    const { stores, moveRecord } = bag();
    await fire(props(moveMenu).onSelect, stores, context({ col: { id: 'col-todo' }, card: { id: 't1' } }), {
      id: 'col-done',
    });
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', { to: 'done', column: 'col-done', leave: 'col-todo' });
  });
});

describe('a card dropped into a lane', () => {
  it('writes its place alone, leaving the column it came from', async () => {
    const { stores, moveRecord, core } = bag({ 'col-lane': ['a'] });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-lane', 't1', ['t1', 'a']));
    expect(moveRecord).not.toHaveBeenCalled();
    expect(core.moveCard).toHaveBeenCalledWith({ to: 'col-lane', from: 'col-todo', card: 't1', ids: ['t1', 'a'] });
  });

  // The card leaves its old column as a move, never held by none, so the host does not confirm a drag.
  it('is not a write the host asks about', () => {
    expect(operationSurface(effectSummary(CORE_OPERATIONS.moveCard)).destructive).toBe(false);
  });

  it('places it, leaving no column, when it comes from Unplaced', async () => {
    const { stores, core } = bag({ 'col-lane': ['a'] });
    await fire(props(unplacedZone).onMoved, stores, context(), drop('unplaced', 'col-lane', 't1', ['a', 't1']));
    expect(core.arrangeColumn).not.toHaveBeenCalled();
    expect(core.moveCard).toHaveBeenCalledWith({ to: 'col-lane', from: '', card: 't1', ids: ['a', 't1'] });
  });
});

/*
  A column showing only some of its cards — people hidden, or one person's row — reports only those.
  The card is seated in the column's whole order beside the card it was dropped next to, and every card
  the reader could not see keeps its place.
*/
describe('a drop into a column showing part of itself', () => {
  const landed = async (shown: string[]) => {
    const { stores, core } = bag({ 'col-lane': ['a', 'h', 'b'] });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-lane', 'x', shown));
    return (core.moveCard.mock.calls[0] as unknown as [{ ids: string[] }])[0].ids;
  };

  it('seats the card right after the visible card it was dropped under', async () => {
    expect(await landed(['a', 'x', 'b'])).toEqual(['a', 'x', 'h', 'b']);
  });

  it('seats it right before the visible card it was dropped above, when it lands first', async () => {
    expect(await landed(['x', 'b'])).toEqual(['a', 'h', 'x', 'b']);
  });

  it('puts it at the end of a column that showed nothing', async () => {
    expect(await landed(['x'])).toEqual(['a', 'h', 'b', 'x']);
  });

  it('is the order shown when the column shows all of itself', async () => {
    expect(await landed(['a', 'h', 'x', 'b'])).toEqual(['a', 'h', 'x', 'b']);
  });
});

describe('a task made straight into a column', () => {
  const add = async (col: Node) => {
    const { stores, core, moveRecord } = bag();
    const ctx = context({ col, $local: { ...context().$local, addTitle: () => 'Ship it' } });
    await fire(props(addSubmit).onClick, stores, ctx);
    return { core, moveRecord };
  };

  it('is born unarranged in the first state that asks for nothing, then asks for the column it was made in', async () => {
    const { core, moveRecord } = await add({ id: 'col-done', slug: 'done' });
    expect(core.addTaskToColumn).toHaveBeenCalledWith(
      expect.objectContaining({ column: 'col-done', title: 'Ship it', status: 'todo', arrange: false }),
    );
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 'new-task', { to: 'done', from: 'todo', column: 'col-done' });
  });

  it('is made in its column, arranged, where that state asks for nothing', async () => {
    const { core, moveRecord } = await add({ id: 'col-todo', slug: 'todo' });
    expect(core.addTaskToColumn).toHaveBeenCalledWith(
      expect.objectContaining({ column: 'col-todo', status: 'todo', arrange: true }),
    );
    expect(moveRecord).not.toHaveBeenCalled();
  });
});

describe('a task waiting on a move', () => {
  const card = { id: 't1' };
  const wait = { to: 'done', canApprove: true, mine: true };

  it('agrees by asking for the same move', async () => {
    const { stores, moveRecord } = bag();
    await fire(props(button('Approve')).onClick, stores, context({ card, wait }));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', { to: 'done' });
  });

  it('takes the vote back through the workflow', async () => {
    const { stores, withdrawRecord } = bag();
    await fire(props(button('Withdraw')).onClick, stores, context({ card, wait }));
    expect(withdrawRecord).toHaveBeenCalledWith('TaskStates', 't1');
  });
});

describe('removing a column', () => {
  it('is the operation, with the board and the column', async () => {
    const { stores, core } = bag();
    await fire(props(columnMenu).onSelect, stores, context({ col: { id: 'col-lane' } }), { id: 'remove' });
    expect(core.removeBoardColumn).toHaveBeenCalledWith({ board: 'board', column: 'col-lane' });
  });
});

describe('entryFor', () => {
  it('starts a task where nothing is asked, and says it must ask for a state that asks', () => {
    expect(entryFor({ to: 'done', states: STATES, enabled: true })).toEqual({ asks: true, state: 'todo' });
    expect(entryFor({ to: 'todo', states: STATES, enabled: true })).toEqual({ asks: false, state: 'todo' });
  });

  it('asks for nothing where the space’s states are not a workflow', () => {
    expect(entryFor({ to: 'done', states: STATES, enabled: false })).toEqual({ asks: false, state: 'done' });
    expect(entryFor({ to: '', states: STATES, enabled: true })).toEqual({ asks: false, state: '' });
  });
});
