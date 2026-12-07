/**
 * Who an invocation runs as is the composition's to say, once: the key this device signs with, and
 * every DID that is the person speaking from it. The real run, its speculation and a preview are all
 * given the same list, so a post written on the person's other device is theirs in each.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { CollectionBlock } from '@we/entities';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createOperations, type OperationsSelf } from '../src/shared/invokeOperation';

const LAPTOP = 'did:test:laptop';
const PHONE = 'did:test:phone';
const PERSON = 'did:test:person';
const SOMEBODY = 'did:test:somebody';

interface Row {
  id: string;
  [field: string]: unknown;
}
const posts = CollectionBlock as unknown as {
  create: (d: unknown, f: object) => Promise<Row>;
  findAll: (d: unknown, q?: object) => Promise<Row[]>;
};

let dataset: unknown;
let writer = PHONE;
let self: OperationsSelf;
let operations: ReturnType<typeof createOperations>;

beforeEach(async () => {
  writer = PHONE;
  const ports = createInMemoryBackendPorts(
    { selfId: () => writer },
    { agent: { id: LAPTOP, unlocked: true }, datasets: [{ id: 'ds-me', name: 'Me' }] },
  );
  dataset = (await ports.lifecycle.get('ds-me'))!.handle;
  self = { did: LAPTOP, dids: [LAPTOP, PHONE, PERSON] };
  operations = createOperations(undefined, undefined, () => self);
});
afterEach(() => operations.predictions.clear());

/** A post written on the phone, which the laptop now speaks for the same person as. */
async function postFromPhone(): Promise<Row> {
  const post = await posts.create(dataset, { kind: 'post', mode: 'document' });
  writer = LAPTOP;
  return post;
}

describe('the invoker, across devices', () => {
  it('deletes a post written on another of the person’s devices, as the session', async () => {
    const post = await postFromPhone();
    await operations.invoke('core.deletePost', { post: post.id, parts: [] }, { dataset });
    expect(await posts.findAll(dataset, { where: { id: post.id } })).toEqual([]);
  });

  it('previews that delete as the real run will make it, drawing it rather than a refusal', async () => {
    const post = await postFromPhone();
    const layer = operations.previewLayer();
    await operations.invoke(
      'core.deletePost',
      { post: post.id, parts: [] },
      { dataset, previews: layer, preview: { key: 'delete' } },
    );
    expect(layer.for(dataset).flatMap((prediction) => prediction.writes.map((write) => write.kind))).toContain(
      'delete',
    );
  });

  it('refuses another person’s post, whose key is not one of the session’s', async () => {
    writer = SOMEBODY;
    const post = await posts.create(dataset, { kind: 'post', mode: 'document' });
    writer = LAPTOP;
    await expect(operations.invoke('core.deletePost', { post: post.id, parts: [] }, { dataset })).rejects.toMatchObject(
      {
        code: 'notOwn',
      },
    );
  });

  it('runs a caller naming another invoker as that key alone', async () => {
    const post = await postFromPhone();
    await expect(
      operations.invoke('core.deletePost', { post: post.id, parts: [] }, { dataset, invoker: 'did:test:agent' }),
    ).rejects.toMatchObject({ code: 'notOwn' });
  });

  it('refuses with nobody signed in, and previews nothing', async () => {
    const post = await postFromPhone();
    self = { did: undefined, dids: [] };
    await expect(operations.invoke('core.deletePost', { post: post.id, parts: [] }, { dataset })).rejects.toThrow(
      'Sign in to do this.',
    );
    const layer = operations.previewLayer();
    expect(
      await operations.invoke(
        'core.deletePost',
        { post: post.id, parts: [] },
        { dataset, previews: layer, preview: { key: 'delete' } },
      ),
    ).toBeUndefined();
    expect(layer.for(dataset)).toEqual([]);
  });
});
