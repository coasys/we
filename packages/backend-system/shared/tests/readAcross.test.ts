/**
 * A read across datasets, replayed from its recorded vectors (`vectors/readAcross.json`).
 *
 * Each vector is a script against a host whose parts the script drives: the parts are set, each
 * dataset answers or fails, a part read once is told to read again. What it records is what a
 * second implementation must reproduce — every result the read delivered, at which step, and what
 * the backend was asked: which parts it opened, which once-read parts it read, and which handles it
 * let go of.
 *
 *   pnpm --filter @we/backend-shared record:vectors
 *
 * rewrites the vectors from the cases below; a change that alters an answer fails here until it is
 * run again and the diff is reviewed as the behaviour change it is.
 *
 * The runner hands the read fresh dataset handles on every `setParts`, as a host rebuilding its
 * parts from its list of datasets does: a part is known by its key and what it asks, never by the
 * objects describing it.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createLiveQuery, createLiveView, type LivePage, type QueryOptions } from '@we/query';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';

import { type AcrossPartSpec, type AcrossResult, readAcross } from '../src/queryAcross';

type Row = Record<string, unknown> & { id: string };

/** A part as a vector writes it: its dataset is named by the key. */
interface PartStep {
  key: string;
  entity: string;
  options: QueryOptions;
  live: boolean;
}

type Step =
  | { setParts: PartStep[] }
  | { emit: string; rows: Row[] }
  | { failPart: string; error: string }
  | { trigger: string }
  | { flush: true };

/** What the backend was asked, in order. `read` is a part read once being read, its opening read included. */
type BackendEvent =
  { step: number; open: string; live: boolean } | { step: number; read: string } | { step: number; dispose: string };

interface Expected {
  /** Every result the read delivered; step -1 is the one it opened on, before any step ran. */
  results: { step: number; initial: boolean; result: AcrossResult<Row> }[];
  backend: BackendEvent[];
}

interface Case {
  name: string;
  steps: Step[];
}

type Vector = Case & { expected: Expected };

const VECTORS = new URL('../vectors/readAcross.json', import.meta.url);

/** Every pending microtask, and those they queue, run. */
const drain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** One part as the backend holds it: a live handle it feeds, or a once read it answers. */
type Handle =
  | { live: true; feed: ReturnType<typeof createLiveView<LivePage<Row>>> }
  | {
      live: false;
      pending: { resolve: (page: LivePage<Row>) => void; reject: (error: Error) => void }[];
      fire: (() => void) | null;
    };

async function run(vector: Case): Promise<Expected> {
  const expected: Expected = { results: [], backend: [] };
  const handles = new Map<string, Handle>();
  let step = -1;

  const open = (part: AcrossPartSpec) => {
    const key = (part.dataset as { uuid: string }).uuid;
    expected.backend.push({ step, open: key, live: part.live });
    if (part.live) {
      const feed = createLiveView<LivePage<Row>>(() => expected.backend.push({ step, dispose: key }));
      handles.set(key, { live: true, feed });
      return feed.live;
    }
    const handle: Handle = { live: false, pending: [], fire: null };
    handles.set(key, handle);
    return createLiveQuery<LivePage<Row>>({
      read: () => {
        expected.backend.push({ step, read: key });
        return new Promise((resolve, reject) => handle.pending.push({ resolve, reject }));
      },
      watch: (fire) => {
        handle.fire = fire;
        return () => {
          handle.fire = null;
          expected.backend.push({ step, dispose: key });
        };
      },
    });
  };

  const read = readAcross<Row>(open);
  read.subscribe((snapshot) => {
    if (snapshot.status === 'ready') {
      expected.results.push({ step, initial: snapshot.initial, result: snapshot.data! });
    }
  });

  const handleOf = (key: string) => {
    const handle = handles.get(key);
    if (!handle) throw new Error(`The vector names a part "${key}" the backend never opened`);
    return handle;
  };
  const pendingOf = (key: string) => {
    const handle = handleOf(key);
    if (handle.live) return null;
    const next = handle.pending.shift();
    if (!next) throw new Error(`The vector answers a read of "${key}" nobody made`);
    return next;
  };

  for (const [index, each] of vector.steps.entries()) {
    step = index;
    if ('setParts' in each) {
      read.setParts(each.setParts.map((part) => ({ ...part, dataset: { uuid: part.key } })));
    } else if ('emit' in each) {
      const handle = handleOf(each.emit);
      if (handle.live) handle.feed.offer({ results: each.rows });
      else pendingOf(each.emit)!.resolve({ results: each.rows });
    } else if ('failPart' in each) {
      const handle = handleOf(each.failPart);
      if (handle.live) handle.feed.fail(new Error(each.error));
      else pendingOf(each.failPart)!.reject(new Error(each.error));
    } else if ('trigger' in each) {
      const handle = handleOf(each.trigger);
      if (handle.live || !handle.fire) throw new Error(`The vector triggers "${each.trigger}", which is not read once`);
      handle.fire();
    } else if ('flush' in each) await drain();
  }
  await drain();
  // Let go of last, as a step of its own: every part's handle is let go of with it.
  step = vector.steps.length;
  read.dispose();
  return expected;
}

