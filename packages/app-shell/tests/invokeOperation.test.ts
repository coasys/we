/**
 * The host's one way to run an operation: the speculative run drawn before the real one lands, the
 * `serial` queue, a failure said once, and a preview drawn on the surface that asked.
 */
import { createInMemoryBackendPorts, runInMemoryTransaction } from '@we/backend-inmemory';
import { PolicyRefusal } from '@we/backend-shared';
import {
  CollectionBlock,
  getEntity,
  registerEntityWriteCheck,
  registerOperations,
  registerTransactionRunner,
  Signal,
  unregisterOperations,
  withPredictions,
} from '@we/entities';
import { runWithGesture } from '@we/schema-shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildTemplateBag, type OperationHost, SPACE_TIER } from '../src/shared/registries/templateSurface';
import { composeWriteCheck } from '../src/shared/stores/policy/writeCheck';
import { testOperations, testPredictions } from './support/operations';

const ME = 'did:test:me';

interface Row {
  id: string;
  [field: string]: unknown;
}

let dataset: unknown;
let post: Row;

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => ME },
    { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-invoke', name: 'Invoke' }] },
  );
  dataset = (await ports.lifecycle.get('ds-invoke'))!.handle;
  post = (await (CollectionBlock as unknown as { create: (d: unknown, f: object) => Promise<Row> }).create(dataset, {
    kind: 'post',
  })) as Row;
});
afterEach(() => testPredictions.clear());

const signalsOn = () =>
  (Signal as unknown as { findAll: (d: unknown, q: object) => Promise<Row[]> }).findAll(dataset, {
    parent: { id: post.id, relation: 'signals' },
  });

describe('invokeOperation', () => {
  it('draws the write before it lands, and the real row arrives with the predicted id', async () => {
    const live = (
      Signal as unknown as {
        query: (
          d: unknown,
          q: object,
        ) => { first: Promise<unknown>; getSnapshot: () => { data?: { results: Row[] } }; dispose: () => void };
      }
    ).query(dataset, {
      parent: { id: post.id, relation: 'signals' },
    });
    await live.first;
    // The real run waits until told, as one does for a round trip.
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    registerTransactionRunner((ds, fn) => landed.then(() => runInMemoryTransaction(ds, fn)));
    const pressed = testOperations.invoke(
      'core.upsertSignal',
      { node: post.id, signalType: 'like', value: 1 },
      { dataset, invoker: ME },
    );
    // Before the real run has returned, the read already carries the reaction.
    for (let i = 0; i < 50 && !testPredictions.for(dataset).length; i++) await new Promise((r) => setTimeout(r, 1));
    const drawn = live.getSnapshot().data?.results.map((r) => r.id);
    // Nothing is stored yet: the backend's own class reads only what is.
    const stored = getEntity('Signal') as unknown as { findAll: (d: unknown, q: object) => Promise<Row[]> };
    expect(await stored.findAll(dataset, { parent: { id: post.id, relation: 'signals' } })).toEqual([]);
    land();
    await pressed;
    registerTransactionRunner(runInMemoryTransaction);
    const [made] = await signalsOn();
    expect(drawn).toEqual([made.id]);
    live.dispose();
  });
});
it('queues invocations with the same serial key, so a double press makes one reaction', async () => {
  const args = { node: post.id, signalType: 'like', value: 1 };
  await Promise.all([
    testOperations.invoke('core.upsertSignal', args, { dataset, invoker: ME }),
    testOperations.invoke('core.upsertSignal', { ...args, value: 2 }, { dataset, invoker: ME }),
  ]);
  const rows = await signalsOn();
  expect(rows.map((r) => r.value)).toEqual([2]);
});

it('withdraws the prediction when the real run fails, and says a declared error once in its own words', async () => {
  const said: string[] = [];
  await expect(
    testOperations.invoke(
      'core.setInvolvement',
      { node: post.id, agent: ME, kind: 'nope', on: true },
      { dataset, invoker: ME, notify: (m) => said.push(m) },
    ),
  ).rejects.toMatchObject({ code: 'unknownKind' });
  expect(said).toEqual(['That is not a kind of involvement this space has.']);
  expect(testPredictions.for(dataset)).toEqual([]);
});

