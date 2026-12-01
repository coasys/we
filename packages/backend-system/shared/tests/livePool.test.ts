/**
 * The pool of live reads, replayed from its recorded vectors (`vectors/livePool.json`).
 *
 * Each vector is a script against a backend whose handles the script drives: readers open views,
 * the backend answers or fails, readers let go, time passes. What it records is what a second
 * implementation must reproduce — how many handles the backend was asked to open and to dispose
 * after every step, and what each view delivered, at which step.
 *
 *   pnpm --filter @we/backend-shared record:live-pool
 *
 * rewrites the vectors from the cases below; a change that alters an answer fails here until it is
 * run again and the diff is reviewed as the behaviour change it is.
 *
 * The runner hands the pool a fresh wrapper round the backend's class and a fresh dataset handle on
 * every open, as a host that wraps a class per lookup does: a question is known by what is asked,
 * never by the objects asking it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createLiveView, type LivePage, type LiveQuery, type QueryOptions } from '@we/query';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it, vi } from 'vitest';

import { createLivePool, frozenInDev, type LivePoolTimers, pooledReads } from '../src/livePool';

type Row = Record<string, unknown> & { id: string };

/** How a reader adapts the shared rows above the pool: fields it adds, and which rows it keeps. */
interface Reader {
  set?: Record<string, unknown>;
  only?: Record<string, unknown>;
}

type Step =
  | { open: string; entities: string[]; dataset: string; options: QueryOptions; reader?: string }
  | { emit: number; rows: Row[] }
  | { fail: number; error: string }
  | { release: string }
  | { flush: true }
  | { tick: number }
  | { reopenAll: true }
  | { dispose: true };

interface Delivery {
  step: number;
  status: 'ready' | 'error';
  initial: boolean;
  rows?: Row[];
  error?: string;
}

interface Expected {
  /** After each step: handles the backend opened and disposed so far, and the questions held. */
  after: { backendOpens: number; backendDisposes: number; size: number }[];
  views: Record<string, { deliveries: Delivery[]; first: { resolved: Row[] } | { rejected: string } | 'pending' }>;
}

interface Case {
  name: string;
  pool: { releaseGraceMs: number; backoffMs?: number[] };
  readers?: Record<string, Reader>;
  steps: Step[];
}

type Vector = Case & { expected: Expected };

const VECTORS = new URL('../vectors/livePool.json', import.meta.url);

/** Every pending microtask, and those they queue, run. */
const drain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Timers on a clock the script moves. */
function scriptedTimers() {
  let now = 0;
  let next = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: LivePoolTimers = {
    setTimeout: (fn, ms) => {
      const id = ++next;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => void pending.delete(id as number),
  };
  /** Move the clock on, running each timer that falls due in order, with its microtasks after it. */
  const tick = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = [...pending.entries()]
        .filter(([, timer]) => timer.at <= until)
        .sort(([a, x], [b, y]) => x.at - y.at || a - b)[0];
      if (!due) break;
      pending.delete(due[0]);
      now = due[1].at;
      due[1].fn();
      await drain();
    }
    now = until;
    await drain();
  };
  return { timers, tick };
}

