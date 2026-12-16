/**
 * What the board fragment asks for, press by press: where the space's states ask for agreement, a
 * task's drop into a column bound to a state is a move of its state through the task workflow, and the
 * card is placed only once the move has happened; where they ask for none, and into a lane, the drop
 * writes the card's place and its column's state as one move; a task made into a column that asks for agreement is born in a
 * state that asks for nothing and then asks. What a move then writes, and what it only asks, is the
 * task workflow's (`taskMoves.test.ts`).
 *
 * The fragment's own handlers, resolved as the renderer resolves them, against a bag whose actions are
 * spies — so what is pinned is what `taskBoard` from `@we/template-kit` sends, not a copy of it.
 */
import { effectSummary } from '@we/entities';
import { CORE_OPERATIONS } from '@we/entities/manifest';
import { done, pending, resolveProp } from '@we/schema-shared';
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
  find((n) => n.type === 'we-button' && Array.isArray(n.children) && JSON.stringify(n.children).includes(label));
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

function bag(orders: Record<string, string[]> = {}, opts: { answer?: string; taskFlow?: string } = {}) {
  // What the workflows contract answers: done for a move that happened, pending while it waits.
  const moveRecord = vi.fn(async (..._args: unknown[]) =>
    opts.answer ? done({ outcome: opts.answer }) : pending('approvals', { outcome: 'waiting' }),
  );
  const withdrawRecord = vi.fn(async (..._args: unknown[]) => undefined);
  const rejectRecord = vi.fn(async (..._args: unknown[]) => undefined);
  const core = {
    moveCard: vi.fn(async () => undefined),
    arrangeColumn: vi.fn(async () => undefined),
    addTaskToColumn: vi.fn(async () => 'new-task'),
    removeBoardColumn: vi.fn(async () => undefined),
  };
  const stores = {
    workflows: { move: moveRecord, withdraw: withdrawRecord, reject: rejectRecord },
    ops: { core },
    vocabulary: {
      taskStates: STATES,
      offeredTaskStates: STATES,
      taskFlow: 'taskFlow' in opts ? opts.taskFlow : 'TaskStates',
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
  return { stores, moveRecord, withdrawRecord, rejectRecord, core };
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
  it('asks the task workflow for the move, and places nothing while it waits', async () => {
    const { stores, moveRecord, core } = bag({ 'col-done': [] });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-done', 't1', ['t1']));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'done');
    expect(core.moveCard).not.toHaveBeenCalled();
  });

  it('places the card where it landed once the move has happened, leaving its state to the run', async () => {
    const { stores, moveRecord, core } = bag({ 'col-done': [] }, { answer: 'moved' });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-done', 't1', ['t1']));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'done');
    expect(core.moveCard).toHaveBeenCalledWith({
      to: 'col-done',
      from: 'col-todo',
      card: 't1',
      ids: ['t1'],
      keepState: true,
    });
  });

  it('asks from Unplaced, and places it leaving no column', async () => {
    const { stores, moveRecord, core } = bag({ 'col-done': ['a'] }, { answer: 'already-there' });
    await fire(props(unplacedZone).onMoved, stores, context(), drop('unplaced', 'col-done', 't1', ['a', 't1']));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'done');
    expect(core.moveCard).toHaveBeenCalledWith({
      to: 'col-done',
      from: '',
      card: 't1',
      ids: ['a', 't1'],
      keepState: true,
    });
  });

  it('asks from the move menu, appending', async () => {
    const { stores, moveRecord, core } = bag({}, { answer: 'moved' });
    await fire(props(moveMenu).onSelect, stores, context({ col: { id: 'col-todo' }, card: { id: 't1' } }), {
      id: 'col-done',
    });
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'done');
    expect(core.moveCard).toHaveBeenCalledWith({ to: 'col-done', from: 'col-todo', card: 't1', keepState: true });
  });

  // Nothing to ask where the space's states ask for no agreement: the drop is the card's move.
  it('moves the card, state and place at once, where the space keeps no task workflow', async () => {
    const { stores, moveRecord, core } = bag({ 'col-done': [] }, { taskFlow: undefined });
    await fire(props(columnZone).onMoved, stores, context(), drop('col-todo', 'col-done', 't1', ['t1']));
    expect(moveRecord).not.toHaveBeenCalled();
    expect(core.moveCard).toHaveBeenCalledWith({ to: 'col-done', from: 'col-todo', card: 't1', ids: ['t1'] });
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

  it('is born in the first state that asks for nothing, arranged into the column it was made in, then asks for it', async () => {
    const { core, moveRecord } = await add({ id: 'col-done', slug: 'done' });
    expect(core.addTaskToColumn).toHaveBeenCalledWith(
      expect.objectContaining({ column: 'col-done', title: 'Ship it', status: 'todo' }),
    );
    // Arranged into the column it was made in, so it is there once the move is agreed.
    expect((core.addTaskToColumn.mock.calls[0] as unknown as [Node])[0]).not.toHaveProperty('arrange');
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 'new-task', 'done');
  });

  it('is made in its column, arranged, where that state asks for nothing', async () => {
    const { core, moveRecord } = await add({ id: 'col-todo', slug: 'todo' });
    expect(core.addTaskToColumn).toHaveBeenCalledWith(expect.objectContaining({ column: 'col-todo', status: 'todo' }));
    expect(moveRecord).not.toHaveBeenCalled();
  });
});

