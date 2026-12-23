/**
 * The backend over a connected client, shared by the Connect sign-in (`ad4mConnector`) and the boot
 * session a host hands over (`bootSession`). It imports `@coasys/connect` for its types only, so a
 * boot that never signs in through Connect does not load it.
 */
import type { Ad4mClient } from '@coasys/ad4m';
import type { Ad4mConnect } from '@coasys/connect';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import { capabilitiesFromToken, createAd4mBackendPorts, holdsOperatorCredential } from '@we/backend-ad4m';
import weSeed from '@we/seed-file';

/** What a session is read from: Connect's core, or a host's boot session shaped like it. */
export type LiveSession = Pick<Ad4mConnect, 'token' | 'baseUrl' | 'port' | 'authState' | 'disconnect'>;

/**
 * The backend a connected client makes: the ports over `client`, and the connection an embedded
 * app is handed. Read from `live` where the token can change, because Connect replaces it when it
 * renews the session.
 */
export async function backendFor(
  client: Ad4mClient,
  live: LiveSession,
  ctx: Parameters<BackendConnector['initialize']>[0],
): Promise<BackendInitResult> {
  // Whether this connection operates the node it reached. A multi-user executor is one where this
  // agent is a user rather than the operator. It decides whether to offer changes that every user
  // of the node shares — "restart networking" on a shared machine being the clearest thing that
  // should not exist.
  const administersNode = !(await client.runtime.multiUserEnabled().catch(() => false));

  // What the executor actually granted this session, read from the token it granted with. Paired
  // with `administersNode` rather than replacing it: the grant says an operation is permitted, and
  // `administersNode` says it is ours to perform. Reading models is the case that needs the first
  // without the second — a hosted guest holds `AI READ`, and hiding it made a working
  // transcription model look like no model at all.
  const capabilities = capabilitiesFromToken(live.token);

  return {
    client,
    ports: createAd4mBackendPorts(client, ctx, {
      administersNode,
      // Whether the token is the executor's operator credential or a grant. The token this
      // connector holds is a grant, so it is not the operator however much it holds — and the
      // executor keeps some calls (installing local AI, for one) to the operator alone.
      operator: holdsOperatorCredential(live.token),
      capabilities,
      // The client is handed over only after the executor answered, so the first status is known.
      unlockedAtConnect: live.authState === 'authenticated',
      linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
      connection: () => (live.baseUrl ? { url: live.baseUrl, token: live.token } : null),
    }),
    // A user of a multi-user executor is a customer of its host: the app shows the account, the
    // credits and "Change host" for it. The operator of the executor is never charged.
    hosted: !administersNode,
    // What "log out" means here. The agent may be on a node this app does not run and was never
    // unlocked with a password it holds, so there is no lock to close — ending the session means
    // forgetting the token, which is what `disconnect` does. The shell reloads afterwards, which
    // brings the Connect frame back.
    disconnect: () => live.disconnect(),
    // Use baseUrl (not url) so wss:// remote-host URLs are normalized to https:// before
    // being forwarded in AD4M_CONFIG — the embedded app's startsWith('http') guard would
    // otherwise reject raw wss:// URLs and fall back to localhost. The token is a getter: Connect
    // renews it during the session, and an embedded app must get the current one.
    ...(live.token
      ? {
          connection: {
            port: live.port,
            url: live.baseUrl,
            get token() {
              return live.token;
            },
          },
        }
      : {}),
  };
}
