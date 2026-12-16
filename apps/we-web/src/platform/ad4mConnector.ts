import { getAd4mConnect } from '@coasys/ad4m-connect';
// From source, not `@we/app-shell/shared` (that export is the built dist, a second module
// instance whose lent CAN the renderer's `can()`, compiled from source through `@shared`, never sees).
import { lendScopeCan } from '@shared/scopeCan';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import { capabilitiesFromToken, createAd4mBackendPorts, holdsOperatorCredential } from '@we/backend-ad4m';
import { createScopeBackendPortsForAd4mClient } from '@we/backend-scope';
import weSeed from '@we/seed-file';

import { storedGuestHost } from './storedSession';

export const ad4mConnector: BackendConnector = {
  async initialize(ctx): Promise<BackendInitResult> {
    // `getAd4mConnect` is the advanced API: `core` comes back immediately, so listeners can be
    // attached before the user has finished authenticating, and the client comes back as a promise
    // that settles when they have.
    //
    // Both halves have to be awaited before anything is built over them. Passing the *promise* on
    // as the client is what made every port an object whose `.agent` and `.runtime` were undefined,
    // and reading `core.token` before the connection existed dropped the port/token/url that
    // embedded apps are handed. The first symptom was the whole app stopping on the boot screen
    // with no message, because the resulting TypeError landed in the session's own catch.
    const { core, client: connecting } = getAd4mConnect({
      appInfo: {
        name: 'WE',
        description: 'Social media for the new internet',
        url: 'ad4m.weco.io',
        iconPath: 'https://avatars.githubusercontent.com/u/34165012',
      },
      hosting: true,
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    });
    hideWhileSignedIn(core);

    // Resolves when the user has connected and authorised WE — the connect UI is up until then, so
    // this is where a web boot waits.
    const client = await connecting;

    // Whether this connection operates the node it reached. A host chosen from the connect UI is
    // somebody else's by definition; a multi-user executor is one where this agent is a user rather
    // than the operator. It decides whether to offer changes that every user of the node shares —
    // "restart networking" on a shared machine being the clearest thing that should not exist.
    //
    // Short-circuits, so the extra round trip only happens for a connection that might be local.
    const administersNode = !core.connectedHost && !(await core.isMultiUser());

    // What the executor actually granted this session, read from the token it granted with. Paired
    // with `administersNode` rather than replacing it: the grant says an operation is permitted, and
    // `administersNode` says it is ours to perform. Reading models is the case that needs the first
    // without the second — a hosted guest holds `AI READ`, and hiding it made a working
    // transcription model look like no model at all.
    const capabilities = capabilitiesFromToken(core.token);

    const host = core.connectedHost;

    /*
      A reloaded guest is still a guest.

      `guest` is set by the guest connector and lives only as long as that tab: `BootController`
      rewrites the URL to `/space/<id>`, and every load after that comes through here. So a guest
      who refreshed became an ordinary local user — asked for a name every launch with a sentence
      that was untrue of them, unable to see whose node they were on, and with `administersNode`
      resting on the executor's own answer rather than on anything this app knew.

      Read from the credentials on disk rather than from a flag of our own: `connectAsGuest` already
      records one marker per host, so the question is answerable from what is there. See
      `storedGuestHost`.
    */
    const guestHost = storedGuestHost();
    const isGuest = !!guestHost && (!core.baseUrl || core.baseUrl === guestHost);

    return {
      client,
      // A guest never operates the node, whatever the executor says about itself. This is the app
      // declining to offer node-wide controls, which is a decision it can make locally and should.
      ports: useScopeBackend()
        ? // The experimental backend: the same client, spoken to only through ad4m-spec scopes; `can()`
          // asks the scopes' CAN for the actions they declare.
          withScopeCan(
            createScopeBackendPortsForAd4mClient(client, ctx, {
              linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
            }),
          )
        : createAd4mBackendPorts(client, ctx, {
            administersNode: administersNode && !isGuest,
            // Whether the token is the executor's operator credential or a grant. The app token this
            // connector asks for is a grant, so it is not the operator however much it holds — and the
            // executor keeps some calls (installing local AI, for one) to the operator alone.
            operator: holdsOperatorCredential(core.token),
            capabilities,
            // ad4m-connect reaches 'authenticated' only after `agent.status` answered initialised and
            // unlocked, and hands the client over only then — so the session's first status is known.
            unlockedAtConnect: core.authState === 'authenticated',
            linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
            // Read on each use: ad4m-connect replaces the token when a session is re-authorised.
            connection: () => (core.baseUrl ? { url: core.baseUrl, token: core.token } : null),
          }),
      ...(isGuest ? { guest: true as const } : {}),
      // Only for a host chosen from the directory. A local executor is not somewhere the user needs
      // telling about, and pointing at "your own machine" would be noise in the settings page.
      ...(host
        ? {
            host: {
              id: host.id,
              name: host.name,
              description: host.description,
              imageUrl: host.profilePicUrl,
              location: host.location,
              url: host.url,
              computeSpecs: host.computeSpecs ?? undefined,
              aiModels: host.aiModels,
              rates: host.rates,
            },
            ...(core.userInfo
              ? {
                  account: {
                    email: core.userInfo.email,
                    remainingCredits: core.userInfo.remainingCredits,
                    walletAddress: core.userInfo.hotWalletAddress ?? undefined,
                    freeAccess: core.userInfo.freeAccess,
                  },
                }
              : {}),
          }
        : {}),
      // What "log out" means here. The agent may be on a node this app does not run and was never
      // unlocked with a password it holds, so there is no lock to close — ending the session means
      // forgetting the token and the chosen host, which is what `core.disconnect` does. The shell
      // reloads afterwards, which brings the connect UI back.
      disconnect: () => core.disconnect(),
      // Use baseUrl (not url) so wss:// remote-host URLs are normalized to https:// before
      // being forwarded in AD4M_CONFIG — the embedded app's startsWith('http') guard would
      // otherwise reject raw wss:// URLs and fall back to localhost.
      ...(core.token ? { connection: { port: core.port, token: core.token, url: core.baseUrl } } : {}),
    };
  },
};