describe('a task waiting on a move', () => {
  const card = { id: 't1' };
  const wait = { to: 'done', canApprove: true, mine: true };

  it('agrees by asking for the same move', async () => {
    const { stores, moveRecord } = bag();
    await fire(props(button('Approve')).onClick, stores, context({ card, wait }));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'done');
  });

  it('takes the vote back through the workflow', async () => {
    const { stores, withdrawRecord } = bag();
    await fire(props(button('Withdraw')).onClick, stores, context({ card, wait }));
    expect(withdrawRecord).toHaveBeenCalledWith('TaskStates', 't1');
  });
});

describe('a task a conversation suggested moving', () => {
  const card = { id: 't1' };
  const wait = {
    to: 'dropped',
    canApprove: true,
    mine: false,
    suggested: true,
    note: 'Said to be a duplicate.',
    counted: 0,
    needs: 1,
    approverKind: '',
    approvers: [],
  };
  const words = (extra: Node = {}) => {
    const { stores } = bag();
    const line = find((n) => n.type === 'we-text' && JSON.stringify(n.children ?? []).includes('Suggested: move to'));
    const [text] = line.children as Node[];
    const ctx = context({ card, wait: { ...wait, ...extra } });
    return resolveProp(
      text,
      {
        ...stores,
        vocabulary: { ...stores.vocabulary, taskStates: [{ slug: 'dropped', name: 'Dropped' }], involvementKinds: [] },
        identity: { profiles: [] },
      },
      ctx,
    );
  };

  it('says it is a suggestion, to the state it names, instead of counting approvals', () => {
    expect(words()).toBe('Suggested: move to Dropped');
    expect(words({ suggested: false, counted: 1, needs: 2 })).toBe('To Dropped · 1 of 2');
  });

  it('shows the reason on its own line, only for a suggestion', () => {
    const line = find(
      (n) => n.type === '$if' && JSON.stringify(props(n).condition ?? null) === '{"$":"wait.suggested && wait.note"}',
    );
    const { stores } = bag();
    expect(resolveProp(props(line).condition, stores, context({ card, wait }))).toBeTruthy();
    expect(
      resolveProp(props(line).condition, stores, context({ card, wait: { ...wait, suggested: false } })),
    ).toBeFalsy();
    expect(JSON.stringify(props(line).then)).toContain('"wait.note"');
  });

  it('is accepted by asking for the same move', async () => {
    const { stores, moveRecord } = bag();
    await fire(props(button('Accept')).onClick, stores, context({ card, wait }));
    expect(moveRecord).toHaveBeenCalledWith('TaskStates', 't1', 'dropped');
  });

  it('is dismissed with a vote against the move', async () => {
    const { stores, rejectRecord, moveRecord } = bag();
    await fire(props(button('Dismiss')).onClick, stores, context({ card, wait }));
    expect(rejectRecord).toHaveBeenCalledWith('TaskStates', 't1', 'dropped');
    expect(moveRecord).not.toHaveBeenCalled();
  });

  it('offers Dismiss only where the viewer could accept', () => {
    const gate = find(
      (n) =>
        n.type === '$if' &&
        JSON.stringify(props(n).then ?? '').includes('Dismiss') &&
        !JSON.stringify(props(n).then ?? '').includes('$if'),
    );
    const { stores } = bag();
    expect(resolveProp(props(gate).condition, stores, context({ card, wait }))).toBe(true);
    expect(resolveProp(props(gate).condition, stores, context({ card, wait: { ...wait, canApprove: false } }))).toBe(
      false,
    );
    expect(resolveProp(props(gate).condition, stores, context({ card, wait: { ...wait, suggested: false } }))).toBe(
      false,
    );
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
