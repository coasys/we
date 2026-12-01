/**
 * The space store's involvements part: joining a record's roster, and what is drawn ahead of the data
 * forgotten with the space. The kinds of involvement a space names are the vocabulary part's
 * (`spaceVocabulary.test.ts`).
 *
 * Run once under each reactivity port, against the in-memory backend.
 */
import { CollectionBlock, Involvement, SignalType } from '@we/entities';
import { afterEach, describe, expect, it } from 'vitest';

import { createSpaceInvolvements, type SpaceInvolvements } from '../src/shared/stores/space/involvements';
import { reactivityPorts } from './support/engines';
import { testPredictions } from './support/operations';
import { flush, ME, type SpaceHarness, spaceHarness } from './support/spaceParts';

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
    testPredictions.clear();
  });

  interface Built {
    h: SpaceHarness;
    involvements: SpaceInvolvements;
    orderResets: { count: number };
    setPath: (path: string) => void;
  }

  async function build(): Promise<Built> {
    const h = await spaceHarness(makePort(), [
      { id: 'ds-a', name: 'Allotment' },
      { id: 'ds-b', name: 'Bakery' },
    ]);
    const { reactivity } = h;
    const orderResets = { count: 0 };
    const [path, setPath] = reactivity.signal('/space/ds-a');
    let involvements!: SpaceInvolvements;
    disposers.push(
      reactivity.root(() => {
        involvements = createSpaceInvolvements({
          ...h.ctx,
          signalOrder: { reset: () => void orderResets.count++, orders: () => ({}), hold: () => {} },
          routeStore: { currentPath: path, params: () => ({}) },
        });
      }),
    );
    return { h, involvements, orderResets, setPath };
  }

  it('forgets every prediction and settled order when the space changes', async () => {
    const { h, orderResets } = await build();
    h.datasets.show('ds-a');
    await flush();
    const resetsInA = orderResets.count;
    const handle = (await h.datasets.get('ds-a')).handle;
    testPredictions.predict(handle, 'press', [{ kind: 'delete', entity: 'Signal', id: 's1' }]);
    h.datasets.show('ds-b');
    await flush();
    expect(testPredictions.for(handle)).toEqual([]);
    expect(orderResets.count).toBeGreaterThan(resetsInA);
  });

  it('forgets every held order when the address changes', async () => {
    const { h, orderResets, setPath } = await build();
    h.datasets.show('ds-a');
    await flush();
    const before = orderResets.count;
    setPath('/space/ds-a/cards');
    expect(orderResets.count).toBe(before + 1);
  });

  it('puts this agent alone on a record’s roster, and takes it off', async () => {
    const { h, involvements } = await build();
    h.datasets.show('ds-a');
    await flush();
    const handle = (await h.datasets.get('ds-a')).handle;
    const event = await CollectionBlock.create(handle, { kind: 'event' });
    await involvements.members.setAttending(event.id, true);
    expect((await CollectionBlock.findOne(handle, { where: { id: event.id } }))?.participants).toEqual([ME]);
    await involvements.members.setAttending(event.id, false);
    expect((await CollectionBlock.findOne(handle, { where: { id: event.id } }))?.participants ?? []).toEqual([]);
  });

  it('puts somebody on a record under a kind it names, and takes them off', async () => {
    const { h } = await build();
    h.datasets.show('ds-a');
    await flush();
    const handle = (await h.datasets.get('ds-a')).handle;
    await h.ctx.runCore('createInvolvementType', { name: 'Shepherd', semantic: 'responsible' });
    const task = await CollectionBlock.create(handle, { kind: 'post' });
    const rows = async () =>
      ((await Involvement.findAll(handle, {})) as Involvement[]).map((row) => [row.agent, row.kind]);
    // As a template invokes it: the kind just named is one the operation finds.
    const set = (on: boolean) =>
      h.ctx.runCore('setInvolvement', { node: task.id, agent: 'did:key:z6MkAnna', kind: 'shepherd', on });
    await set(true);
    expect(await rows()).toEqual([['did:key:z6MkAnna', 'shepherd']]);
    await set(false);
    expect(await rows()).toEqual([]);
    expect(h.toasts.said).toEqual([]);
  });

  it('retires a reaction type by its slug and brings it back, leaving it readable throughout', async () => {
    const { h } = await build();
    h.datasets.show('ds-a');
    await flush();
    const handle = (await h.datasets.get('ds-a')).handle;
    const like = await SignalType.create(handle, { slug: 'like', name: 'Like' });
    const retired = async () => (await SignalType.findOne(handle, { where: { id: like.id } }))?.retired;
    await h.ctx.runCore('setSignalTypeRetired', { slug: 'like', retired: true });
    expect(await retired()).toBe(true);
    await h.ctx.runCore('setSignalTypeRetired', { slug: 'like', retired: false });
    expect(await retired()).toBe(false);
  });

  it('leaves the roster alone for a record that is not there', async () => {
    const { h, involvements } = await build();
    h.datasets.show('ds-a');
    await flush();
    await involvements.members.setAttending('nothing-here', true);
    expect(h.toasts.said).toEqual([]);
  });
});
