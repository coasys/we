/**
 * A record's state, read from its run: every row a read answers carries a governed record's state from
 * its run, a filter on the state is judged on the filled rows, and a live read is filled again when a
 * run moves. The store's side — which records are governed, and the move this agent just made — is
 * `taskMoves.test.ts`'s.
 */
import type { LivePage, LiveQuery, Snapshot } from '@we/query';
import { describe, expect, it } from 'vitest';

import { followRead } from '../src/shared/graphWatch';
import { fillStates, recordState, type RunStateSource, splitRead, withRunStates } from '../src/shared/runStates';

function source(runs: Record<string, string>) {
  const listeners = new Set<() => void>();
  const states = { ...runs };
  const src: RunStateSource = {
    fieldOf: (entity) => (entity === 'TaskBlock' ? 'status' : null),
    fields: () => ['status'],
    stateOf: (_dataset, record) => states[record],
    governs: () => Object.keys(states).length > 0,
    onChange: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const move = (record: string, state: string) => {
    states[record] = state;
    for (const listener of [...listeners]) listener();
  };
  return { src, move };
}

const ROWS = [
  { id: 't1', title: 'Governed', status: 'todo' },
  { id: 't2', title: 'Plain', status: 'todo' },
  { id: 't3', title: 'Plain done', status: 'done' },
];

describe('the read rule', () => {
  it('is the run’s state where there is one, otherwise the field’s', () => {
    expect(recordState('review', 'todo')).toBe('review');
    expect(recordState(null, 'todo')).toBe('todo');
    expect(recordState(undefined, '')).toBeUndefined();
  });

  it('fills a governed row and leaves the rest as the same objects', () => {
    const { src } = source({ t1: 'review' });
    const out = fillStates(ROWS, src, 'ds', 'status') as typeof ROWS;
    expect(out.map((r) => r.status)).toEqual(['review', 'todo', 'done']);
    expect(out[1]).toBe(ROWS[1]);
    // A row included under another, by the state fields governed kinds declare.
    const column = { id: 'c1', cards: [ROWS[0], ROWS[1]] };
    const [filled] = fillStates([column], src, 'ds', null) as [typeof column];
    expect(filled.cards.map((r) => r.status)).toEqual(['review', 'todo']);
    expect(fillStates([column], source({}).src, 'ds', null)[0]).toBe(column);
  });

  it('asks the backend without a top-level condition on the state, and judges it here', () => {
    expect(splitRead({ where: { status: 'done', title: 'x' }, limit: 2 }, 'status')).toEqual({
      query: { where: { title: 'x' } },
      condition: { status: 'done' },
      limit: 2,
    });
    // Inside a combinator, the backend reads the field.
    const nested = { where: { OR: [{ status: 'done' }] } };
    expect(splitRead(nested, 'status')).toEqual({ query: nested });
    expect(splitRead({ where: { title: 'x' } }, 'status')).toEqual({ query: { where: { title: 'x' } } });
  });
});

/** A class whose reads answer from rows, filtering by equality the way a backend reads stored fields. */
function backend(rows: typeof ROWS) {
  const asked: unknown[] = [];
  const matching = (query?: { where?: Record<string, unknown>; limit?: number }) => {
    asked.push(query);
    const where = query?.where ?? {};
    const found = rows.filter((row) => Object.entries(where).every(([k, v]) => (row as never)[k] === v));
    return query?.limit ? found.slice(0, query.limit) : found;
  };
  const cls = {
    findAll: (_d: unknown, query?: { where?: Record<string, unknown> }) => Promise.resolve(matching(query)),
    findOne: (_d: unknown, query?: { where?: Record<string, unknown> }) => Promise.resolve(matching(query)[0] ?? null),
    query: (_d: unknown, query?: { where?: Record<string, unknown>; limit?: number }): LiveQuery<LivePage<unknown>> => {
      const page = { results: matching(query) } as unknown as LivePage<unknown>;
      const snapshot: Snapshot<LivePage<unknown>> = { status: 'ready', data: page, initial: true } as never;
      return {
        first: Promise.resolve(page),
        getSnapshot: () => snapshot,
        subscribe: (fn) => (fn(snapshot), () => undefined),
        dispose: () => undefined,
      };
    },
  };
  return { cls, asked };
}

describe('withRunStates', () => {
  it('finds a governed record by its run’s state, and not by its stale field', async () => {
    const { src } = source({ t1: 'done' });
    const { cls, asked } = backend(ROWS);
    const Read = withRunStates(src, cls, ['TaskBlock']);
    const ids = async (query: Record<string, unknown>) =>
      ((await Read.findAll('ds', query)) as { id: string }[]).map((r) => r.id);
    expect(await ids({ where: { status: 'done' } })).toEqual(['t1', 't3']);
    expect(await ids({ where: { status: 'todo' } })).toEqual(['t2']);
    expect(await ids({ where: { status: 'done' }, limit: 1 })).toEqual(['t1']);
    expect(asked.at(-1)).toEqual({});
  });

  it('reads straight through where nothing is governed', async () => {
    const { cls, asked } = backend(ROWS);
    const Read = withRunStates(source({}).src, cls, ['TaskBlock']);
    expect(await Read.findAll('ds', { where: { status: 'done' } })).toEqual([ROWS[2]]);
    expect(asked).toEqual([{ where: { status: 'done' } }]);
  });

  it('fills a live read again when a run moves', async () => {
    const { src, move } = source({ t1: 'review' });
    const { cls } = backend(ROWS);
    const live = withRunStates(src, cls, ['TaskBlock']).query('ds', { where: { status: 'review' } });
    expect(((await live.first) as LivePage<{ id: string }>).results.map((r) => r.id)).toEqual(['t1']);
    const seen: string[][] = [];
    live.subscribe((snap) => seen.push(((snap.data as LivePage<{ id: string }>)?.results ?? []).map((r) => r.id)));
    move('t2', 'review');
    expect(seen).toEqual([['t1'], ['t1', 't2']]);
    live.dispose();
  });

  it('fills a live read opened before any run was known, once the runs arrive', async () => {
    const { src, move } = source({});
    const { cls } = backend(ROWS);
    const live = withRunStates(src, cls, ['TaskBlock']).query('ds');
    const seen: string[][] = [];
    live.subscribe((snap) =>
      seen.push(((snap.data as LivePage<{ status: string }>)?.results ?? []).map((r) => r.status)),
    );
    move('t1', 'done');
    expect(seen).toEqual([
      ['todo', 'todo', 'done'],
      ['done', 'todo', 'done'],
    ]);
    live.dispose();
  });

  it('judges a live read’s condition on the state here once the runs arrive, not before', async () => {
    const { src, move } = source({});
    const { cls, asked } = backend(ROWS);
    const live = withRunStates(src, cls, ['TaskBlock']).query('ds', { where: { status: 'done' }, limit: 5 });
    const seen: string[][] = [];
    live.subscribe((snap) => seen.push(((snap.data as LivePage<{ id: string }>)?.results ?? []).map((r) => r.id)));
    expect(asked).toEqual([{ where: { status: 'done' }, limit: 5 }]);
    move('t1', 'done');
    expect(seen).toEqual([['t3'], ['t1', 't3']]);
    move('t1', 'review');
    expect(seen.at(-1)).toEqual(['t3']);
    expect(asked).toHaveLength(2);
    live.dispose();
    move('t2', 'done');
    expect(seen).toHaveLength(3);
  });

  it('says a page filled again is a change, and says nothing of a run that moves none of its rows', () => {
    const { src, move } = source({});
    const { cls } = backend(ROWS);
    const live = withRunStates(src, cls, ['TaskBlock']).query('ds');
    const initial: boolean[] = [];
    live.subscribe((snap) => initial.push(Boolean(snap.initial)));
    move('t1', 'done');
    move('elsewhere', 'done');
    move('t1', 'done');
    expect(initial).toEqual([true, false]);
    live.dispose();
  });

  it('has the canvas read again when a run moves one of the records it drew', async () => {
    const { src, move } = source({});
    const { cls } = backend(ROWS);
    const changes: unknown[] = [];
    const stop = followRead(withRunStates(src, cls, ['TaskBlock']).query('ds'), {
      seen: () => ROWS.map((row) => row.id),
      onChange: (page) => changes.push((page.results as { status: string }[])[0].status),
      onError: () => undefined,
    });
    expect(changes).toEqual([]);
    move('t1', 'done');
    expect(changes).toEqual(['done']);
    stop();
  });
});
