/**
 * The browser's connector: the session WE keeps on a host (`hostSessions`), made by the base app's
 * sign-in (`hostedSignIn`) or by a guest link (`guestConnector`), and read from `@coasys/ad4m`
 * directly. Nothing here asks a person anything: with no session kept, the base app has not been
 * through its sign-in, and that is an error, not a screen.
 *
 * A host that does not answer is the base app's offline state (`HostedUnreachable`, which carries the
 * `url` its words name); a host that turns the session down ends it and sends the person back to the
 * choice (`SessionEnded`).
 */
import { Ad4mClient } from '@coasys/ad4m';
import {
  type BackendAccountInfo,
  type BackendConnector,
  type BackendInitResult,
  failedToAnswer,
  type HostedSession,
  type HostSessions,
} from '@we/app-shell/shared';
import { capabilitiesFromToken, createAd4mBackendPorts } from '@we/backend-ad4m';
import weSeed from '@we/seed-file';

/** The host did not answer. */
export class HostedUnreachable extends Error {
  constructor(
    readonly url: string,
    readonly cause: unknown,
  ) {
    super(`Can't reach ${hostOf(url)}.`);
    this.name = 'HostedUnreachable';
  }
}

/** The host no longer takes the session: signing in again is the way on. */
export class SessionEnded extends Error {
  constructor(readonly url: string) {
    super(`Your sign-in to ${hostOf(url)} ended. Sign in again.`);
    this.name = 'SessionEnded';
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The port a host is dialled on, for the embedded apps' connection details. */
function portOf(address: string): number {
  const url = new URL(address);
  return url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
}

/** What a host says of an account: its credits, or that it charges none. */
export function accountOf(info: unknown): BackendAccountInfo | null {
  if (!info || typeof info !== 'object') return null;
  const raw = info as Record<string, unknown>;
  const credits = raw.remainingCredits;
  const remaining =
    credits === 'unlimited'
      ? Infinity
      : typeof credits === 'string'
        ? parseFloat(credits) || 0
        : typeof credits === 'number'
          ? credits
          : 0;
  return {
    ...(typeof raw.email === 'string' ? { email: raw.email } : {}),
    remainingCredits: remaining,
    ...(typeof raw.hotWalletAddress === 'string' && raw.hotWalletAddress
      ? { walletAddress: raw.hotWalletAddress }
      : {}),
    freeAccess: raw.freeAccess === true,
  };
}

export interface HostedConnectorDeps {
  store: HostSessions;
  /** The client for a session; `Ad4mClient` by default. */
  client?: (address: string, token: string) => Ad4mClient;
}

export function createHostedConnector(deps: HostedConnectorDeps): BackendConnector {
  const make = deps.client ?? ((address, token) => new Ad4mClient(address, token));
  return {
    async initialize(ctx): Promise<BackendInitResult> {
      const session: HostedSession | null = deps.store.read().session;
      if (!session) throw new Error('Choose a host to sign in to.');
      const { address, token } = session;
      const client = make(address, token);

      let unlocked = false;
      try {
        const status = await client.agent.status();
        unlocked = status.isInitialized === true && status.isUnlocked === true;
      } catch (error) {
        client.close();
        const status = (error as { status?: unknown } | null)?.status;
        if (status === 401 || status === 403) {
          deps.store.clearSession();
          throw new SessionEnded(address);
        }
        if (failedToAnswer(error)) throw new HostedUnreachable(address, error);
        throw error;
      }

      // A host that charges says what this account has left; one that does not says nothing, and the
      // session goes on without the figure.
      let account: BackendAccountInfo | null = null;
      try {
        account = accountOf(await client.agent.hostingUserInfo());
      } catch {
        account = null;
      }

      return {
        client,
        // An account on somebody else's host never operates it, whatever the host says of itself.
        ports: createAd4mBackendPorts(client, ctx, {
          administersNode: false,
          operator: false,
          capabilities: capabilitiesFromToken(token),
          unlockedAtConnect: unlocked,
          linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
          connection: () => ({ url: address, token }),
        }),
        ...(session.guest ? { guest: true as const } : {}),
        // A session on somebody else's host is that host's customer: the app reads the account itself and
        // asks for credits on its own screen when a paid host has none left (`shared/connect/hostedAccount.ts`).
        hosted: true,
        host: { id: address, name: session.host?.name || hostOf(address), url: address },
        ...(account ? { account } : {}),
        // Ending the session forgets it here and tells the host; the shell reloads, which brings the base app back.
        disconnect: async () => {
          try {
            await client.agent.logout();
          } catch {
            // The host is gone, or already forgot the session: this device is signed out all the same.
          }
          deps.store.clearSession();
        },
        connection: { port: portOf(address), token, url: address },
      };
    },
  };
}