it('says a failure the operation does not name in the caller’s words', async () => {
  const said: string[] = [];
  await expect(
    testOperations.invoke(
      'core.moveCard',
      { to: 'nowhere', card: 'c' },
      { dataset, invoker: ME, notify: (m) => said.push(m), failure: 'Could not move that card' },
    ),
  ).rejects.toBeTruthy();
  expect(said).toEqual(['Could not move that card']);
});

it('says a refused press once, from the real run, and not again from the speculation before it', async () => {
  const said: string[] = [];
  const release = registerEntityWriteCheck(
    composeWriteCheck({ error: (message: string) => said.push(message) } as never, [
      (write) => {
        if (write.kind === 'edit') throw new PolicyRefusal({ reason: 'unreadable', action: 'CollectionBlock.edit' });
      },
    ]),
  );
  try {
    await expect(
      testOperations.invoke(
        'core.editRecord',
        { entity: 'CollectionBlock', id: post.id, fields: { title: 'Refused' } },
        { dataset, invoker: ME, notify: (m) => said.push(m) },
      ),
    ).rejects.toMatchObject({ code: 'refused' });
    // The speculation ran first and was refused too; only the real run's refusal is said.
    expect(said).toHaveLength(1);
  } finally {
    release();
  }
});

/*
  Previews: an invocation's speculation alone, drawn for the surface that asked and nowhere else.

  A "surface" here is a bag, as `buildTemplateBag` makes one for a rendered template: its `ops` run
  through the composition's runner, and its data bindings — the entity stand-ins, which already draw
  the composition's predictions — are wrapped once more with the bag's own preview layer.
*/
describe('a preview', () => {
  type Live = {
    first: Promise<unknown>;
    subscribe: (fn: (s: { data?: { results: Row[] } }) => void) => () => void;
    dispose: () => void;
  };
  type Bag = {
    ops: Record<string, Record<string, (params?: unknown, options?: unknown) => Promise<unknown>>>;
    $getEntity: (name: string) => { query: (d: unknown, q: object) => Live };
  };

  const ops: OperationHost = {
    run: (name, params, options) => {
      const { admitChosen: _chosen, ...rest } = options ?? {};
      return testOperations.invoke(name, params, { ...rest, dataset, invoker: ME });
    },
    previewLayer: () => testOperations.previewLayer(),
  };
  const bindings = { $getEntity: (name: string) => (name === 'CollectionBlock' ? CollectionBlock : undefined) };
  const bagOf = (onDestructive?: () => boolean) =>
    buildTemplateBag({ ops, ...bindings }, { grants: SPACE_TIER, gesture: 'enforce', onDestructive }) as unknown as Bag;

  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    registerTransactionRunner(runInMemoryTransaction);
  });

  /** Follow the post as a surface reading through `reads` does, keeping every frame it was shown. */
  async function follow(reads: { query: (d: unknown, q: object) => Live }) {
    const live = reads.query(dataset, { where: { id: post.id } });
    const frames: (Row | undefined)[] = [];
    const stop = live.subscribe((s) => void (s.data && frames.push(s.data.results[0])));
    disposers.push(() => {
      stop();
      live.dispose();
    });
    await live.first;
    return { frames, now: () => frames[frames.length - 1] };
  }
  const settle = async (until: () => boolean) => {
    for (let i = 0; i < 50 && !until(); i++) await new Promise((r) => setTimeout(r, 1));
  };
  const stored = async () =>
    (
      await (getEntity('CollectionBlock') as unknown as { findAll: (d: unknown, q: object) => Promise<Row[]> }).findAll(
        dataset,
        { where: { id: post.id } },
      )
    )[0];
  const retitle = (title: string) => ({ entity: 'CollectionBlock', id: post.id, fields: { title } });

  it('is drawn in the bag that asked, and not in another bag, a stand-in read or the backend', async () => {
    const asking = bagOf();
    const other = bagOf();
    const here = await follow(asking.$getEntity('CollectionBlock'));
    const there = await follow(other.$getEntity('CollectionBlock'));
    const standIn = await follow(CollectionBlock as never);
    // No gesture: a preview is ambient.
    const answer = await asking.ops.core.editRecord(retitle('Draft'), { preview: 'title' });
    await settle(() => here.now()?.title === 'Draft');
    expect(here.now()?.title).toBe('Draft');
    expect(answer).toBeUndefined(); // editRecord answers with nothing; a preview answers what it would
    expect(there.now()?.title).not.toBe('Draft');
    expect(standIn.now()?.title).not.toBe('Draft');
    expect(testPredictions.for(dataset)).toEqual([]);
    expect((await stored()).title).not.toBe('Draft');
  });

  it('replaces the one under the same key, and keeps one under another', async () => {
    const asking = bagOf();
    const here = await follow(asking.$getEntity('CollectionBlock'));
    await asking.ops.core.editRecord(retitle('One'), { preview: 'title' });
    await asking.ops.core.editRecord(retitle('Two'), { preview: 'title' });
    await asking.ops.core.editRecord(
      { entity: 'CollectionBlock', id: post.id, fields: { description: 'Aside' } },
      { preview: 'description' },
    );
    await settle(() => here.now()?.title === 'Two' && here.now()?.description === 'Aside');
    expect(here.now()).toMatchObject({ title: 'Two', description: 'Aside' });
    // Ended, the one under the key goes and the other stays.
    await asking.ops.core.editRecord(undefined, { preview: 'title', end: true });
    expect(here.now()?.title).not.toBe('Two');
    expect(here.now()?.description).toBe('Aside');
  });

  it('is not what a real call is speculated from: a guarded write over a preview of its own value still predicts the write', async () => {
    registerOperations('look', {
      paint: {
        description: 'Retitle a post, writing only when the title differs.',
        params: { post: { type: 'string', required: true }, title: { type: 'string', required: true } },
        steps: [
          { find: { as: 'found', entity: 'CollectionBlock', where: { id: { $: 'post' } } } },
          {
            update: { entity: 'CollectionBlock', id: { $: 'post' }, fields: { title: { $: 'title' } } },
            when: { $: 'first(found).title != title' },
          },
        ],
      } as never,
    });
    disposers.push(() => unregisterOperations('look'));
    const previews = testOperations.previewLayer();
    /*
      The surface's read with the preview over the backend's own rows, so it is the only read that
      could say what it shows: a speculation answered from it would read the preview's title.
    */
    const here = await follow(
      withPredictions(previews, getEntity('CollectionBlock') as object, ['CollectionBlock']) as never,
    );
    await testOperations.invoke('core.editRecord', retitle('Red'), {
      dataset,
      invoker: ME,
      preview: { key: 'title' },
      previews,
    });
    await settle(() => here.now()?.title === 'Red');
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    registerTransactionRunner((ds, fn) => landed.then(() => runInMemoryTransaction(ds, fn)));
    const committing = testOperations.invoke(
      'look.paint',
      { post: post.id, title: 'Red' },
      { dataset, invoker: ME, replacesPreview: 'title', previews },
    );
    await settle(() => testPredictions.for(dataset).length > 0);
    expect(testPredictions.for(dataset).flatMap((p) => p.writes)).toContainEqual(
      expect.objectContaining({ kind: 'edit', id: post.id, fields: { title: 'Red' } }),
    );
    land();
    await committing;
    expect((await stored()).title).toBe('Red');
  });

  it('is replaced by the real call that names it in one change, with no frame of the old value', async () => {
    const asking = bagOf();
    const here = await follow(asking.$getEntity('CollectionBlock'));
    await asking.ops.core.editRecord(retitle('Red'), { preview: 'title' });
    await settle(() => here.now()?.title === 'Red');
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    registerTransactionRunner((ds, fn) => landed.then(() => runInMemoryTransaction(ds, fn)));
    const from = here.frames.length;
    const committing = runWithGesture({ at: {} as Event }, () =>
      asking.ops.core.editRecord(retitle('Red'), { replacesPreview: 'title' }),
    );
    await settle(() => testPredictions.for(dataset).length > 0);
    // The preview out and the prediction in: told once, and drawn as Red throughout.
    expect(here.frames.slice(from).map((row) => row?.title)).toEqual(['Red']);
    land();
    await committing;
    await settle(() => !testPredictions.for(dataset).length || here.frames.length > from + 1);
    for (const row of here.frames.slice(from)) expect(row?.title).toBe('Red');
  });

  it('goes when the call replacing it fails, speculated or run, and so does the call’s prediction', async () => {
    const asking = bagOf();
    const here = await follow(asking.$getEntity('CollectionBlock'));
    const before = (await stored()).title;
    // Refused: the speculation fails, so nothing is drawn and the preview goes too.
    await asking.ops.core.editRecord(retitle('Red'), { preview: 'title' });
    await settle(() => here.now()?.title === 'Red');
    const refuse = registerEntityWriteCheck((write) => {
      if (write.kind === 'edit') throw new PolicyRefusal({ reason: 'unreadable', action: 'CollectionBlock.edit' });
    });
    disposers.push(refuse);
    await expect(
      runWithGesture({ at: {} as Event }, () =>
        asking.ops.core.editRecord(retitle('Red'), { replacesPreview: 'title' }),
      ),
    ).rejects.toBeTruthy();
    await settle(() => here.now()?.title !== 'Red');
    expect(here.now()?.title).toBe(before);
    refuse();
    // Run and failed: the prediction that replaced the preview is withdrawn, leaving neither.
    await asking.ops.core.editRecord(retitle('Blue'), { preview: 'title' });
    await settle(() => here.now()?.title === 'Blue');
    registerTransactionRunner(() => Promise.reject(new Error('The backend went away')));
    await expect(
      runWithGesture({ at: {} as Event }, () =>
        asking.ops.core.editRecord(retitle('Blue'), { replacesPreview: 'title' }),
      ),
    ).rejects.toBeTruthy();
    await settle(() => here.now()?.title !== 'Blue');
    expect(here.now()?.title).toBe(before);
    expect(testPredictions.for(dataset)).toEqual([]);
  });

  it('runs a destructive operation without asking, and draws it on its own surface', async () => {
    const confirm = vi.fn(() => true);
    const asking = bagOf(confirm);
    const here = await follow(asking.$getEntity('CollectionBlock'));
    await asking.ops.core.deleteRecords({ records: [{ entity: 'CollectionBlock', id: post.id }] }, { preview: 'gone' });
    await settle(() => here.now() === undefined);
    expect(confirm).not.toHaveBeenCalled();
    expect(here.now()).toBeUndefined();
    expect(await stored()).toBeTruthy();
  });

  it('goes at once when the call replacing it is declined at the host’s question, or nobody asked for it', async () => {
    const asking = bagOf(() => false);
    const here = await follow(asking.$getEntity('CollectionBlock'));
    await asking.ops.core.deleteRecords({ records: [{ entity: 'CollectionBlock', id: post.id }] }, { preview: 'gone' });
    await settle(() => here.now() === undefined);
    // Cancelled at the confirm: nothing runs, and the card is drawn again.
    await runWithGesture({ at: {} as Event }, () =>
      asking.ops.core.deleteRecords(
        { records: [{ entity: 'CollectionBlock', id: post.id }] },
        { replacesPreview: 'gone' },
      ),
    );
    await settle(() => here.now() !== undefined);
    expect(here.now()?.id).toBe(post.id);
    // Called with nobody pressing anything: refused, and the preview goes the same way.
    await asking.ops.core.editRecord(retitle('Red'), { preview: 'title' });
    await settle(() => here.now()?.title === 'Red');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await asking.ops.core.editRecord(retitle('Red'), { replacesPreview: 'title' })).toMatchObject({
      status: 'refused',
      why: 'no-gesture',
    });
    await settle(() => here.now()?.title !== 'Red');
    expect(here.now()?.title).not.toBe('Red');
  });

  it('says nothing of a refusal, and draws nothing of it', async () => {
    const said: string[] = [];
    const release = registerEntityWriteCheck(
      composeWriteCheck({ error: (message: string) => said.push(message) } as never, [
        (write) => {
          if (write.kind === 'edit') throw new PolicyRefusal({ reason: 'unreadable', action: 'CollectionBlock.edit' });
        },
      ]),
    );
    disposers.push(release);
    const asking = bagOf();
    const here = await follow(asking.$getEntity('CollectionBlock'));
    expect(await asking.ops.core.editRecord(retitle('Red'), { preview: 'title' })).toBeUndefined();
    await settle(() => here.now()?.title === 'Red');
    expect(here.now()?.title).not.toBe('Red');
    expect(said).toEqual([]);
    // The same write pressed for real is said.
    await expect(
      runWithGesture({ at: {} as Event }, () => asking.ops.core.editRecord(retitle('Red'))),
    ).rejects.toBeTruthy();
    expect(said).toHaveLength(1);
  });
});