const adapt = (rows: Row[], reader: Reader | undefined): Row[] =>
  rows
    .filter((row) => Object.entries(reader?.only ?? {}).every(([key, value]) => row[key] === value))
    .map((row) => (reader?.set ? { ...row, ...reader.set } : row));

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function run(vector: Case): Promise<Expected> {
  const { timers, tick } = scriptedTimers();
  const pool = createLivePool({
    releaseGraceMs: vector.pool.releaseGraceMs,
    ...(vector.pool.backoffMs ? { backoffMs: vector.pool.backoffMs } : {}),
    datasetKey: (handle) => (handle as { uuid: string }).uuid,
    timers,
  });

  const handles: ReturnType<typeof createLiveView<LivePage<Row>>>[] = [];
  let backendDisposes = 0;
  const backend = {
    query: (_dataset: unknown, _options: QueryOptions) => {
      const handle = createLiveView<LivePage<Row>>(() => (backendDisposes += 1));
      handles.push(handle);
      return handle.live;
    },
  };

  const views = new Map<string, LiveQuery<LivePage<Row>>>();
  const expected: Expected = { after: [], views: {} };
  let step = 0;

  for (const [index, each] of vector.steps.entries()) {
    step = index;
    if ('open' in each) {
      const reader = each.reader ? vector.readers?.[each.reader] : undefined;
      const wrapper = { query: (dataset: unknown, options: QueryOptions) => backend.query(dataset, options) };
      const view = pool.query<Row>(wrapper, each.entities, { uuid: each.dataset }, each.options);
      views.set(each.open, view);
      const record: Expected['views'][string] = { deliveries: [], first: 'pending' };
      expected.views[each.open] = record;
      view.subscribe((snapshot) => {
        if (snapshot.status === 'ready') {
          record.deliveries.push({
            step,
            status: 'ready',
            initial: snapshot.initial,
            rows: adapt(snapshot.data!.results, reader),
          });
        } else if (snapshot.status === 'error') {
          record.deliveries.push({ step, status: 'error', initial: false, error: message(snapshot.error) });
        }
      });
      view.first.then(
        (page) => (record.first = { resolved: adapt(page.results, reader) }),
        (error: unknown) => (record.first = { rejected: message(error) }),
      );
    } else if ('emit' in each) handles[each.emit].offer({ results: each.rows });
    else if ('fail' in each) handles[each.fail].fail(new Error(each.error));
    else if ('release' in each) views.get(each.release)!.dispose();
    else if ('flush' in each) await drain();
    else if ('tick' in each) await tick(each.tick);
    else if ('reopenAll' in each) pool.reopenAll();
    else if ('dispose' in each) pool.dispose();
    expected.after.push({ backendOpens: handles.length, backendDisposes, size: pool.size() });
  }
  await drain();
  return expected;
}

// ── The cases ───────────────────────────────────────────────────────────────────────────────────

const open = (view: string, options: QueryOptions = { where: { status: 'open' } }, more: Partial<Step> = {}): Step =>
  ({ open: view, entities: ['Task'], dataset: 'space', options, ...more }) as Step;
const flush: Step = { flush: true };
const t1 = { id: 't1', done: false };
const t2 = { id: 't2', done: true };
const t3 = { id: 't3', done: false };

