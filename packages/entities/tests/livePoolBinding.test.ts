/**
 * The entity stand-ins' live reads go through the backend's pool bound to them: a store reading
 * `Task.query(…)` shares the one subscription every other reader of that question holds.
 */
import { createLivePool, type LivePool } from '@we/backend-shared';
import { createLiveQuery } from '@we/query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { defineEntity } from '../src/entityProxy';
import { registerEntity, unregisterEntity } from '../src/entityRegistry';
import { bindLivePool, boundLivePool } from '../src/livePoolBinding';

const timers = {
  setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clearTimeout: (id: unknown) => clearTimeout(id as never),
};
const poolOf = (): LivePool => createLivePool({ releaseGraceMs: 0, datasetKey: () => 'space', timers });

function registerTask() {
  const Task = {
    query: vi.fn((_dataset: unknown, _options: unknown) =>
      createLiveQuery({ read: () => ({ results: [{ id: 't1' }] }), watch: () => () => undefined }),
    ),
    findAll: vi.fn((_dataset: unknown, _options: unknown) => Promise.resolve([{ id: 't1' }])),
  };
  registerEntity('PooledTask', Task as never);
  return Task;
}

const unbinds: (() => void)[] = [];
afterEach(() => {
  for (const unbind of unbinds.splice(0)) unbind();
  unregisterEntity('PooledTask');
});

describe('the stand-ins and the bound pool', () => {
  it('read through the pool the getter answers at each read, and straight through before there is one', async () => {
    const Task = registerTask();
    const stand = defineEntity('PooledTask') as unknown as typeof Task;
    let pool: LivePool | undefined;
    unbinds.push(bindLivePool(() => pool));

    // No backend yet: each read is the class's own.
    stand.query({}, {}).dispose();
    stand.query({}, {}).dispose();
    expect(Task.query).toHaveBeenCalledTimes(2);

    // The backend connected: one question, one subscription, however many readers.
    pool = poolOf();
    const a = stand.query({}, { where: { done: false } });
    const b = stand.query({}, { where: { done: false } });
    await Promise.all([a.first, b.first]);
    expect(Task.query).toHaveBeenCalledTimes(3);
    expect(pool.size()).toBe(1);
    // Everything that is not a live read is the class's own.
    await stand.findAll({}, {});
    expect(Task.findAll).toHaveBeenCalledOnce();
    a.dispose();
    b.dispose();
  });

  it('keeps the newest binding still alive bound, whichever composition ends first', () => {
    const first = poolOf();
    const second = poolOf();
    const unbindFirst = bindLivePool(() => first);
    const unbindSecond = bindLivePool(() => second);
    unbinds.push(unbindSecond);
    expect(boundLivePool()).toBe(second);
    unbindFirst();
    expect(boundLivePool()).toBe(second);
    unbindFirst();
    expect(boundLivePool()).toBe(second);
    unbindSecond();
    expect(boundLivePool()).toBeNull();
  });
});
