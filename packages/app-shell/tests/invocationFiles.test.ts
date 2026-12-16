/**
 * What the composition does around every invocation, whoever made it: args prepared once and in press
 * order, a picked file read from the token the invocation carries, held until a run carrying it
 * succeeds, and refused at the size it could not be stored at — and an agent's operation queued
 * behind the person's own presses.
 */
import { createDataToolset } from '@we/agent-tools';
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { CollectionBlock, getEntity, Signal } from '@we/entities';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createFileTable,
  FILE_BACKSTOP_MS,
  FILE_UNAVAILABLE,
  type FileTable,
  MAX_FILE_BYTES,
  MAX_IMAGE_BYTES,
} from '../src/shared/fileTable';
import { createOperations, type Operations } from '../src/shared/invokeOperation';
import { operationFailureMessage } from '../src/shared/operationFailure';
import { createTestPlatform } from '../src/shared/platform/testPlatform';
import { testPredictions } from './support/operations';

const ME = 'did:test:me';

interface Row {
  id: string;
  [field: string]: unknown;
}

let dataset: unknown;
let post: Row;
let files: FileTable;
let operations: Operations;

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-files', name: 'Files' }] },
  );
  dataset = (await ports.lifecycle.get('ds-files'))!.handle;
  post = (await (CollectionBlock as unknown as { create: (d: unknown, f: object) => Promise<Row> }).create(dataset, {
    kind: 'post',
  })) as Row;
  files = createFileTable(createTestPlatform());
  operations = createOperations(testPredictions, { prepareArgs: files.prepareArgs, landed: files.releaseIn });
});
afterEach(() => testPredictions.clear());

const signalsOn = () =>
  (Signal as unknown as { findAll: (d: unknown, q: object) => Promise<Row[]> }).findAll(dataset, {
    parent: { id: post.id, relation: 'signals' },
  });
const images = () => getEntity('ImageBlock') as unknown as { findAll: (d: unknown) => Promise<Row[]> };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A file of `size` bytes, without allocating them. */
function sized(name: string, type: string, size: number): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('preparing an invocation', () => {
  it('keeps press order on one serial key when the first press is slower to prepare', async () => {
    const ordered = createOperations(testPredictions, {
      prepareArgs: async (args) => {
        if (args?.value === 1) await sleep(30);
        return args;
      },
    });
    const args = { node: post.id, signalType: 'like', value: 1 };
    await Promise.all([
      ordered.invoke('core.upsertSignal', args, { dataset, invoker: ME }),
      ordered.invoke('core.upsertSignal', { ...args, value: 2 }, { dataset, invoker: ME }),
    ]);
    // The second press was ready first, and still ran second: the reaction is the second one's.
    expect((await signalsOn()).map((row) => row.value)).toEqual([2]);
  });

  it('fails an invocation whose preparation fails, and draws nothing for it', async () => {
    const said: string[] = [];
    const failing = createOperations(testPredictions, { prepareArgs: () => Promise.reject(new Error('no')) });
    await expect(
      failing.invoke(
        'core.upsertSignal',
        { node: post.id, signalType: 'like', value: 1 },
        { dataset, invoker: ME, notify: (m) => said.push(m) },
      ),
    ).rejects.toThrow('no');
    expect(testPredictions.for(dataset)).toEqual([]);
    expect(await signalsOn()).toEqual([]);
    expect(said).toEqual(['Could not save that change.']);
  });

  it('refuses a token this composition does not hold, in words that say what to do', async () => {
    const said: string[] = [];
    const error = await operations
      .invoke(
        'core.createRecord',
        { entity: 'ImageBlock', fields: { src: { fileToken: 'gone', name: 'a.png', type: 'image/png', size: 1 } } },
        { dataset, invoker: ME, notify: (m) => said.push(m), failure: 'Could not make that' },
      )
      .catch((e: unknown) => e);
    expect((error as Error).message).toBe(FILE_UNAVAILABLE);
    expect(operationFailureMessage(error)).toBe(FILE_UNAVAILABLE);
    expect(said).toEqual([FILE_UNAVAILABLE]);
    expect(await images().findAll(dataset)).toEqual([]);
  });
});

describe('a held file', () => {
  it('is read into the operation, kept through a failed run, and let go once one succeeds', async () => {
    const token = await files.hold(new File([new Uint8Array([1, 2, 3])], 'wren.jpg', { type: 'image/jpeg' }));
    // A run that fails: the record it edits is not there.
    await expect(
      operations.invoke(
        'core.editRecord',
        { entity: 'ImageBlock', id: 'missing', fields: { src: token } },
        { dataset, invoker: ME },
      ),
    ).rejects.toBeTruthy();
    await expect(files.prepareArgs({ src: token })).resolves.toBeTruthy();

    await operations.invoke(
      'core.createRecord',
      { entity: 'ImageBlock', fields: { src: token } },
      { dataset, invoker: ME },
    );
    const [made] = await images().findAll(dataset);
    // The file's bytes reached the operation: the in-memory backend keeps them as a data URL a
    // reader can draw, as a stored file reads back from any backend.
    expect(made.src).toBe('data:image/png;base64,AQID');
    await expect(files.prepareArgs({ src: token })).rejects.toThrow(FILE_UNAVAILABLE);
  });

  it('is refused at minting over the size it could be stored at', async () => {
    await expect(files.hold(sized('big.png', 'image/png', MAX_IMAGE_BYTES + 1))).rejects.toThrow(
      'big.png is 25 MB. A picture can be at most 25 MB.',
    );
    await expect(files.hold(sized('big.pdf', 'application/pdf', MAX_FILE_BYTES + 1))).rejects.toThrow(
      'big.pdf is 7 MB. A file can be at most 7 MB.',
    );
    // Under the cap, a picture larger than any other file may be is held.
    await expect(files.hold(sized('photo.png', 'image/png', MAX_FILE_BYTES + 1))).resolves.toMatchObject({
      name: 'photo.png',
    });
  });

  it('gets no preview unless it is a picture, and is let go after an hour nothing used it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const token = await files.hold(new File(['notes'], 'notes.txt', { type: 'text/plain' }));
    expect(token).toEqual({ fileToken: token.fileToken, name: 'notes.txt', type: 'text/plain', size: 5 });
    vi.advanceTimersByTime(FILE_BACKSTOP_MS - 1);
    await expect(files.prepareArgs({ file: token })).resolves.toBeTruthy();
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    await expect(files.prepareArgs({ file: token })).rejects.toThrow(FILE_UNAVAILABLE);
  });
});

describe('an agent', () => {
  it('runs its operation in the queue the person’s own presses are in', async () => {
    // The person's press, slow to prepare, then the agent's on the same reaction.
    const slow = createOperations(testPredictions, {
      prepareArgs: async (args) => {
        if (args?.value === 1) await sleep(30);
        return args;
      },
    });
    const tools = createDataToolset({ dataset, invoker: ME, invoke: slow.invoke });
    const pressed = slow.invoke(
      'core.upsertSignal',
      { node: post.id, signalType: 'like', value: 1 },
      { dataset, invoker: ME },
    );
    const answer = await tools.call('run_operation', {
      name: 'core.upsertSignal',
      args: { node: post.id, signalType: 'like', value: 2 },
    });
    await pressed;
    expect(answer.text).toMatch(/^Ran core\.upsertSignal\./);
    // One reaction, the agent's: it waited for the press made before it.
    expect((await signalsOn()).map((row) => row.value)).toEqual([2]);
  });
});
