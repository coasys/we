/**
 * Ephemeral delivery between two agents: what `ephemeral.no-echo` in the conformance suite cannot
 * show (it passes when nothing is sent at all — which is what an `EMIT(SIGNAL …)` did).
 *
 * Two agents share one neighbourhood: alice creates a local scope and `PUBLISH`es it, bob `JOIN`s it. Each
 * runs its own `createScopeBackendPorts`. Run on both scope implementations: `memory-scope`
 * (shared registry) and `adapter-ad4m` over its fake (one shared signal bus).
 */
import { createSharedFake } from '@ad4m-spec/adapter-ad4m/test-utils';
import type { Tree } from '@ad4m-spec/core';
import { createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
import type { DatasetHandle, PublishResult } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { adapterPorts, memoryPorts, type Ports } from './lanes';

const ALICE = 'did:test:alice';
const BOB = 'did:test:bob';

function memoryPair(log: Tree[]): { alice: Ports; bob: Ports } {
  const registry = createNeighbourhoodRegistry();
  return { alice: memoryPorts(ALICE, registry, { log }), bob: memoryPorts(BOB, registry, { log }) };
}

function adapterPair(log: Tree[]): { alice: Ports; bob: Ports } {
  const shared = createSharedFake();
  return { alice: adapterPorts(ALICE, shared, { log }), bob: adapterPorts(BOB, shared, { log }) };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

for (const [lane, pair] of [
  ['memory-scope', memoryPair],
  ['adapter-ad4m (fake)', adapterPair],
] as const) {
  describe(`ephemeral between two agents — ${lane}`, () => {
    async function joined() {
      const log: Tree[] = [];
      const { alice, bob } = pair(log);
      const local = await alice.lifecycle.create('room');
      const { uri } = await alice.lifecycle.publish!(local.id);
      const a = (await alice.lifecycle.get(local.id))!;
      const b = await bob.lifecycle.join!(uri);
      const ea = alice.ephemeral(a.handle as DatasetHandle)!;
      const eb = bob.ephemeral(b.handle as DatasetHandle)!;
      return { log, ea, eb };
    }

    it('a broadcast reaches the other agent, from = the sender, as a top-level SIGNAL', async () => {
      const { log, ea, eb } = await joined();
      const got: [string, unknown][] = [];
      const echo: unknown[] = [];
      eb.channel('typing').onMessage((from, payload) => got.push([from, payload]));
      ea.channel('typing').onMessage((_from, payload) => echo.push(payload));
      const results: PublishResult[] = [];
      ea.channel('typing').onPublishResult?.((r) => results.push(r));

      ea.channel('typing').publish({ typing: true, n: 1 });
      await settle();

      expect(got).toEqual([[ALICE, { typing: true, n: 1 }]]);
      expect(echo).toEqual([]);
      expect(results.map((r) => r.ok)).toEqual([true]);
      const sent = log.filter((s) => s.symbol === 'SIGNAL');
      expect(sent).toHaveLength(1);
      expect(log.some((s) => s.symbol === 'EMIT' && s.children?.some((c) => c.symbol === 'SIGNAL'))).toBe(false);
    });

    it('TO reaches only the named agent', async () => {
      const { ea, eb } = await joined();
      const got: unknown[] = [];
      eb.channel('dm').onMessage((_f, p) => got.push(p));
      ea.channel('dm').publish('for bob', { agentId: BOB });
      ea.channel('dm').publish('for carol', { agentId: 'did:test:carol' });
      await settle();
      expect(got).toEqual(['for bob']);
    });

    it('tags do not cross', async () => {
      const { ea, eb } = await joined();
      const got: unknown[] = [];
      eb.channel('a').onMessage((_f, p) => got.push(p));
      ea.channel('b').publish('x');
      await settle();
      expect(got).toEqual([]);
    });
  });
}
