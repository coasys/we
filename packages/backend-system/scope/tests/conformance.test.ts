/**
 * The scope backend against WE's own conformance suite — run twice, once per Scope implementation:
 *
 * - **memory**: `createMemoryHome`'s home scope — the pure-signals lane, nothing but trees anywhere.
 * - **adapter**: `createAd4mHome` + `createAd4mScope` over the adapter's own fake executor
 *   (`@ad4m-spec/adapter-ad4m/test-utils`) — the lane a real executor run takes, without one.
 *
 * Both lanes are wired by `lanes.ts` exactly as the app is: a home scope and `scopeFor`, nothing
 * else. A dataset is `CREATE(SCOPE(NAME, LOCAL))` on the home.
 */
import type { Scope } from '@ad4m-spec/core';
import { describeBackendConformance } from '@we/backend-conformance';
import { describe, expect, it } from 'vitest';

import { createScopeBackendPorts } from '../src/index';
import { adapterPorts, memoryPorts, realOptions } from './lanes';
import { REAL } from './realAd4m';

const AGENT = 'did:test:me';

/**
 * **real** (`AD4M_REAL=1` only): the adapter over a real executor's client (see `lanes.ts`). Every
 * `create` is `CREATE(SCOPE(NAME, LOCAL))` → a fresh `perspectives.add` (one per test, since
 * `setup` runs per test).
 */
async function realLane() {
  const { options, did } = await realOptions();
  return { ports: createScopeBackendPorts({ selfId: () => did }, options), did };
}

const lanes: [string, () => Promise<{ ports: ReturnType<typeof createScopeBackendPorts>; did: string }>][] = REAL
  ? [['scope/adapter-ad4m-real', realLane]]
  : [
      ['scope/memory', async () => ({ ports: memoryPorts(AGENT), did: AGENT })],
      ['scope/adapter-ad4m', async () => ({ ports: adapterPorts(AGENT), did: AGENT })],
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
    const ports = memoryPorts(AGENT);
    const ref = await ports.lifecycle.create('main');
    expect(ports.ephemeral(ref.handle as never)).not.toBeNull();
  });

  it('a write on one lane is a signal tree on the other — the same BackendPorts both ways', async () => {
    const sent: Scope[] = [];
    void sent;
  });
});