// ── The cases ───────────────────────────────────────────────────────────────────────────────────

const part = (key: string, live: boolean, options: QueryOptions = { where: { id: `${key}-space` } }): PartStep => ({
  key,
  entity: 'Space',
  options,
  live,
});
const flush: Step = { flush: true };
const space = (key: string, name: string): Row => ({ id: `${key}-space`, name });

const cases: Case[] = [
  {
    name: 'it opens at once on an empty result, and each part answers as it lands, whatever the order',
    steps: [
      { setParts: [part('a', true), part('b', true), part('c', false)] },
      flush,
      { emit: 'c', rows: [space('c', 'Gardens')] },
      flush,
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { emit: 'a', rows: [space('a', 'Allotment')] },
      flush,
      { emit: 'b', rows: [space('b', 'Bicycles')] },
      flush,
    ],
  },
  {
    name: 'a part that fails says why and answers with no rows, and the others go on as they were',
    steps: [
      { setParts: [part('a', true), part('b', true), part('c', false)] },
      flush,
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { failPart: 'a', error: 'The neighbourhood could not be reached' },
      { failPart: 'c', error: 'The dataset was left' },
      flush,
      { emit: 'b', rows: [space('b', 'Bicycles')] },
      flush,
    ],
  },
  {
    name: 'a part that fails and then answers is listed, and its failure is gone',
    steps: [
      { setParts: [part('a', true)] },
      { failPart: 'a', error: 'Not yet joined' },
      flush,
      { emit: 'a', rows: [space('a', 'Allotment')] },
      flush,
    ],
  },
  {
    name: 'setting the parts again with one unchanged reads only the new one',
    steps: [
      { setParts: [part('a', true, { where: { id: 'a-space' }, include: { location: true } })] },
      { emit: 'a', rows: [space('a', 'Allotment')] },
      flush,
      {
        setParts: [part('a', true, { include: { location: true }, where: { id: 'a-space' } }), part('b', false)],
      },
      flush,
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { setParts: [part('a', true, { include: { location: true }, where: { id: 'a-space' } }), part('b', false)] },
      flush,
    ],
  },
  {
    name: 'a part read once reads again when it is triggered, and only then',
    steps: [
      { setParts: [part('a', false), part('b', true)] },
      flush,
      { emit: 'a', rows: [space('a', 'Allotment')] },
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { emit: 'b', rows: [space('b', 'Bicycles')] },
      flush,
      { trigger: 'a' },
      flush,
      { emit: 'a', rows: [space('a', 'The allotment')] },
      flush,
    ],
  },
  {
    name: 'a part that starts being followed gets a new handle, keeps its rows until it answers, and touches no other part',
    steps: [
      { setParts: [part('a', false), part('b', true)] },
      flush,
      { emit: 'a', rows: [space('a', 'Allotment')] },
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { setParts: [part('a', true), part('b', true)] },
      flush,
      { emit: 'a', rows: [space('a', 'The allotment')] },
      flush,
      { setParts: [part('a', false), part('b', true)] },
      flush,
      { emit: 'a', rows: [space('a', 'The allotment, renamed')] },
      flush,
    ],
  },
  {
    name: 'a part asking something else is asked afresh, and a failure of the new ask empties its rows',
    steps: [
      { setParts: [part('a', true), part('b', true)] },
      { emit: 'a', rows: [space('a', 'Allotment')] },
      { emit: 'b', rows: [space('b', 'Bikes')] },
      flush,
      { setParts: [part('a', true, { where: { id: 'a-other' } }), part('b', true)] },
      flush,
      { failPart: 'a', error: 'Refused' },
      flush,
    ],
  },
  {
    name: 'a part taken out is let go of and leaves the result, and the rest are kept as they were',
    steps: [
      { setParts: [part('a', true), part('b', false), part('c', true)] },
      flush,
      { emit: 'a', rows: [space('a', 'Allotment')] },
      { emit: 'b', rows: [space('b', 'Bikes')] },
      { emit: 'c', rows: [space('c', 'Gardens')] },
      flush,
      { setParts: [part('c', true), part('a', true)] },
      flush,
      { setParts: [] },
      flush,
    ],
  },
];

