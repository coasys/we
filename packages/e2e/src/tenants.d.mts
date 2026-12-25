import type { Ad4mClient } from '@coasys/ad4m';

import type { Executor } from './executor.mjs';

/** One tenant of a host, signed in. */
export interface Tenant {
  /** The label given to `mintTenant`; also the identity's name. */
  label: string;
  /** The tenant's managed agent on the host (`agent.status().did` on its client). */
  did: string;
  /** The person's identity, `did:scid:coasys:1:…`. */
  didScid: string;
  token: string;
  /** A client of the host with the tenant's session. Closed when the host stops. */
  client: Ad4mClient;
}

/**
 * A new tenant of a host that `startExecutor` started with `tenants` (the default of a multi-user
 * executor): the person's identity made on a short-lived executor of its own, joined to the host
 * with `host.join` and signed in with its device key. Several may be minted at once.
 */
export function mintTenant(
  host: Pick<Executor, 'admin' | 'url' | 'identityStore' | 'tenantClients'>,
  label: string,
): Promise<Tenant>;
