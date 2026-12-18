/**
 * Reads held back by a test: from `holdReads()` no read of records answers — a `findAll`, a
 * `findOne`, a live query's first page or its next one — until the test lets go, while writes still
 * land. What a host shows in that time is only what it already held.
 */
import { getEntity } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/lifecycle';

const ME = 'did:test:me';
type Row = { id: string; name?: string };
type Model = {
  findAll(d: unknown, q?: Record<string, unknown>): Promise<Row[]>;
  findOne(d: unknown, q?: Record<string, unknown>): Promise<Row | null>;
  create(d: unknown, data: Record<string, unknown>): Promise<Row>;
  update(d: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
  query(
    d: unknown,
    q?: Record<string, unknown>,
  ): {
    first: Promise<{ results: Row[] }>;
    getSnapshot(): { data?: { results: Row[] } };
    subscribe(fn: () => void): () => void;
    dispose(): void;
  };
};
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function open() {
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-held', name: 'Held' }] },
  );
  const dataset = (await ports.lifecycle.get('ds-held'))!.handle;
  return { ports, dataset, Space: getEntity('Space') as unknown as Model };
}

describe('reads a test holds back', () => {
  it('answer nothing until let go, and then what the writes meanwhile left', async () => {
    const { ports, dataset, Space } = await open();
    const made = await Space.create(dataset, { name: 'Before' });
    const release = ports.holdReads();

    let found: Row[] | undefined;
    let one: Row | null | undefined;
    void Space.findAll(dataset).then((rows) => (found = rows));
    void Space.findOne(dataset, { where: { id: made.id } }).then((row) => (one = row));
    // A write is not held.
    await Space.update(dataset, made.id, { name: 'After' });
    await tick(20);
    expect(found).toBeUndefined();
    expect(one).toBeUndefined();

    release();
    await tick();
    expect(found?.map((row) => row.name)).toEqual(['After']);
    expect(one?.name).toBe('After');
  });

  it('hold a live query’s first page and the reads its changes make', async () => {
    const { ports, dataset, Space } = await open();
    const made = await Space.create(dataset, { name: 'One' });
    const live = Space.query(dataset, {});
    const stop = live.subscribe(() => {});
    await live.first;

    const release = ports.holdReads();
    const held = Space.query(dataset, { where: { id: made.id } });
    let opened = false;
    void held.first.then(() => (opened = true));
    await Space.update(dataset, made.id, { name: 'Two' });
    await tick(20);
    expect(opened).toBe(false);
    expect(live.getSnapshot().data?.results.map((row) => row.name)).toEqual(['One']);

    release();
    await tick(20);
    expect(opened).toBe(true);
    expect(live.getSnapshot().data?.results.map((row) => row.name)).toEqual(['Two']);
    stop();
    live.dispose();
    held.dispose();
  });
});