// ── Recording and replaying ────────────────────────────────────────────────────────────────────

if (process.env.WE_RECORD_VECTORS) {
  describe('recording the read-across vectors', () => {
    it('writes vectors/readAcross.json', async () => {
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

describe('a read across datasets', () => {
  it('fails a part whose open throws, and reads the others', async () => {
    const read = readAcross<Row>((spec) => {
      if (spec.key === 'bad') throw new Error('No such dataset');
      const feed = createLiveView<LivePage<Row>>(() => undefined);
      queueMicrotask(() => feed.offer({ results: [space(spec.key, 'Fine')] }));
      return feed.live;
    });
    read.setParts([
      { key: 'bad', dataset: {}, entity: 'Space', options: {}, live: true },
      { key: 'good', dataset: {}, entity: 'Space', options: {}, live: true },
    ]);
    await drain();
    expect(read.getSnapshot().data).toEqual({
      rows: { bad: [], good: [space('good', 'Fine')] },
      listed: { bad: false, good: true },
      failed: { bad: 'No such dataset' },
    });
    read.dispose();
  });

  it('asks a part whose open threw again when the parts are set again, its question unchanged', async () => {
    let ready = false;
    const read = readAcross<Row>((spec) => {
      if (!ready) throw new Error('Not ready yet');
      const feed = createLiveView<LivePage<Row>>(() => undefined);
      queueMicrotask(() => feed.offer({ results: [space(spec.key, 'Arrived')] }));
      return feed.live;
    });
    const parts = [{ key: 'late', dataset: {}, entity: 'Space', options: {}, live: true }];
    read.setParts(parts);
    await drain();
    expect(read.getSnapshot().data?.failed).toEqual({ late: 'Not ready yet' });
    ready = true;
    read.setParts([{ ...parts[0], dataset: {} }]);
    await drain();
    expect(read.getSnapshot().data).toEqual({
      rows: { late: [space('late', 'Arrived')] },
      listed: { late: true },
      failed: {},
    });
    read.dispose();
  });

  it('keeps a part whose options cannot be written only while they are the same object', () => {
    let opens = 0;
    const read = readAcross<Row>(() => {
      opens += 1;
      return createLiveView<LivePage<Row>>(() => undefined).live;
    });
    const looped: Record<string, unknown> = {};
    looped.self = looped;
    const spec = { key: 'a', dataset: {}, entity: 'Space', options: { where: looped }, live: true };
    read.setParts([spec]);
    read.setParts([{ ...spec }]);
    expect(opens).toBe(1);
    read.setParts([{ ...spec, options: { where: looped } }]);
    expect(opens).toBe(2);
    read.dispose();
  });

  it('disposes every part with it, and is set no more', () => {
    const disposed: string[] = [];
    const read = readAcross<Row>((spec) => createLiveView<LivePage<Row>>(() => disposed.push(spec.key)).live);
    read.setParts([
      { key: 'a', dataset: {}, entity: 'Space', options: {}, live: true },
      { key: 'b', dataset: {}, entity: 'Space', options: {}, live: true },
    ]);
    read.dispose();
    expect(disposed).toEqual(['a', 'b']);
    read.setParts([{ key: 'c', dataset: {}, entity: 'Space', options: {}, live: true }]);
    expect(disposed).toEqual(['a', 'b']);
  });
});

describe('a part whose rows are held back', () => {
  it('is failed with the reason rather than listed as empty, until they return', async () => {
    const feed = createLiveView<LivePage<Row>>(() => undefined);
    const read = readAcross<Row>(() => feed.live);
    read.setParts([{ key: 'a', dataset: {}, entity: 'Task', options: {}, live: true }]);
    feed.offer({ results: [{ id: '1' }] });
    await drain();

    feed.offer({ results: [], unavailable: new Error('hidden') });
    await drain();
    expect(read.getSnapshot().data).toEqual({ rows: { a: [] }, listed: { a: false }, failed: { a: 'hidden' } });

    feed.offer({ results: [{ id: '1' }] });
    await drain();
    expect(read.getSnapshot().data).toEqual({ rows: { a: [{ id: '1' }] }, listed: { a: true }, failed: {} });
    read.dispose();
  });
});
