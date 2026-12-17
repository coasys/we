/**
 * The ports that go through the home scope — lifecycle, agent session, profiles, files — on both
 * scope implementations, with two agents. The home call log proves each went out as signals.
 */
import { createSharedFake } from '@ad4m-spec/adapter-ad4m/test-utils';
import type { Tree } from '@ad4m-spec/core';
import { createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
import { describe, expect, it } from 'vitest';

import { adapterPorts, memoryPorts, type Ports } from './lanes';

const ALICE = 'did:test:alice';
const BOB = 'did:test:bob';

const lanes: [string, (homeLog: Tree[]) => { alice: Ports; bob: Ports }][] = [
  [
    'memory-scope',
    (homeLog) => {
      const r = createNeighbourhoodRegistry();
      return { alice: memoryPorts(ALICE, r, { homeLog }), bob: memoryPorts(BOB, r) };
    },
  ],
  [
    'adapter-ad4m (fake)',
    (homeLog) => {
      const s = createSharedFake();
      return { alice: adapterPorts(ALICE, s, { homeLog }), bob: adapterPorts(BOB, s) };
    },
  ],
];

const symbolsOf = (log: Tree[]) => log.map((s) => [s.symbol, ...(s.children ?? []).map((c) => c.symbol)].join('/'));

for (const [lane, make] of lanes) {
  describe(`home-backed ports — ${lane}`, () => {
    it('create is local, publish shares it under the same id, join and members see both agents', async () => {
      const log: Tree[] = [];
      const { alice, bob } = make(log);
      const ref = await alice.lifecycle.create('garden');
      expect(ref.name).toBe('garden');
      expect(ref.sharedUri).toBeUndefined();
      expect(symbolsOf(log)).toContain('EMIT/CREATE');

      const { uri } = await alice.lifecycle.publish!(ref.id);
      const after = await alice.lifecycle.get(ref.id);
      expect(after?.id).toBe(ref.id);
      expect(after?.sharedUri).toBe(uri);
      expect(symbolsOf(log)).toContain('EMIT/PUBLISH');

      const joined = await bob.lifecycle.join!(uri);
      expect(joined.sharedUri).toBe(uri);
      if (lane.startsWith('adapter')) {
        // The fake knows members (otherAgents); memory homes have no membership list.
        expect(await alice.lifecycle.members!(ref.id)).toEqual([BOB]);
      }
      expect((await alice.lifecycle.list()).map((r) => r.id)).toEqual([ref.id]);

      await alice.lifecycle.remove(ref.id);
      expect(await alice.lifecycle.get(ref.id)).toBeNull();
      expect(symbolsOf(log)).toContain('EMIT/LEAVE');
    });

    it('subscribe announces an added and a removed dataset', async () => {
      const { alice } = make([]);
      const added: string[] = [];
      const removed: string[] = [];
      const stop = alice.lifecycle.subscribe!({
        onAdded: (r) => added.push(r.name),
        onRemoved: (id) => removed.push(id),
      });
      await new Promise((r) => setTimeout(r, 10));
      const ref = await alice.lifecycle.create('one');
      await new Promise((r) => setTimeout(r, 10));
      await alice.lifecycle.remove(ref.id);
      await new Promise((r) => setTimeout(r, 10));
      stop();
      expect(added).toEqual(['one']);
      expect(removed).toEqual([ref.id]);
    });

    it('agentSession.me is /ME', async () => {
      const log: Tree[] = [];
      const { alice } = make(log);
      expect(await alice.agentSession.me()).toMatchObject({ id: ALICE, did: ALICE });
      expect(await alice.agentSession.status()).toEqual({ hasAgent: true, unlocked: true });
      expect(await alice.agentSession.signOut()).toBe(false);
      expect(symbolsOf(log)).toContain('ASK/PATTERN');
    });

    it('a published profile, partial updates and an uploaded avatar read back — also by the other agent', async () => {
      const log: Tree[] = [];
      const { alice, bob } = make(log);
      expect(await bob.profiles.get(ALICE)).toMatchObject({ did: ALICE, firstName: '', handle: '' });

      const avatar = await alice.profiles.uploadFile({ base64: 'aGk=', mimeType: 'image/png', name: 'a.png' });
      await alice.profiles.publish({ firstName: 'Ann', handle: 'ann', avatarUrl: avatar });
      await alice.profiles.publish({ bio: 'birds', location: { latitude: 1.5, longitude: 2, city: 'Berlin' } });
      await alice.profiles.publish({ handle: '' });

      for (const reader of [alice, bob]) {
        expect(await reader.profiles.get(ALICE)).toMatchObject({
          did: ALICE,
          firstName: 'Ann',
          handle: '',
          bio: 'birds',
          avatar: 'data:image/png;base64,aGk=',
          location: { latitude: 1.5, longitude: 2, city: 'Berlin' },
        });
      }
      expect(symbolsOf(log)).toEqual(expect.arrayContaining(['EMIT/PROFILE', 'RESOLVE/PUT']));
    });
  });
}

describe('workflows across two agents', () => {
  for (const [lane, make] of lanes) {
    it(`two agents agree a move; each sees the other's ask — ${lane}`, async () => {
      const { alice, bob } = make([]);
      const local = await alice.lifecycle.create('flow');
      const { uri } = await alice.lifecycle.publish!(local.id);
      const a = (await alice.lifecycle.get(local.id))!.handle;
      const b = (await bob.lifecycle.join!(uri)).handle;
      const def = {
        name: 'Review',
        entities: [],
        states: [{ name: 'todo' }, { name: 'done', requires: [{ kind: 'approvals' as const, count: 2 }] }],
        transitions: [{ from: 'todo', to: 'done' }],
      };
      await alice.workflows!.install(a, def);
      expect((await bob.workflows!.read(b, 'Review'))?.states.map((s) => s.name)).toEqual(['todo', 'done']);

      const seen: string[][] = [];
      const stop = await bob.workflows!.watch(b, 'Review', (v) =>
        seen.push(v.items.flatMap((i) => i.waiting?.flatMap((w) => w.approvers) ?? [])),
      );
      expect(await alice.workflows!.move(a, 'Review', 'rec-1', 'done')).toMatchObject({
        outcome: 'waiting',
        approvers: [ALICE],
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(seen.at(-1)).toEqual([ALICE]);
      expect(await bob.workflows!.move(b, 'Review', 'rec-1', 'done')).toMatchObject({
        outcome: 'moved',
        state: 'done',
      });
      expect((await alice.workflows!.history(a, 'Review', 'rec-1')).map((m) => m.approvers)).toEqual([[ALICE, BOB]]);
      stop();
    });
  }
});
