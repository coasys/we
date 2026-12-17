/**
 * A `where` naming `author` beside a property, sent as the per-link half with the record's author
 * compared on the rows — what `src/sideBySideAuthor.ts` does for a read the executor times out on.
 */
import { describe, expect, it } from 'vitest';

import { installSideBySideAuthor, splitSideBySideAuthor } from '../src/sideBySideAuthor';

const linked = (field: string) => ['signalTypeId', 'value', 'kind', 'tags'].includes(field);

describe('a side-by-side author, split', () => {
  it('puts the author on each linked property and keeps rows by their own author', () => {
    const split = splitSideBySideAuthor({ signalTypeId: 'like', value: [1, 2], author: 'did:a' }, linked)!;
    expect(split.where).toEqual({
      signalTypeId: { eq: 'like', author: 'did:a' },
      value: { eq: [1, 2], author: 'did:a' },
    });
    expect(split.keeps({ author: 'did:a' })).toBe(true);
    expect(split.keeps({ author: 'did:b' })).toBe(false);
  });

  it('scopes an operator object, and leaves a `none` and a field that is not a link unscoped', () => {
    const split = splitSideBySideAuthor(
      { kind: { not: 'call' }, tags: { none: {} }, createdAt: { gt: 1 }, author: { not: ['did:m'] } },
      linked,
    )!;
    expect(split.where).toEqual({
      kind: { not: 'call', author: { not: ['did:m'] } },
      tags: { none: {} },
      createdAt: { gt: 1 },
    });
    expect(split.keeps({ author: 'did:m' })).toBe(false);
    expect(split.keeps({ author: 'did:a' })).toBe(true);
  });

  it('leaves alone an author on its own, one beside no linked property, and one it cannot compare', () => {
    expect(splitSideBySideAuthor({ author: 'did:a' }, linked)).toBeUndefined();
    expect(splitSideBySideAuthor({ author: 'did:a', createdAt: { gt: 1 } }, linked)).toBeUndefined();
    expect(splitSideBySideAuthor({ author: { contains: 'a' }, kind: 'post' }, linked)).toBeUndefined();
    expect(splitSideBySideAuthor({ AND: [{ author: 'did:a', kind: 'post' }] }, linked)).toBeUndefined();
  });
});

describe('a side-by-side author, on the model layer', () => {
  function fakeModel(rows: { id: string; author: string }[]) {
    const seen: unknown[] = [];
    const model = {
      generateSHACL: () => ({ shape: { properties: [{ name: 'kind', path: 'x://kind' }] } }),
      findAll: async (_p: unknown, query: unknown) => {
        seen.push(query);
        return rows;
      },
      query: (_p: unknown, query: unknown) => {
        seen.push(query);
        return { first: Promise.resolve(), subscribe: () => () => undefined, dispose: () => undefined };
      },
    };
    installSideBySideAuthor(model as never);
    return { model, seen };
  }

  it('sends the per-link form, then pages the rows whose own author matches', async () => {
    const { model, seen } = fakeModel([
      { id: 'r1', author: 'did:a' },
      { id: 'r2', author: 'did:b' },
      { id: 'r3', author: 'did:a' },
      { id: 'r4', author: 'did:a' },
    ]);
    const rows = await model.findAll('p', {
      where: { kind: 'reply', author: 'did:a' },
      order: { createdAt: 'asc' },
      offset: 1,
      limit: 1,
    });
    expect(seen[0]).toEqual({ where: { kind: { eq: 'reply', author: 'did:a' } }, order: { createdAt: 'asc' } });
    expect(rows).toEqual([{ id: 'r3', author: 'did:a' }]);
  });

  it('asks for the author it compares, on a read that names its fields', async () => {
    const { model, seen } = fakeModel([{ id: 'r1', author: 'did:a' }]);
    const where = { kind: 'reply', author: 'did:a' };
    expect(await model.findAll('p', { where, properties: ['title'] })).toHaveLength(1);
    await model.findAll('p', { where, properties: ['author', 'title'] });
    expect(seen).toEqual([
      { where: { kind: { eq: 'reply', author: 'did:a' } }, properties: ['title', 'author'] },
      { where: { kind: { eq: 'reply', author: 'did:a' } }, properties: ['author', 'title'] },
    ]);
  });

  it('sends anything else as it came', async () => {
    const { model, seen } = fakeModel([{ id: 'r1', author: 'did:b' }]);
    const bare = { where: { author: 'did:a' } };
    const counted = { where: { kind: 'reply', author: 'did:a' }, count: true };
    const sortedByCount = { where: { kind: 'reply', author: 'did:a' }, order: { $n: 'desc' }, limit: 5 };
    expect(await model.findAll('p', bare)).toHaveLength(1);
    model.query('p', counted);
    await model.findAll('p', sortedByCount);
    expect(seen).toEqual([bare, counted, sortedByCount]);
  });

  it('installs once', async () => {
    const { model, seen } = fakeModel([]);
    installSideBySideAuthor(model as never);
    await model.findAll('p', { where: { kind: 'reply', author: 'did:a' } });
    expect(seen).toEqual([{ where: { kind: { eq: 'reply', author: 'did:a' } } }]);
  });
});
