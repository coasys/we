/**
 * perSpace: a store's copy of what the space on screen holds is read for that space and no other —
 * emptied and answered where there is nothing to read, an answer for a space already left dropped, a
 * failed read either emptying the copy or leaving it — under every engine.
 */
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { perSpace, type PerSpaceOptions } from '../src/shared/perSpace';
import { reactivityPorts } from './support/engines';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    reactivity = makePort();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  function copy(overrides: Partial<PerSpaceOptions<string, string[]>> = {}) {
    const [spaceId, setSpaceId] = reactivity.signal<string | null>('a');
    const [rows, setRows] = reactivity.signal<string[]>(['held']);
    const [loaded, setLoaded] = reactivity.signal<boolean | null>(null);
    const reads: { space: string; answer: ReturnType<typeof deferred<string[]>> }[] = [];
    const held = perSpace(reactivity, {
      store: 'TestStore',
      what: 'the rows',
      space: () => {
        const id = spaceId();
        return id ? { id, handle: `handle-${id}` } : undefined;
      },
      read: (handle) => {
        const answer = deferred<string[]>();
        reads.push({ space: handle, answer });
        return answer.promise;
      },
      apply: setRows,
      empty: () => setRows([]),
      loaded: setLoaded,
      emptyOnFailure: true,
      ...overrides,
    });
    return { held, spaceId, setSpaceId, rows, loaded, reads };
  }

  it('empties the copy and answers it where there is no space to read', async () => {
    const { held, setSpaceId, rows, loaded, reads } = copy();
    setSpaceId(null);
    await held.reload();
    expect(rows()).toEqual([]);
    expect(loaded()).toBe(true);
    expect(reads).toHaveLength(0);
  });

  it('reads the space on screen, not loaded meanwhile unless quiet', async () => {
    const { held, rows, loaded, reads } = copy();
    const reading = held.reload();
    expect(loaded()).toBe(false);
    expect(reads[0].space).toBe('handle-a');
    reads[0].answer.resolve(['one']);
    await reading;
    expect(rows()).toEqual(['one']);
    expect(loaded()).toBe(true);

    const quietly = held.reload({ quiet: true });
    expect(loaded()).toBe(true);
    reads[1].answer.resolve(['two']);
    await quietly;
    expect(rows()).toEqual(['two']);
  });

  it('drops an answer that lands after its space was left', async () => {
    const { held, setSpaceId, rows, reads } = copy();
    const reading = held.reload({ quiet: true });
    setSpaceId('b');
    reads[0].answer.resolve(['from a']);
    await reading;
    expect(rows()).toEqual(['held']);
  });

  it('empties and answers on a failed read where empty is an answer', async () => {
    const { held, rows, loaded, reads } = copy();
    const reading = held.reload();
    reads[0].answer.reject(new Error('offline'));
    await reading;
    expect(rows()).toEqual([]);
    expect(loaded()).toBe(true);
    expect(warn).toHaveBeenCalledWith('TestStore: could not read the rows', expect.any(Error));
  });

  it('leaves the copy as it was on a failed read where empty would mean something', async () => {
    const { held, rows, loaded, reads } = copy({ emptyOnFailure: false, quiet: true });
    const reading = held.reload();
    expect(loaded()).toBe(null);
    reads[0].answer.reject(new Error('offline'));
    await reading;
    expect(rows()).toEqual(['held']);
    expect(loaded()).toBe(null);
  });

  it('enters each space on screen, and reads again where there is none', async () => {
    const { held, setSpaceId, rows, loaded } = copy();
    const entered: string[] = [];
    const dispose = reactivity.root(() => held.each(({ id }) => void entered.push(id)));
    await flush();
    expect(entered).toEqual(['a']);
    setSpaceId('b');
    await flush();
    expect(entered).toEqual(['a', 'b']);
    setSpaceId(null);
    await flush();
    expect(entered).toEqual(['a', 'b']);
    expect(rows()).toEqual([]);
    expect(loaded()).toBe(true);
    dispose();
  });

  it('reads each space on screen when there is nothing to follow', async () => {
    const { held, setSpaceId, rows, reads } = copy();
    const dispose = reactivity.root(() => held.each());
    await flush();
    expect(reads.map((r) => r.space)).toEqual(['handle-a']);
    setSpaceId('b');
    await flush();
    expect(reads.map((r) => r.space)).toEqual(['handle-a', 'handle-b']);
    reads[1].answer.resolve(['b rows']);
    reads[0].answer.resolve(['a rows']);
    await flush();
    expect(rows()).toEqual(['b rows']);
    dispose();
  });
});
