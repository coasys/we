/**
 * A projection's `where` over an untyped relation, answered by the adapter: sent as the plain member
 * list, the members asked again with the `where`, and each row's projection made from those that
 * matched.
 */
import type { EntityClass } from '@we/backend-shared';
import type { LiveQuery } from '@we/query';
import { describe, expect, it } from 'vitest';

import { withUntypedProjectionWheres } from '../src/untypedProjectionWheres';

type Row = Record<string, unknown>;

/** A post read: what the executor would answer to the query as sent, recorded. */
function backend(rows: Row[], replies: string[]) {
  const sent: unknown[] = [];
  const asked: { entity: string; query: Record<string, unknown> }[] = [];
  const Model = {
    findAll: async (_dataset: unknown, opts: unknown) => {
      sent.push(opts);
      return structuredClone(rows);
    },
    query: () => {
      throw new Error('not used');
    },
  } as unknown as EntityClass;
  const deps = {
    entity: (name: string) => ({
      findAll: async (_dataset: unknown, query?: Record<string, unknown>) => {
        asked.push({ entity: name, query: query! });
        const ids = ((query!.where as Row).id as string[]) ?? [];
        return ids.filter((id) => replies.includes(id)).map((id) => ({ id }));
      },
    }),
  };
  return { Model: withUntypedProjectionWheres(Model, 'CollectionBlock', deps), sent, asked };
}

const POSTS = [
  { id: 'p1', $replyCount: ['r1', 'call1', 'r2'], $mine: ['r1', 'call1', 'r2'], $first: ['call1', 'r2'] },
  { id: 'p2', $replyCount: [], $mine: [], $first: [] },
];

describe('a projection’s where over an untyped relation', () => {
  it('counts, lists and picks from the members that match, asking only the classes that could', async () => {
    const { Model, sent, asked } = backend(POSTS, ['r1', 'r2']);
    const rows = (await Model.findAll('ds', {
      where: { kind: 'post' },
      include: {
        $replyCount: { from: 'thread', count: true, where: { kind: 'reply' } },
        $mine: { from: 'thread', where: { kind: 'reply', author: 'did:me' } },
        $first: { from: 'thread', limit: 1, where: { kind: 'reply' } },
        $all: { from: 'thread', count: true },
      },
    } as never)) as Row[];

    // Sent as plain member lists; a count with no where stays the executor's.
    expect(sent[0]).toEqual({
      where: { kind: 'post' },
      include: {
        $replyCount: { from: 'thread' },
        $mine: { from: 'thread' },
        $first: { from: 'thread' },
        $all: { from: 'thread', count: true },
      },
    });
    // Only the classes that declare `kind` can hold a member with one.
    expect([...new Set(asked.map((a) => a.entity))].sort()).toEqual([
      'BundleListing',
      'CollectionBlock',
      'Involvement',
      'ModelRun',
    ]);
    expect(asked[0].query).toEqual({ where: { kind: 'reply', id: ['r1', 'call1', 'r2'] }, properties: ['kind'] });
    expect(rows.map((r) => [r.$replyCount, r.$mine, r.$first])).toEqual([
      [2, ['r1', 'r2'], 'r2'],
      [0, [], null],
    ]);
  });

  it('leaves alone a typed relation, and a read with nothing to answer', async () => {
    const { Model, sent, asked } = backend([{ id: 'p1' }], []);
    const typed = { include: { $liked: { from: 'signals', count: true, where: { value: 1 } } } };
    const plain = { include: { $replies: { from: 'thread', count: true } } };
    await Model.findAll('ds', typed as never);
    await Model.findAll('ds', plain as never);
    expect(sent).toEqual([typed, plain]);
    expect(asked).toEqual([]);
  });

  it('answers a live read the same way, on each page', async () => {
    const pages: ((page: { results: Row[] }) => void)[] = [];
    const Model = withUntypedProjectionWheres(
      {
        findAll: async () => [],
        query: (_d: unknown, opts: unknown) => {
          expect(opts).toEqual({ include: { $n: { from: 'responses' } } });
          let snapshot = { status: 'loading' } as Record<string, unknown>;
          const listeners = new Set<(s: unknown) => void>();
          pages.push((page) => {
            snapshot = { status: 'ready', data: page };
            for (const l of listeners) l(snapshot);
          });
          return {
            first: new Promise(() => undefined),
            getSnapshot: () => snapshot,
            subscribe: (l: (s: unknown) => void) => (listeners.add(l), l(snapshot), () => listeners.delete(l)),
            dispose: () => undefined,
          } as unknown as LiveQuery<never>;
        },
      } as unknown as EntityClass,
      'CollectionBlock',
      { entity: () => ({ findAll: async () => [{ id: 'r1' }] }) },
    );
    const live = Model.query('ds', {
      include: { $n: { from: 'responses', count: true, where: { kind: 'reply' } } },
    } as never);
    const seen: unknown[] = [];
    live.subscribe((s) => {
      const snap = s as { status: string; data?: { results: Row[] } };
      if (snap.status === 'ready') seen.push(snap.data!.results.map((r) => r.$n));
    });
    pages[0]({ results: [{ id: 'p1', $n: ['r1', 'call1'] }] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(seen).toEqual([[1]]);
  });
});
