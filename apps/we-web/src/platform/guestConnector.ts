/**
 * Guest connector: connects to a host with an account the link makes for the visitor.
 *
 * A guest arrives via a URL (`/join/<spaceId>?host=<hostUrl>`), gets an identity created on the
 * target host (an email and a secret of its own, made here and never typed), and lands directly in the
 * space, without Coasys Connect's frame. The account is kept as a guest session in WE's session store,
 * so a reload signs the same guest in again, and the host is marked for the tab (`storedSession`) so
 * that reload, which no longer carries the link, comes back here and not to Connect.
 *
 * Paired with the normal `webPlatform` adapter: only the backend connector changes. The session it
 * carries is read like any other (`hostedConnector`); this module only has to have one.
 *
 * What a guest link *is* (the URL shape, and which hosts are acceptable) lives in
 * `@we/app-shell/shared`'s `guestLink`, alongside the builder that writes one, so the two cannot
 * drift. This module is only the sign-in half.
 */
import {
  type BackendConnector,
  createHostSessions,
  type GuestJoinTarget,
  type HostedPort,
  type HostSessions,
  parseGuestLink,
  parseHostAddress,
} from '@we/app-shell/shared';

import { createHostedConnector } from './hostedConnector';
import { createHostedPort } from './hostedPort';
import { forgetGuestHost, rememberGuestHost } from './storedSession';
import { webPlatform } from './webPlatform';

export type { GuestJoinTarget };
export { storedGuestHost } from './storedSession';

/**
 * Read guest parameters from the current URL.
 *
 * Returns `null` when the URL does not match the guest pattern, or names a host this app will not
 * open a session against: either way the entry point falls through to the normal connector.
 */
export function parseGuestParams(): GuestJoinTarget | null {
  return parseGuestLink(window.location.href);
}

/**
 * Whether this browser already holds somebody's own session on a host.
 *
 * A guest link is for somebody who has no account; following it with a session kept would swap that
 * identity for a throwaway one, from a link anybody can paste. A kept guest session does not count:
 * it is a throwaway this same flow made.
 */
export function hasStoredSession(store: HostSessions = createHostSessions(webPlatform.storage)): boolean {
  const { session } = store.read();
  return session !== null && session.guest !== true;
}

export interface GuestDeps {
  store?: HostSessions;
  port?: HostedPort;
  /** A fresh random id, for the guest's email and secret. */
  randomId?: () => string;
  connector?: (store: HostSessions) => BackendConnector;
}

/**
 * Build a `BackendConnector` that signs in as a guest on `hostUrl`.
 *
 * A kept guest session on this host is used while the host takes it; when the host ended it, the same
 * guest signs in again with its own secret. With none, an account is made. A guest never administers
 * the host (`hostedConnector` never says it does). Ending the session forgets the tab's guest mark.
 */
export function createGuestConnector(hostUrl: string, deps: GuestDeps = {}): BackendConnector {
  const store = deps.store ?? createHostSessions(webPlatform.storage);
  const port = deps.port ?? createHostedPort();
  const randomId = deps.randomId ?? (() => webPlatform.randomId());
  const carry = (deps.connector ?? ((s) => createHostedConnector({ store: s })))(store);

  const ensureSession = async (): Promise<void> => {
    const parsed = parseHostAddress(hostUrl);
    if (parsed.problem) throw new Error(`${hostUrl} is not an address this app signs in to.`);
    const address = parsed.address;
    const kept = store.read().session;
    if (kept?.guest && kept.address === address) {
      if (!port.accepts || (await port.accepts(address, kept.token))) return;
      if (kept.guestSecret) {
        const token = await port.login(address, kept.email, kept.guestSecret);
        store.save({ ...kept, token });
        return;
      }
    }
    const id = randomId();
    const email = `guest-${id}@flux.demo`;
    const guestSecret = randomId();
    await port.create(address, email, guestSecret);
    const token = await port.login(address, email, guestSecret);
    store.save({ address, token, email, guest: true, guestSecret });
  };

  return {
    async initialize(ctx) {
      await ensureSession();
      const result = await carry.initialize(ctx);
      rememberGuestHost(hostUrl);
      const end = result.disconnect;
      return {
        ...result,
        disconnect: async () => {
          forgetGuestHost();
          await end?.();
        },
      };
    },
  };
}