const cases: Case[] = [
  {
    name: 'two readers asking one question, its keys written in a different order, share one subscription',
    pool: { releaseGraceMs: 0 },
    steps: [
      open('a', { where: { status: 'open' }, order: { createdAt: 'asc' } }),
      open('b', { order: { createdAt: 'asc' }, where: { status: 'open' } }),
      { emit: 0, rows: [t1] },
      flush,
      { emit: 0, rows: [t1, t2] },
      flush,
    ],
  },
  {
    name: 'one question about two datasets is two subscriptions',
    pool: { releaseGraceMs: 0 },
    steps: [
      open('a'),
      open('b', undefined, { dataset: 'other' }),
      { emit: 0, rows: [t1] },
      { emit: 1, rows: [t2] },
      flush,
    ],
  },
  {
    name: 'a question over several entities is one question whichever order it names them in',
    pool: { releaseGraceMs: 0 },
    steps: [
      open('a', undefined, { entities: ['Task', 'Note'] }),
      open('b', undefined, { entities: ['Note', 'Task'] }),
      { emit: 0, rows: [t1] },
      flush,
    ],
  },
  {
    name: 'two readers of one class with their own adaptations share a subscription and each see their own rows',
    pool: { releaseGraceMs: 0 },
    readers: { renderer: { set: { __subjectClass: 'Task' } }, store: { only: { done: false } } },
    steps: [
      open('renderer', undefined, { reader: 'renderer' }),
      open('store', undefined, { reader: 'store' }),
      { emit: 0, rows: [t1, t2] },
      flush,
      { emit: 0, rows: [t1, t2, t3] },
      flush,
    ],
  },
  {
    name: 'a reader joining an answered question gets the answer on a microtask, as its own first',
    pool: { releaseGraceMs: 0 },
    steps: [open('a'), { emit: 0, rows: [t1] }, flush, open('late'), flush],
  },
  {
    name: 'one reader letting go leaves the question live for the others, and the last one ends it',
    pool: { releaseGraceMs: 0 },
    steps: [
      open('inspector'),
      open('board'),
      { emit: 0, rows: [] },
      flush,
      { release: 'inspector' },
      flush,
      { emit: 0, rows: [t1] },
      flush,
      { release: 'board' },
      flush,
    ],
  },
  {
    name: 'with no grace, a question let go of and asked again in one pass keeps its subscription',
    pool: { releaseGraceMs: 0 },
    steps: [open('a'), { emit: 0, rows: [t1] }, flush, { release: 'a' }, open('b'), flush],
  },
  {
    name: 'a question let go of before it answered is ended, and the next reader opens it afresh',
    pool: { releaseGraceMs: 0 },
    steps: [open('a'), { release: 'a' }, flush, open('b'), { emit: 1, rows: [t1] }, flush],
  },
  {
    name: 'a question nobody holds is kept for its grace, and asking within it keeps the subscription',
    pool: { releaseGraceMs: 1500 },
    steps: [
      open('panel'),
      { emit: 0, rows: [t1] },
      flush,
      { release: 'panel' },
      { tick: 1000 },
      open('remounted'),
      flush,
      { tick: 1000 },
      { release: 'remounted' },
      { tick: 1499 },
      { tick: 1 },
    ],
  },
  {
    name: 'once the grace runs out the subscription ends, and the next reader opens it afresh',
    pool: { releaseGraceMs: 1500 },
    steps: [
      open('a'),
      { emit: 0, rows: [t1] },
      flush,
      { release: 'a' },
      { tick: 1500 },
      open('b'),
      { emit: 1, rows: [t1, t3] },
      flush,
    ],
  },
  {
    name: 'a failed open errors the views with nothing yet, is opened again on the backoff, and every view recovers',
    pool: { releaseGraceMs: 0, backoffMs: [1000, 2000] },
    steps: [
      open('a'),
      open('b'),
      { fail: 0, error: 'The backend could not be reached' },
      flush,
      { tick: 999 },
      { tick: 1 },
      { fail: 1, error: 'Still unreachable' },
      flush,
      { tick: 2000 },
      open('joiner'),
      flush,
      { emit: 2, rows: [t1] },
      flush,
      { emit: 2, rows: [t1, t3] },
      flush,
    ],
  },
  {
    name: 'a failed question nobody holds is dropped at once, and the next reader opens it afresh',
    pool: { releaseGraceMs: 1500, backoffMs: [1000] },
    steps: [
      open('a'),
      { fail: 0, error: 'The backend could not be reached' },
      flush,
      { release: 'a' },
      { tick: 5000 },
      open('b'),
      { emit: 1, rows: [t1] },
      flush,
    ],
  },
  {
    name: 'a question that fails while kept for its grace is dropped, not opened again',
    pool: { releaseGraceMs: 1500, backoffMs: [1000] },
    steps: [open('a'), { release: 'a' }, { fail: 0, error: 'Gone' }, flush, { tick: 5000 }],
  },
  {
    name: 'reopening every question keeps each view on its last page until the new one lands',
    pool: { releaseGraceMs: 0 },
    steps: [open('a'), { emit: 0, rows: [t1] }, flush, { reopenAll: true }, flush, { emit: 1, rows: [t1, t2] }, flush],
  },
  {
    name: 'a re-open that fails leaves the views on their last page, and is tried again on the backoff',
    pool: { releaseGraceMs: 0, backoffMs: [1000] },
    steps: [
      open('a'),
      { emit: 0, rows: [t1] },
      flush,
      { reopenAll: true },
      { fail: 1, error: 'Reconnecting' },
      flush,
      { tick: 1000 },
      { emit: 2, rows: [t1, t2] },
      flush,
    ],
  },
  {
    name: 'disposing the pool ends every subscription, whoever holds a view',
    pool: { releaseGraceMs: 1500 },
    steps: [
      open('answered'),
      open('waiting', { where: { status: 'done' } }),
      { emit: 0, rows: [t1] },
      flush,
      { dispose: true },
      flush,
      { release: 'answered' },
      { tick: 1500 },
    ],
  },
];

// ── Recording and replaying ────────────────────────────────────────────────────────────────────

if (process.env.WE_RECORD_VECTORS) {
  describe('recording the live pool vectors', () => {
    it('writes vectors/livePool.json', async () => {
      const vectors: Vector[] = [];
      for (const each of cases) vectors.push({ ...each, expected: await run(each) });
      const file = fileURLToPath(VECTORS);
      writeFileSync(file, await format(JSON.stringify(vectors), { ...(await resolveConfig(file)), filepath: file }));
    });
  });
} else {
  const vectors = JSON.parse(readFileSync(VECTORS, 'utf8')) as Vector[];

  describe('the recorded vectors', () => {
    it('cover every case here', () => {
      expect(vectors.map((v) => v.name)).toEqual(cases.map((c) => c.name));
    });

    it.each(vectors.map((vector) => [vector.name, vector] as const))('%s', async (_name, vector) => {
      expect(await run(vector)).toEqual(vector.expected);
    });
  });
}

