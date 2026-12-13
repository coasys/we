/**
 * The three ways the scope backend's tests reach a Scope — one place, so every test file runs the
 * same wiring the app does: a home scope plus `scopeFor(address)`, nothing else.
 *
 * - **memory**: `createMemoryHome` over a registry (several agents → one shared registry).
 * - **adapter**: `createAd4mHome` + `createAd4mScope` over the adapter's fake executor. Each
 *   perspective gets its own fake store (keyed by the perspective a neighbourhood was published
 *   from, so a joined neighbourhood shares it); the signal bus and the agent language are shared.
 * - **real** (`AD4M_REAL=1`): the same over a real executor's `Ad4mClient`.
 */
import { createAd4mHome, createAd4mScope } from '@ad4m-spec/adapter-ad4m';
import { createFakeHome, createSharedFake, FakePerspective } from '@ad4m-spec/adapter-ad4m/test-utils';
import type { Scope, Tree } from '@ad4m-spec/core';
import { createMemoryHome, createNeighbourhoodRegistry, type NeighbourhoodRegistry } from '@ad4m-spec/memory-scope';

import { createScopeBackendPorts, type ScopeBackendOptions } from '../src/index';
import { realClient, signalsOf } from './realAd4m';

export type Ports = ReturnType<typeof createScopeBackendPorts>;

/** Records every signal tree a scope is sent — the port call log. */
export function logged(scope: Scope, log: Tree[]): Scope {
  return {
    send: (signal) => {
      log.push(signal);
      return scope.send(signal);
    },
    on: (handle, l) => scope.on(handle, l),
    ...(scope.as ? { as: (agent: string) => logged(scope.as!(agent), log) } : {}),
  } as Scope;
}

export interface LaneOptions {
  /** Every dataset-scope signal lands here. */
  log?: Tree[];
  /** Every home signal lands here. */
  homeLog?: Tree[];
}

export function memoryOptions(
  agent: string,
  registry: NeighbourhoodRegistry = createNeighbourhoodRegistry(),
  lane: LaneOptions = {},
): ScopeBackendOptions {
  const home = createMemoryHome({ agent, neighbourhoods: registry });
  return {
    home: lane.homeLog ? logged(home.scope, lane.homeLog) : home.scope,
    scopeFor: (address) => {
      const s = home.neighbourhood(address);
      return s && (lane.log ? logged(s, lane.log) : s);
    },
  };
}

export function memoryPorts(agent: string, registry?: NeighbourhoodRegistry, lane: LaneOptions = {}): Ports {
  return createScopeBackendPorts({ selfId: () => agent }, memoryOptions(agent, registry, lane));
}

type SharedFake = ReturnType<typeof createSharedFake>;

export function adapterOptions(
  agent: string,
  shared: SharedFake = createSharedFake(),
  lane: LaneOptions = {},
): ScopeBackendOptions {
  const fakeHome = createFakeHome(agent, shared);
  const files = new FakePerspective({ agent, shared });
  const home = createAd4mHome({ ...fakeHome, expressions: files });
  // One store per origin perspective, across agents (a neighbourhood's joiners share its store).
  const stores = (storesOf.get(shared) ?? storesOf.set(shared, new Map()).get(shared))!;
  const views = new Map<string, Scope>();
  return {
    home: lane.homeLog ? logged(home, lane.homeLog) : home,
    async scopeFor(address) {
      const all = await fakeHome.perspectives.all();
      const h = all.find((x) => `ad4m://perspective/${x.uuid}` === address || x.sharedUrl === address);
      if (!h) return undefined;
      const origin = (h.sharedUrl && shared.neighbourhoods.get(h.sharedUrl)) || h.uuid;
      const existing = views.get(h.uuid);
      if (existing) return existing;
      let store = stores.get(origin);
      if (!store) stores.set(origin, (store = createSharedFake()));
      // The signal bus is the network: one for every agent of the test.
      store.signalBus = shared.signalBus;
      const fake = new FakePerspective({ agent, shared: store });
      const scope = createAd4mScope({ perspective: fake, agent, neighbourhood: fake, address });
      const view = lane.log ? logged(scope, lane.log) : scope;
      views.set(h.uuid, view);
      return view;
    },
  };
}
const storesOf = new WeakMap<SharedFake, Map<string, SharedFake>>();

export function adapterPorts(agent: string, shared?: SharedFake, lane: LaneOptions = {}): Ports {
  return createScopeBackendPorts({ selfId: () => agent }, adapterOptions(agent, shared, lane));
}

/** The real lane: one executor, its client's agent/perspective/neighbourhood/expression clients. */
export async function realOptions(lane: LaneOptions = {}): Promise<{ options: ScopeBackendOptions; did: string }> {
  const { client, did } = await realClient();
  const home = createAd4mHome({
    agent: client.agent,
    perspectives: client.perspective,
    neighbourhoods: client.neighbourhood,
    expressions: client.expression,
  });
  const views = new Map<string, Scope>();
  return {
    did,
    options: {
      home: lane.homeLog ? logged(home, lane.homeLog) : home,
      async scopeFor(address) {
        const all = await client.perspective.all();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped PerspectiveProxy
        const p = all.find((x: any) => `ad4m://perspective/${x.uuid}` === address || x.sharedUrl === address);
        if (!p) return undefined;
        const existing = views.get(p.uuid);
        if (existing) return existing;
        const scope = createAd4mScope({ perspective: p, agent: did, neighbourhood: signalsOf(p), address });
        const view = lane.log ? logged(scope, lane.log) : scope;
        views.set(p.uuid, view);
        return view;
      },
    },
  };
}
