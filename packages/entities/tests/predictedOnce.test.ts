/**
 * A read made once with predictions laid over it: drawn at once, and retired by the read its holder
 * triggers once the write has landed.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { registerEntity, unregisterEntity } from '../src/entityRegistry';
import { predictedOnce } from '../src/predictedOnce';
import { bindPredictions, createPredictions } from '../src/predictions';

const DS = { uuid: 'ds-once' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A class whose `findAll` answers with rows the test sets, counting its reads. */
function backend(initial: Record<string, unknown>[]) {
  const state = { rows: initial, reads: 0 };
  const cls = {
    findAll: (_dataset: unknown, _options: unknown) => {
      state.reads += 1;
      return Promise.resolve(state.rows);
    },
  };
  return { cls, state };
}

/** A trigger the test fires. */
function trigger() {
  const listeners = new Set<() => void>();
  return {
    watch: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    fire: () => {
      for (const fn of listeners) fn();
    },
    get size() {
      return listeners.size;
    },
  };
}

const names = (live: { getSnapshot: () => { data?: { results: unknown[] } } }) =>
  (live.getSnapshot().data?.results ?? []).map((row) => (row as { name: string }).name);

describe('a read made once, with predictions', () => {
  const predictions = createPredictions();
  let unbind: () => void;
  beforeEach(() => (unbind = bindPredictions(predictions)));
  afterEach(() => {
    unbind();
    predictions.clear();
    unregisterEntity('OnceProbe');
  });

  it('draws a prediction at once, holds it until a read carries the write, and reads only when triggered', async () => {
    const { cls, state } = backend([{ id: 's1', name: 'Allotment' }]);
    registerEntity('OnceProbe', cls as never);
    const fired = trigger();
    const live = predictedOnce('OnceProbe', DS, { where: { id: 's1' } }, fired.watch);
    const seen: string[][] = [];
    live.subscribe((snapshot) => {
      if (snapshot.status === 'ready') seen.push(names(live));
    });
    await live.first;
    expect(names(live)).toEqual(['Allotment']);
    expect(state.reads).toBe(1);

    predictions.predict(DS, 'rename', [{ kind: 'edit', entity: 'OnceProbe', id: 's1', fields: { name: 'Gardens' } }]);
    expect(names(live)).toEqual(['Gardens']);

    // The run returns and the write is stored, but nothing has read it: the prediction stands in.
    predictions.landed('rename');
    state.rows = [{ id: 's1', name: 'Gardens' }];
    await settle();
    expect(state.reads).toBe(1);
    expect(names(live)).toEqual(['Gardens']);

    // The holder triggers the read that carries the write, which retires the prediction.
    fired.fire();
    await settle();
    expect(state.reads).toBe(2);
    expect(names(live)).toEqual(['Gardens']);

    // Retired: what the data says next is the answer, the prediction no longer laid over it.
    state.rows = [{ id: 's1', name: 'Community gardens' }];
    fired.fire();
    await settle();
    expect(names(live)).toEqual(['Community gardens']);
    // What a listener was shown, in turn: never the old name once the rename was drawn.
    const shown = seen.map((each) => each.join()).filter((each, i, all) => each !== all[i - 1]);
    expect(shown).toEqual(['Allotment', 'Gardens', 'Community gardens']);

    live.dispose();
    expect(fired.size).toBe(0);
  });

  it('reads the class the backend registered, as it is, with no predictions bound', async () => {
    unbind();
    const { cls } = backend([{ id: 's1', name: 'Allotment' }]);
    registerEntity('OnceProbe', cls as never);
    const fired = trigger();
    const live = predictedOnce('OnceProbe', DS, {}, fired.watch);
    const page = await live.first;
    expect(page.results).toEqual([{ id: 's1', name: 'Allotment' }]);
    live.dispose();
    unbind = bindPredictions(predictions);
  });
});
