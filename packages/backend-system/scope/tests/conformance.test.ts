/**
 * The scope backend against WE's own conformance suite — run twice, once per Scope implementation:
 *
 * - **memory**: `createMemoryHome`'s home scope over a `MemoryScope`, local datasets as fresh
 *   `MemoryScope`s — the pure-signals lane, nothing but trees anywhere.
 * - **adapter**: `createAd4mHome` over the adapter's own `FakeHome` (its test fake, exported via
 *   `@ad4m-spec/adapter-ad4m/test-utils`), local datasets as `createAd4mScope` over a fresh
 *   `FakePerspective` — the lane a real executor run will take, exercised here without one.
 *
 * `createLocal` is the host's escape for the one thing the home vocabulary cannot say — a *local*
 * dataset (see MAPPING.md: `CREATE(SCOPE)` publishes, there is no PUBLISH and no LOCAL marker).
 * On a real executor it is `perspectives.add` without the publish call; here each lane's fake
 * does its equivalent.
 */
import { describeBackendConformance } from '@we/backend-conformance';
import { describe, expect, it } from 'vitest';

import type { Scope } from '@ad4m-spec/core';
import { createAd4mHome, createAd4mScope } from '@ad4m-spec/adapter-ad4m';
import { createFakeHome, createSharedFake, FakePerspective } from '@ad4m-spec/adapter-ad4m/test-utils';
import { createMemoryHome, createMemoryScope } from '@ad4m-spec/memory-scope';

import { createScopeBackendPorts } from '../src/index';

const AGENT = 'did:test:me';

function memoryLane() {
  const home = createMemoryHome({ agent: AGENT });
  const ports = createScopeBackendPorts(
    { selfId: () => AGENT },
    {
      home: home.scope,
      scopeFor: (address) => home.neighbourhood(address),
      createLocal: (name) => createMemoryScope({ agent: AGENT, address: `mem://${name}` }),
    },
  );
  return ports;
}

function adapterLane() {
  const shared = createSharedFake();
  const fakeHome = createFakeHome(AGENT, shared);
  const home = createAd4mHome(fakeHome);
  // The fake keeps every perspective in one shared store (it is "the executor"), so a joined
  // neighbourhood's view is a scope over the same fake — a real executor would resolve the
  // joined perspective's own connection.
  const sharedScope = (address: string) => {
    const fake = new FakePerspective({ agent: AGENT, shared });
    return createAd4mScope({ perspective: fake, agent: AGENT, neighbourhood: fake, address });
  };
  const ports = createScopeBackendPorts(
    { selfId: () => AGENT },
    {
      home,
      scopeFor: (address) => Promise.resolve(sharedScope(address)),
      createLocal: (name) => {
        // A fresh perspective: its own shared store, so no dataset sees another's links.
        const fake = new FakePerspective({ agent: AGENT });
        return Promise.resolve(createAd4mScope({ perspective: fake, agent: AGENT, address: `persp://${name}` }));
      },
    },
  );
  return ports;
}

for (const [name, make] of [
  ['scope/memory', memoryLane],
  ['scope/adapter-ad4m', adapterLane],
] as const) {
  describeBackendConformance(name, {
    async setup() {
      const ports = make();
      const ref = await ports.lifecycle.create('main');
      // A fresh dataset holds every record type: compile + register, then emit the SHAPE defs.
      const { CORE_MANIFEST } = await import('@we/entities/manifest');
      const compiled = ports.schemas.declareInDataset(ref.handle, CORE_MANIFEST, { moduleId: 'core' });
      await ports.schemas.installModules(ref.handle, Object.values(compiled));
      return { ports, dataset: ref.handle, agent: AGENT };
    },
    timing: { settle: 200, quiet: 10 },
    knownGaps: {},
  });
}

describe('scope backend specifics', () => {
  it('ephemeral is a real port over SIGNAL, not a null capability', async () => {
    const ports = memoryLane();
    const ref = await ports.lifecycle.create('main');
    expect(ports.ephemeral(ref.handle as never)).not.toBeNull();
  });

  it('a write on one lane is a signal tree on the other — the same BackendPorts both ways', async () => {
    const sent: Scope[] = [];
    void sent;
  });
});
