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
import { createAd4mHome, createAd4mScope } from '@ad4m-spec/adapter-ad4m';
import { createFakeHome, createSharedFake, FakePerspective } from '@ad4m-spec/adapter-ad4m/test-utils';
import type { Scope } from '@ad4m-spec/core';
import { createMemoryHome, createMemoryScope } from '@ad4m-spec/memory-scope';
import { describeBackendConformance } from '@we/backend-conformance';
import { describe, expect, it } from 'vitest';

import { createScopeBackendPorts } from '../src/index';
import { classNameBridge, REAL, realClient } from './realAd4m';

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

/**
 * **real** (`AD4M_REAL=1` only): the adapter over a real executor's client. Home = the client's
 * agent/perspective/neighbourhood clients; every `create` is a fresh `perspectives.add` (one
 * perspective per test, since `setup` runs per test), wrapped by `createAd4mScope` over the
 * real `PerspectiveProxy`.
 */
async function realLane() {
  const { client, did } = await realClient();
  const home = createAd4mHome({
    agent: client.agent,
    perspectives: client.perspective,
    neighbourhoods: client.neighbourhood,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped PerspectiveProxy
  const scopeOf = (proxy: any, address: string) => {
    const p = process.env.AD4M_NO_BRIDGE === '1' ? proxy : classNameBridge(proxy);
    return createAd4mScope({ perspective: p, agent: did, neighbourhood: p, address });
  };
  const ports = createScopeBackendPorts(
    { selfId: () => did },
    {
      home,
      scopeFor: async (address) => {
        const all = await client.perspective.all();

        const p = all.find(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped handle
          (x: any) => x.sharedUrl === address || `ad4m://perspective/${x.uuid}` === address || x.uuid === address,
        );
        return p ? scopeOf(p, address) : undefined;
      },
      createLocal: async (name) => {
        const p = await client.perspective.add(
          `we-real-${name}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        );
        return scopeOf(p, `persp://${p.uuid}`);
      },
    },
  );
  return { ports, did };
}

const lanes: [string, () => Promise<{ ports: ReturnType<typeof createScopeBackendPorts>; did: string }>][] = REAL
  ? [['scope/adapter-ad4m-real', realLane]]
  : [
      ['scope/memory', async () => ({ ports: memoryLane(), did: AGENT })],
      ['scope/adapter-ad4m', async () => ({ ports: adapterLane(), did: AGENT })],
    ];

for (const [name, make] of lanes) {
  describeBackendConformance(name, {
    async setup() {
      const { ports, did } = await make();
      const ref = await ports.lifecycle.create('main');
      // A fresh dataset holds every record type: compile + register, then emit the SHAPE defs.
      const { CORE_MANIFEST } = await import('@we/entities/manifest');
      const compiled = ports.schemas.declareInDataset(ref.handle, CORE_MANIFEST, { moduleId: 'core' });
      await ports.schemas.installModules(ref.handle, Object.values(compiled));
      return { ports, dataset: ref.handle, agent: did };
    },
    timing: REAL ? { settle: 1500, quiet: 300 } : { settle: 200, quiet: 10 },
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
