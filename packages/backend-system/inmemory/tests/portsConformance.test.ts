/**
 * The in-memory bundle against the shared conformance suite — the same cases every backend runs.
 *
 * Writes notify synchronously here, so the timings are as short as a timer allows, and there are no
 * known gaps: this is the reference, and a case it fails is a case written wrong.
 */
import { describeBackendConformance } from '@we/backend-conformance';
import { describe, expect, it } from 'vitest';

import { createInMemoryBackendPorts } from '../src/lifecycle';

const AGENT = 'did:test:me';

function makePorts(self: () => string = () => AGENT) {
  return createInMemoryBackendPorts(
    { selfId: self },
    { agent: { id: AGENT, unlocked: true }, datasets: [{ id: 'ds-main', name: 'Main' }] },
  );
}

describeBackendConformance('in-memory', {
  async setup() {
    let self = AGENT;
    const ports = makePorts(() => self);
    const dataset = (await ports.lifecycle.get('ds-main'))!.handle;
    // Another agent on the same backend: who the ports speak as, for as long as the work runs.
    const as = async <T>(agent: string, work: () => Promise<T>): Promise<T> => {
      const before = self;
      self = agent;
      try {
        return await work();
      } finally {
        self = before;
      }
    };
    return { ports, dataset, agent: AGENT, as };
  },
  timing: { settle: 200, quiet: 10 },
});

describe('in-memory specifics', () => {
  it('ephemeral is a real port, not the capability reporting itself absent', async () => {
    // The shared suite accepts null as "no ephemeral here". This backend has a bus, so it must say so.
    const ports = makePorts();
    const dataset = (await ports.lifecycle.get('ds-main'))!;
    expect(ports.ephemeral(dataset.handle as never)).not.toBeNull();
  });
});
