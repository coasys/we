/**
 * Ephemeral delivery between two agents: what `ephemeral.no-echo` in the conformance suite cannot
 * show (it passes when nothing is sent at all — which is what an `EMIT(SIGNAL …)` did).
 *
 * Two agents share one neighbourhood: alice creates it with `CREATE(SCOPE)`, bob `JOIN`s it. Each
 * runs its own `createScopeBackendPorts`. Run on both scope implementations: `memory-scope`
 * (shared registry) and `adapter-ad4m` over its fake (one shared signal bus).
 */
import { createAd4mHome, createAd4mScope } from '@ad4m-spec/adapter-ad4m';
import { createFakeHome, createSharedFake, FakePerspective } from '@ad4m-spec/adapter-ad4m/test-utils';
import type { Scope, Tree } from '@ad4m-spec/core';
import { createMemoryHome, createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
import type { DatasetHandle, PublishResult } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

import { createScopeBackendPorts } from '../src/index';

const ALICE = 'did:test:alice';
const BOB = 'did:test:bob';

type Ports = ReturnType<typeof createScopeBackendPorts>;

/** Records every signal tree a scope is sent — the port call log. */
function logged(scope: Scope, log: Tree[]): Scope {
  return {
    send: (signal) => {
      log.push(signal);
      return scope.send(signal);
    },
    on: (handle, l) => scope.on(handle, l),
    as: (agent) => logged(scope.as(agent), log),
  };
}

function memoryPair(log: Tree[]): { alice: Ports; bob: Ports } {
  const registry = createNeighbourhoodRegistry();
  const make = (agent: string) => {
    const home = createMemoryHome({ agent, neighbourhoods: registry });
    return createScopeBackendPorts(
      { selfId: () => agent },
      {
        home: home.scope,
        scopeFor: (address) => {
          const s = home.neighbourhood(address);
          return s && logged(s, log);
        },
      },
    );
  };
  return { alice: make(ALICE), bob: make(BOB) };
}

function adapterPair(log: Tree[]): { alice: Ports; bob: Ports } {
  const shared = createSharedFake();
  const make = (agent: string) => {
    const home = createAd4mHome(createFakeHome(agent, shared));
    return createScopeBackendPorts(
      { selfId: () => agent },
      {
        home,
        scopeFor: (address) => {
          const fake = new FakePerspective({ agent, shared });
          return logged(createAd4mScope({ perspective: fake, agent, neighbourhood: fake, address }), log);
        },
      },
    );
  };
  return { alice: make(ALICE), bob: make(BOB) };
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
      const a = await alice.lifecycle.create('room');
      const b = await bob.lifecycle.join(a.sharedUri!);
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