// ── What a vector cannot say ───────────────────────────────────────────────────────────────────

describe('the pool', () => {
  const timers: LivePoolTimers = { setTimeout: () => 0, clearTimeout: () => undefined };
  const backend = () => {
    const handles: ReturnType<typeof createLiveView<LivePage<Row>>>[] = [];
    return {
      handles,
      query: vi.fn((_dataset: unknown, _options: QueryOptions) => {
        const handle = createLiveView<LivePage<Row>>(() => undefined);
        handles.push(handle);
        return handle.live;
      }),
    };
  };

  it('keeps delivering to the other readers when one reader throws', async () => {
    const pool = createLivePool({ releaseGraceMs: 0, datasetKey: () => 'space', timers });
    const raw = backend();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    pool.query(raw, ['Task'], {}, {}).subscribe(() => {
      throw new Error('first reader');
    });
    const heard = vi.fn();
    pool.query(raw, ['Task'], {}, {}).subscribe(heard);
    raw.handles[0].offer({ results: [t1] });
    await drain();
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ status: 'ready', data: { results: [t1] } }));
    quiet.mockRestore();
  });

  it('says a backend that throws on open has failed after the reader’s call returns, never inside it', async () => {
    const pool = createLivePool({ releaseGraceMs: 0, datasetKey: () => 'space', timers });
    const raw = {
      query: () => {
        throw new Error('The backend could not be reached');
      },
    };
    const live = pool.query(raw, ['Task'], {}, {});
    // Nothing said yet: the reader has not had the chance to listen.
    expect(live.getSnapshot().status).not.toBe('error');
    const heard = vi.fn();
    live.subscribe(heard);
    await expect(live.first).rejects.toThrow('The backend could not be reached');
    expect(heard).toHaveBeenCalledWith(expect.objectContaining({ status: 'error' }));
    pool.dispose();
  });

  it('gives a question whose options cannot be written as JSON a subscription of its own', () => {
    const pool = createLivePool({ releaseGraceMs: 0, datasetKey: () => 'space', timers });
    const raw = backend();
    const looped: Record<string, unknown> = {};
    looped.self = looped;
    pool.query(raw, ['Task'], {}, { where: looped });
    pool.query(raw, ['Task'], {}, { where: looped });
    expect(raw.query).toHaveBeenCalledTimes(2);
    expect(pool.size()).toBe(2);
    pool.dispose();
    expect(pool.size()).toBe(0);
  });

  it('pools a class through `pooledReads` and leaves everything else on it as it was', () => {
    const pool = createLivePool({ releaseGraceMs: 0, datasetKey: () => 'space', timers });
    const raw = backend();
    const Task = Object.assign(raw, { findAll: vi.fn(() => Promise.resolve([t1])), className: 'Task' });
    const pooled = pooledReads(pool, Task, ['Task']);
    pooled.query({}, {});
    pooled.query({}, {});
    expect(raw.query).toHaveBeenCalledTimes(1);
    void pooled.findAll();
    expect(Task.findAll).toHaveBeenCalledTimes(1);
    expect(pooled.className).toBe('Task');
  });

  it("freezes a view's rows as they are handed out, in place, in a development build", async () => {
    const rows = [{ id: 'a', tags: ['x'] }];
    const page = { results: rows };
    const view = createLiveView<LivePage<(typeof rows)[number]>>(() => undefined);
    const handed = frozenInDev(view.live);
    const seen: unknown[] = [];
    handed.subscribe((snapshot) => seen.push(snapshot.data));
    view.offer(page);

    expect(await handed.first).toBe(page);
    expect(seen).toEqual([page]);
    expect(Object.isFrozen(rows)).toBe(true);
    expect(Object.isFrozen(rows[0])).toBe(true);
    // Each row, not what it holds.
    expect(Object.isFrozen(rows[0].tags)).toBe(false);
    expect(() => {
      (rows[0] as { id: string }).id = 'b';
    }).toThrow(TypeError);
    // The snapshot passes on as the same object, as the contract asks.
    expect(handed.getSnapshot()).toBe(view.live.getSnapshot());
  });
});
