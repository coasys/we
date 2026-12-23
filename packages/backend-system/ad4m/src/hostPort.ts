/**
 * The host port over AD4M's `host.*` and `data.*` calls.
 *
 * The **operator** half is the executor this app is signed in to (`client`), whose `host.*` policy,
 * invite and tenant calls its operator makes. The **tenant** half is a session on another host: the
 * person logs in there with their device key, which on a computer is this computer's own executor
 * signing the statement (`agent.signSessionStatement`, {@link executorSigner}), so the host sees the
 * person and never a password. The key session ({@link keySession}) is the one the phone also uses.
 *
 * The token the host gives is held here, in memory, for as long as the session is open: it is never
 * written anywhere, and the renewal replaces it each hour.
 */
import { Ad4mClient } from '@coasys/ad4m';
import type { HostPort, TenantHostPort } from '@we/backend-shared';

import {
  executorSigner,
  keepRenewed,
  KEY_SESSION_APP,
  type KeySession,
  type KeySigner,
  loginWithDeviceKey,
  type Renewal,
} from './deviceKeySession';
import { requireEncrypted } from './keySession';

/** A tenant's open session on one host. */
interface OpenSession {
  client: Ad4mClient;
  renewal: Renewal;
}

/** What a test supplies in place of the network: the client a URL is dialled with. */
export interface HostPortDeps {
  connect?: (url: string, token?: string) => Ad4mClient;
  signer?: KeySigner;
  /**
   * This computer's own executor, which holds the device key and signs a tenant login. It is not the
   * operator half's `client` when another host serves this computer: the key stays here, the page
   * (and so the operator surface) is the serving host's. Absent means `client` is both.
   */
  signerClient?: Ad4mClient;
  /**
   * Whether this computer operates the executor `client` reaches. False where a host serves it as a
   * tenant: the port then has no operator half. Absent means it does.
   */
  operates?: boolean;
}

export function createAd4mHostPort(client: Ad4mClient, deps: HostPortDeps = {}): HostPort {
  const connect = deps.connect ?? ((url: string, token?: string) => new Ad4mClient(url, token));
  const signer = deps.signer ?? executorSigner((deps.signerClient ?? client).agent);

  /** Logs in to the host at `url` as the person, and keeps the session renewed. */
  async function login(url: string, ended: () => void): Promise<OpenSession> {
    // Before anything is sent: the challenge and the proof, and then the token in the socket's URL, would
    // cross the network unencrypted. The address keeps its path, which the executor's address includes.
    requireEncrypted(new URL(url));
    // A challenge and a login need no token: a client of this try's own, closed once it has answered.
    const anonymous = connect(url);
    let session: KeySession;
    try {
      session = await loginWithDeviceKey(signer, anonymous.agent, url, KEY_SESSION_APP);
    } finally {
      anonymous.close();
    }
    const tenant = connect(url, session.token);
    const renewal = keepRenewed({
      signer,
      agent: tenant.agent,
      url,
      session,
      onToken: (token) => tenant.setToken(token),
      onExpired: () => {
        tenant.close();
        ended();
      },
    });
    // The host revoked the grant: renewing it cannot work, so end this session and let the next call
    // log in again. Nothing is replayed.
    tenant.onAuthFailed(() => {
      renewal.stop();
      tenant.close();
      ended();
    });
    return { client: tenant, renewal };
  }

  function tenant(url: string): TenantHostPort {
    let open: Promise<OpenSession> | null = null;

    /**
     * Runs `call` on the session, opened on first use; one that failed or ended is opened afresh by the
     * next call.
     */
    const onSession = <T>(call: (client: Ad4mClient) => Promise<T>): Promise<T> => {
      if (!open) {
        const attempt = login(url, () => {
          if (open === attempt) open = null;
        });
        open = attempt;
        attempt.catch(() => {
          if (open === attempt) open = null;
        });
      }
      const mine = open;
      return mine.then((s) => {
        // `close()` (or the end of the session) ran while this call waited for the login: the client is
        // closed or closing, and calling it would open a connection nobody owns.
        // The check and the call run in one continuation, so no `close()` falls between them.
        if (open !== mine) throw new Error('The host session was closed.');
        return call(s.client);
      });
    };

    return {
      usage: () => onSession((c) => c.host.usage()),
      leave: async (keepData) => {
        const left = await onSession((c) => c.host.leave(keepData));
        // The session belongs to a tenant that is no longer there.
        close();
        return left;
      },
      exportFile: () => onSession((c) => c.data.exportFile()),
      importFile: (file) => onSession((c) => c.data.importFile(file)),
      close,
    };

    function close(): void {
      const was = open;
      open = null;
      void was?.then(
        (s) => {
          s.renewal.stop();
          s.client.close();
        },
        () => {},
      );
    }
  }

  if (deps.operates === false) return { tenant };
  return {
    operator: {
      info: () => client.host.info(),
      policy: () => client.host.policy(),
      setPolicy: (patch) => client.host.setPolicy(patch),
      createInvite: (days, note) => client.host.createInvite(days, note),
      identitySite: async () => {
        const named = (await client.runtime.info())?.universe?.identityServices;
        try {
          return named ? new URL(named).origin : '';
        } catch {
          return '';
        }
      },
      listInvites: () => client.host.listInvites(),
      revokeInvite: (id) => client.host.revokeInvite(id),
      tenants: () => client.host.tenants(),
      removeTenant: async (id) => (await client.host.removeTenant(id)).removed,
    },
    tenant,
  };
}
