/**
 * Which computers `createAd4mBackendPorts` gives the host port: the desktop, whose custody adds
 * hosts, and no other. A phone's custody says `addsHost: false`; a computer without custody has no
 * executor of its own to sign a tenant session with.
 */
import { describe, expect, it } from 'vitest';

import { createAd4mBackendPorts } from '../src/backendPortsAdapter';
import type { Ad4mCustodyHost } from '../src/identityPort';

const desktop = {
  publicState: async () => ({ did: null }),
} as unknown as Ad4mCustodyHost;

// A client that answers every member and call with itself: building the ports only wires them up.
const client: unknown = new Proxy(() => {}, {
  get: (_target, key) => (key === 'then' ? undefined : client),
  apply: () => client,
});

const ports = (custody?: Ad4mCustodyHost) =>
  createAd4mBackendPorts(client, { selfId: () => undefined }, custody ? { custody } : {});

describe('the host port', () => {
  it('is given to the desktop, and not to a phone or a computer without custody', () => {
    expect(ports(desktop).hosts).toBeDefined();
    expect(ports({ ...desktop, addsHost: false }).hosts).toBeUndefined();
    expect(ports().hosts).toBeUndefined();
  });
});

describe('the host port when another host serves this computer', () => {
  // Every other member answers with the recursive client: only `host.info` says which executor it was.
  const named = (name: string, calls: string[]): unknown =>
    new Proxy(() => {}, {
      get: (_target, key) =>
        key === 'host'
          ? {
              info: async () => {
                calls.push(name);
                return { multiUser: true };
              },
            }
          : key === 'then'
            ? undefined
            : client,
      apply: () => client,
    });

  it('administers the serving executor, not the computer’s own, which only signs', async () => {
    const calls: string[] = [];
    const served = createAd4mBackendPorts(
      named('serving', calls),
      { selfId: () => undefined },
      { custody: desktop, identityClient: named('own', calls), administersNode: true },
    );
    await served.hosts!.operator!.info();
    expect(calls).toEqual(['serving']);
  });

  it('shows no operator surface when the serving session is only a tenant of that host', async () => {
    const calls: string[] = [];
    const served = createAd4mBackendPorts(
      named('serving', calls),
      { selfId: () => undefined },
      { custody: desktop, identityClient: named('own', calls), administersNode: false },
    );
    expect(served.hosts!.operator).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('administers this computer’s executor when it serves itself', async () => {
    const calls: string[] = [];
    const own = createAd4mBackendPorts(named('own', calls), { selfId: () => undefined }, { custody: desktop });
    await own.hosts!.operator!.info();
    expect(calls).toEqual(['own']);
  });
});

describe('the hosting listing port', () => {
  const answering = (name: string, calls: string[]): unknown =>
    new Proxy(() => {}, {
      get: (_target, key) =>
        key === 'hostingIndex'
          ? {
              status: async () => {
                calls.push(name);
                return {
                  config: { url: '', enabled: false },
                  hasOperator: true,
                  allowed: null,
                  local: null,
                  indexError: null,
                };
              },
            }
          : key === 'then'
            ? undefined
            : client,
      apply: () => client,
    });

  it('lists the device that serves this session, not the computer that only signs', async () => {
    const calls: string[] = [];
    const served = createAd4mBackendPorts(
      answering('serving', calls),
      { selfId: () => undefined },
      { custody: desktop, identityClient: answering('own', calls), administersNode: true },
    );
    await served.hosting!.status();
    expect(calls).toEqual(['serving']);
  });

  it('is not offered to a session that is only a tenant of its host', () => {
    const calls: string[] = [];
    const served = createAd4mBackendPorts(
      answering('serving', calls),
      { selfId: () => undefined },
      { custody: desktop, identityClient: answering('own', calls), administersNode: false },
    );
    expect(served.hosting).toBeUndefined();
    expect(calls).toEqual([]);
  });

  it('is offered where this computer serves itself', () => {
    expect(ports().hosting).toBeDefined();
  });
});
