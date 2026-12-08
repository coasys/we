/**
 * The host's read check, through the real model layer: what `findAll`, `findOne`, `count`, a live
 * query and a read over several classes answer, the records included under them too. Against a
 * perspective stand-in that holds rows as the executor hydrates them, since the real one needs an
 * executor.
 */
import { Ad4mModel, HasMany, Model, Property } from '@coasys/ad4m';
import { registerEntityReadCheck, RulesUnavailable, storedRead } from '@we/entities';
import { createLiveQuery, type LivePage } from '@we/query';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { installReadChecks } from './readChecks';

@Model({ name: 'ReadReply' })
class ReadReply extends Ad4mModel {
  @Property({ through: 'test://body' })
  body: string = '';
}

@Model({ name: 'ReadNote' })
class ReadNote extends Ad4mModel {
  @Property({ through: 'test://title' })
  title: string = '';

  @HasMany(() => ReadReply, { through: 'test://reply' })
  replies: ReadReply[] = [];
}

type Row = Record<string, unknown> & { id: string; author: string };

const GOOD = 'did:key:good';
const REFUSED = 'did:key:refused';

const reply = (id: string, author: string): Row => ({ id, author, createdAt: '2026-01-01T00:00:00.000Z', body: id });

/** Notes as the executor holds them, replies hydrated in place. */
let notes: Row[] = [];
/** Every query sent to the executor. */
const sent: Record<string, unknown>[] = [];

/** A read over several classes names each row's class, as the executor does. */
function answer(className: unknown, queryJson: string) {
  const named = Array.isArray(className) ? 'ReadNote' : undefined;
  const query = JSON.parse(queryJson) as {
    where?: { id?: string };
    limit?: number;
    offset?: number;
    properties?: string[];
  };
  sent.push(query);
  const matched = notes.filter((note) => !query.where?.id || note.id === query.where.id);
  const from = query.offset ?? 0;
  const page = matched.slice(from, query.limit === undefined ? undefined : from + query.limit);
  // A selection is answered with only what it names.
  const selected = page.map((row) =>
    query.properties
      ? Object.fromEntries(Object.entries(row).filter(([key]) => key === 'id' || query.properties!.includes(key)))
      : row,
  );
  const instances = selected.map((row) => (named ? { ...row, __subjectClass: named } : row));
  return { instances: structuredClone(instances), totalCount: matched.length };
}

const perspective = {
  uuid: 'p',
  modelQuery: (className: unknown, queryJson: string) => Promise.resolve(answer(className, queryJson)),
  client: {
    liveQuery: (_uuid: string, query: { className: unknown; queryJson: string }, project: (raw: unknown) => unknown) =>
      createLiveQuery({
        read: () => project(answer(query.className, query.queryJson)),
        watch: () => () => {},
      }),
  },
};
const p = perspective as never;

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);

