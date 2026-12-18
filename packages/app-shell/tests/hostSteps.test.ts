/**
 * The host's work around an operation, registered against its name and done whoever invokes it: a
 * preparation inside the invocation's one shared promise — so press order holds, and the speculation
 * draws what the real run will write — and work after a real run that succeeded, awaited, with its
 * failures logged and never the caller's.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { CollectionBlock, Signal } from '@we/entities';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createOperations, type HostStepContext, type Operations } from '../src/shared/invokeOperation';
import { testPredictions } from './support/operations';

const ME = 'did:test:me';

interface Row {
  id: string;
  [field: string]: unknown;
}

let dataset: unknown;
let post: Row;
let operations: Operations;

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-steps', name: 'Steps' }] },
  );
  dataset = (await ports.lifecycle.get('ds-steps'))!.handle;
  post = (await (CollectionBlock as unknown as { create: (d: unknown, f: object) => Promise<Row> }).create(dataset, {
    kind: 'post',
  })) as Row;
  operations = createOperations(testPredictions);
});
afterEach(() => {
  testPredictions.clear();
  vi.restoreAllMocks();
});

const signalsOn = () =>
  (Signal as unknown as { findAll: (d: unknown, q: object) => Promise<Row[]> }).findAll(dataset, {
    parent: { id: post.id, relation: 'signals' },
  });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const react = (value: number) => ({ node: post.id, signalType: 'like', value });

describe('the host’s work before an operation', () => {
  it('prepares the args the operation reads, and the speculation draws what the real run will write', async () => {
    operations.hostSteps('core.upsertSignal', { prepare: (args) => ({ ...args, value: 5 }) });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const landing = operations.invoke('core.upsertSignal', react(1), {
      dataset,
      invoker: ME,
      before: () => held,
    });
    // Drawn before the write lands, with the prepared value rather than the one pressed.
    await vi.waitFor(async () => expect((await signalsOn()).map((row) => row.value)).toEqual([5]));
    release();
    await landing;
    expect((await signalsOn()).map((row) => row.value)).toEqual([5]);
  });

  it('keeps press order on one serial key when the first press is slower to prepare', async () => {
    operations.hostSteps('core.upsertSignal', {
      prepare: async (args) => {
        if (args?.value === 1) await sleep(30);
        return args;
      },
    });
    await Promise.all([
      operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME }),
      operations.invoke('core.upsertSignal', react(2), { dataset, invoker: ME }),
    ]);
    expect((await signalsOn()).map((row) => row.value)).toEqual([2]);
  });

  it('fails an invocation whose preparation fails, and draws and writes nothing', async () => {
    operations.hostSteps('core.upsertSignal', { prepare: () => Promise.reject(new Error('not here')) });
    await expect(operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME })).rejects.toThrow(
      'not here',
    );
    expect(await signalsOn()).toEqual([]);
  });

  it('runs each registration in the order it was made, and none once taken away', async () => {
    const order: string[] = [];
    const first = operations.hostSteps('core.upsertSignal', {
      prepare: (args) => (order.push('first'), { ...args, value: 3 }),
    });
    operations.hostSteps('core.upsertSignal', {
      prepare: (args) => (order.push(`second saw ${String(args?.value)}`), args),
    });
    await operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME });
    expect(order).toEqual(['first', 'second saw 3']);

    first();
    order.length = 0;
    await operations.invoke('core.upsertSignal', react(4), { dataset, invoker: ME });
    expect(order).toEqual(['second saw 4']);
    expect((await signalsOn()).map((row) => row.value)).toEqual([4]);
  });
});

describe('the host’s work before a preview', () => {
  it('prepares a preview’s args too, telling the step it is one, and a real call’s that it is not', async () => {
    const told: boolean[] = [];
    operations.hostSteps('core.upsertSignal', {
      prepare: (args, { preview }) => {
        told.push(preview);
        return { ...args, value: 5 };
      },
    });
    const previews = operations.previewLayer();
    const answer = await operations.invoke('core.upsertSignal', react(1), {
      dataset,
      invoker: ME,
      preview: { key: 'like' },
      previews,
    });
    // Prepared as for a real call: the preview drew the prepared value.
    expect(answer).toBeDefined();
    expect(JSON.stringify(previews.for(dataset))).toContain('"value":5');
    await operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME });
    expect(told).toEqual([true, false]);
  });
});

describe('the host’s work after an operation', () => {
  it('is told the prepared args, the result and where it ran, and is done before the invocation answers', async () => {
    const told: { args: unknown; context: HostStepContext }[] = [];
    operations.hostSteps('core.upsertSignal', {
      prepare: (args) => ({ ...args, value: 5 }),
      landed: async (args, _result, context) => {
        await sleep(10);
        told.push({ args, context });
      },
    });
    await operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME });
    expect(told).toEqual([{ args: react(5), context: { dataset, invoker: ME } }]);
  });

  it('is not told about a run that failed', async () => {
    const landed = vi.fn();
    operations.hostSteps('core.upsertSignal', { landed });
    await expect(
      operations.invoke('core.upsertSignal', react(1), {
        dataset,
        invoker: ME,
        before: () => Promise.reject(new Error('refused')),
      }),
    ).rejects.toThrow('refused');
    expect(landed).not.toHaveBeenCalled();
  });

  it('logs work that fails, and the invocation still answers that it succeeded', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    operations.hostSteps('core.upsertSignal', {
      landed: () => {
        throw new Error('the listing is down');
      },
    });
    await operations.invoke('core.upsertSignal', react(1), { dataset, invoker: ME });
    expect((await signalsOn()).map((row) => row.value)).toEqual([1]);
    expect(logged).toHaveBeenCalledWith("core.upsertSignal: the host's work after it landed failed", expect.any(Error));
  });
});
