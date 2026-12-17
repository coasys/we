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