describe('read checks on AD4M', () => {
  let release: () => void;
  const check = () =>
    registerEntityReadCheck(() => Promise.resolve((record) => Promise.resolve(record.author !== REFUSED)));

  beforeAll(() => installReadChecks(Ad4mModel));
  beforeEach(() => {
    sent.length = 0;
    notes = [
      { id: 'note://bad', author: REFUSED, createdAt: '2026-01-01T00:00:00.000Z', title: 'Spam', replies: [] },
      {
        id: 'note://good',
        author: GOOD,
        createdAt: '2026-01-02T00:00:00.000Z',
        title: 'Plot 4',
        replies: [reply('reply://good', GOOD), reply('reply://bad', REFUSED)],
      },
    ];
    release?.();
    release = check();
  });
  afterAll(() => release());

  it('leaves out of a findAll, a count and a live query what does not count', async () => {
    expect(ids(await ReadNote.findAll(p))).toEqual(['note://good']);
    expect(await ReadNote.count(p)).toBe(1);

    const live = ReadNote.query(p, { count: true });
    const page = await live.first;
    expect(ids(page.results)).toEqual(['note://good']);
    expect(page.totalCount).toBe(1);
    live.dispose();
  });

  it('gives no total for a page of a judged result, and reads no more than the page for it', async () => {
    notes = Array.from({ length: 100 }, (_, i) => ({
      id: `note://${i}`,
      author: i < 10 ? GOOD : REFUSED,
      createdAt: '2026-01-01T00:00:00.000Z',
      title: `${i}`,
      replies: [],
    }));
    for (const open of [
      () => ReadNote.query(p, { limit: 10, count: true }),
      () => Ad4mModel.queryOf(p, [ReadNote, ReadReply], { limit: 10, count: true }),
    ]) {
      sent.length = 0;
      const live = open();
      const page = await live.first;
      expect(page.results).toHaveLength(10);
      expect(page).not.toHaveProperty('totalCount');
      // No total, and not the whole answer either.
      expect((page as LivePage<unknown>).hasMore).toBe(true);
      expect(sent).toHaveLength(1);
      live.dispose();
    }
  });

  it('keeps the executor’s total for a page where nothing is judged', async () => {
    release();
    release = registerEntityReadCheck(() => Promise.resolve(null));
    for (const live of [
      ReadNote.query(p, { limit: 1, count: true }),
      Ad4mModel.queryOf(p, [ReadNote, ReadReply], { limit: 1, count: true }),
    ]) {
      expect((await live.first).totalCount).toBe(2);
      live.dispose();
    }
  });

  it('fails a read while the rules cannot be read, and holds back what a view already shows', async () => {
    release();
    let readable = false;
    const rules = new Set<() => void>();
    release = registerEntityReadCheck(
      Object.assign(() => (readable ? Promise.resolve(null) : Promise.reject(new RulesUnavailable())), {
        watch: (_dataset: unknown, onChange: () => void) => (rules.add(onChange), () => void rules.delete(onChange)),
      }),
    );
    const change = (to: boolean) => {
      readable = to;
      for (const heard of rules) heard();
    };
    await expect(ReadNote.findAll(p)).rejects.toThrow(RulesUnavailable);
    await expect(ReadNote.count(p)).rejects.toThrow(RulesUnavailable);
    const live = ReadNote.query(p);
    await expect(live.first).rejects.toThrow(RulesUnavailable);
    expect(live.getSnapshot().status).toBe('error');
    const shown = () => ids(live.getSnapshot().data?.results ?? []);

    change(true);
    await vi.waitFor(() => expect(shown()).toEqual(['note://bad', 'note://good']));
    change(false);
    await vi.waitFor(() => expect(shown()).toEqual([]));
    // Held back, not gone: the page says which.
    const held = () => (live.getSnapshot().data as LivePage<unknown> | undefined)?.unavailable;
    expect(held()).toBeInstanceOf(RulesUnavailable);
    change(true);
    await vi.waitFor(() => expect(shown()).toHaveLength(2));
    expect(held()).toBeUndefined();
    live.dispose();
  });

  it('judges a live view again when the rules change, giving back what now counts', async () => {
    release();
    let refused = new Set<string>();
    const rules = new Set<() => void>();
    release = registerEntityReadCheck(
      Object.assign(
        () => Promise.resolve((record: Record<string, unknown>) => Promise.resolve(!refused.has(`${record.id}`))),
        {
          watch: (_dataset: unknown, onChange: () => void) => (rules.add(onChange), () => void rules.delete(onChange)),
        },
      ),
    );
    const change = (now: string[]) => {
      refused = new Set(now);
      for (const heard of rules) heard();
    };
    const live = ReadNote.query(p, { include: { replies: true } });
    const shown = () => live.getSnapshot().data?.results.map((note) => [note.id, ...ids(note.replies)].join(' ')) ?? [];
    await live.first;
    const all = ['note://bad', 'note://good reply://good reply://bad'];
    expect(shown()).toEqual(all);

    change(['note://bad', 'reply://bad']);
    await vi.waitFor(() => expect(shown()).toEqual(['note://good reply://good']));
    change([]);
    await vi.waitFor(() => expect(shown()).toEqual(all));

    live.dispose();
    expect(rules.size).toBe(0);
  });

  it('leaves it out of a read over several classes', async () => {
    expect(ids(await Ad4mModel.findAllOf(p, [ReadNote, ReadReply]))).toEqual(['note://good']);
    const live = Ad4mModel.queryOf(p, [ReadNote, ReadReply]);
    expect(ids((await live.first).results)).toEqual(['note://good']);
    live.dispose();
  });

  it('answers findOne with the first that counts, asking for more only when the first does not', async () => {
    expect((await ReadNote.findOne(p))?.id).toBe('note://good');
    expect(await ReadNote.findOne(p, { where: { id: 'note://bad' } })).toBeNull();

    sent.length = 0;
    await ReadNote.findOne(p, { where: { id: 'note://good' } });
    expect(sent).toHaveLength(1);
  });

  it('asks a field selection who wrote each record and when', async () => {
    expect(ids(await ReadNote.findAll(p, { properties: ['title'] }))).toEqual(['note://good']);
    expect(sent[0].properties).toEqual(['title', 'author', 'createdAt']);
  });

  it('judges the records included under one that counts, and a save does not take them for removed', async () => {
    const [note] = await ReadNote.findAll(p, { include: { replies: true } });

    expect(ids(note.replies)).toEqual(['reply://good']);
    expect(note.changedFields()).toEqual([]);
  });

  it('reads the record a write is reaching as stored', async () => {
    const found = await ReadNote.findOne(p, storedRead({ where: { id: 'note://bad' } }));

    expect(found?.id).toBe('note://bad');
  });

  it('answers as the executor does with nothing registered', async () => {
    release();

    expect(ids(await ReadNote.findAll(p, { properties: ['title'] }))).toEqual(['note://bad', 'note://good']);
    expect(sent[0].properties).toEqual(['title']);
    expect(await ReadNote.count(p)).toBe(2);
  });
});