/**
 * AD4M Connect pins its settings button over the window's bottom-right corner once signed in. The app
 * manages the session itself (Settings), so the button only covers the UI: hide the element while the
 * session is signed in. Its sign-in screens still show when the session ends.
 */
export function hideWhileSignedIn(core: ReturnType<typeof getAd4mConnect>['core']): void {
  const elements = document.querySelectorAll<HTMLElement>('ad4m-connect');
  const apply = () => {
    for (const element of elements) element.style.display = core.authState === 'authenticated' ? 'none' : '';
  };
  core.addEventListener('authstatechange', apply);
  apply();
}

/**
 * Which backend the ports are built on. `?backend=scope` (or `?backend=ad4m`) chooses and remembers
 * it in this browser; `VITE_WE_BACKEND=scope` sets the build's default. The connection is the same
 * either way — only how the ports speak to it differs.
 */
export function useScopeBackend(): boolean {
  const KEY = 'we.backend';
  try {
    const asked = new URLSearchParams(window.location.search).get('backend');
    if (asked === 'scope' || asked === 'ad4m') window.localStorage.setItem(KEY, asked);
    const chosen = window.localStorage.getItem(KEY) ?? (import.meta.env.VITE_WE_BACKEND as string | undefined);
    return chosen === 'scope';
  } catch {
    return false;
  }
}

/** Lend the scope backend's CAN to `can()` (see `@we/app-shell`'s `scopeCan.ts`). */
function withScopeCan<P extends { can: Parameters<typeof lendScopeCan>[0] }>(ports: P): P {
  lendScopeCan(ports.can);
  return ports;
}
