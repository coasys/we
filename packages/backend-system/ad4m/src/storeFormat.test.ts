import type { Ad4mClient, PerspectiveProxy } from '@coasys/ad4m';
import { describe, expect, it, vi } from 'vitest';

import { createAd4mDatasetLifecycle } from './lifecycleAdapter';
import { createStoreFormatCheck, OlderStoreError } from './storeFormat';

/** The answer of a real executor from before ad4m#2166, shortened after the part that is matched. */
const OLDER =
  'RPC error 500: Query is not valid read-only SPARQL (only SELECT/ASK/CONSTRUCT/DESCRIBE allowed): error at 1:30: ' +
  "expected one of Prefix not found, ['%']";

const answering = (answer: () => Promise<unknown>) => ({
  querySparql: vi.fn(answer) as unknown as PerspectiveProxy['querySparql'],
});
const current = () => answering(() => Promise.resolve([]));
const older = () => answering(() => Promise.reject(new Error(OLDER)));
const broken = () => answering(() => Promise.reject(new Error('RPC error 500: the store would not open')));

describe('createStoreFormatCheck', () => {
  it('refuses an older store, each time it is asked', async () => {
    const check = createStoreFormatCheck();
    await expect(check([older()])).rejects.toBeInstanceOf(OlderStoreError);
    await expect(check([older()])).rejects.toBeInstanceOf(OlderStoreError);
  });

  it('asks a current executor once', async () => {
    const check = createStoreFormatCheck();
    const [first, second] = [current(), current()];
    await check([first, second]);
    await check([second]);
    expect(first.querySparql).toHaveBeenCalledTimes(1);
    expect(second.querySparql).not.toHaveBeenCalled();
  });

  it('asks the next perspective where one fails for another reason', async () => {
    await expect(createStoreFormatCheck()([broken(), older()])).rejects.toBeInstanceOf(OlderStoreError);
    await expect(createStoreFormatCheck()([broken(), current()])).resolves.toBeUndefined();
  });

  it('refuses nothing where none can say, and asks again', async () => {
    const check = createStoreFormatCheck();
    await expect(check([])).resolves.toBeUndefined();
    await expect(check([broken()])).resolves.toBeUndefined();
    await expect(check([older()])).rejects.toBeInstanceOf(OlderStoreError);
  });
});

describe('the dataset lifecycle on an older store', () => {
  function client(held: boolean) {
    const space = { uuid: 'space', name: 'Garden', ...older() };
    const made = { uuid: 'made', name: 'Root', ...older() };
    return {
      perspective: {
        all: vi.fn(async () => (held ? [space] : [])),
        add: vi.fn(async () => made),
        remove: vi.fn(async () => undefined),
      },
      neighbourhood: { joinFromUrl: vi.fn(async () => ({ uuid: 'space' })) },
    };
  }

  it('hands out no dataset, and joins none', async () => {
    const c = client(true);
    const lifecycle = createAd4mDatasetLifecycle(c as unknown as Ad4mClient);
    await expect(lifecycle.list()).rejects.toBeInstanceOf(OlderStoreError);
    await expect(lifecycle.get('space')).rejects.toBeInstanceOf(OlderStoreError);
    await expect(lifecycle.join!('Qm-hood')).rejects.toBeInstanceOf(OlderStoreError);
    expect(c.neighbourhood.joinFromUrl).not.toHaveBeenCalled();
  });

  it('takes away the dataset it made to ask, for an agent that had none', async () => {
    const c = client(false);
    const lifecycle = createAd4mDatasetLifecycle(c as unknown as Ad4mClient);
    expect(await lifecycle.list()).toEqual([]);
    await expect(lifecycle.create('Root')).rejects.toBeInstanceOf(OlderStoreError);
    expect(c.perspective.remove).toHaveBeenCalledWith('made');
  });
});
