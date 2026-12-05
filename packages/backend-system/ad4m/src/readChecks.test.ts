/**
 * The host's read check, through the real model layer: what `findAll`, `findOne`, `count`, a live
 * query and a read over several classes answer, the records included under them too. Against a
 * perspective stand-in that holds rows as the executor hydrates them, since the real one needs an
 * executor.
 */
import { Ad4mModel, HasMany, Model, Property } from '@coasys/ad4m';
import { registerEntityReadCheck } from '@we/entities';
import { createLiveQuery } from '@we/query';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { installReadChecks, storedRead } from './readChecks';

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
