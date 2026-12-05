import { getAd4mConnect } from '@coasys/ad4m-connect';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import {
  type Ad4mCapability,
  capabilitiesFromToken,
  createAd4mBackendPorts,
  holdsOperatorCredential,
} from '@we/backend-ad4m';
import weSeed from '@we/seed-file';

import { storedGuestHost } from './storedSession';

/** Every capability: what the executor grants the agent that runs it. */
export const ALL_CAPABILITIES: Ad4mCapability[] = [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }];

/** Shown in place of embedded apps while ADAM runs in this tab. See `BackendInitResult.embedsUnavailable`. */
export const BROWSER_MODE_EMBEDS_MESSAGE =
  'ADAM is running inside this browser tab, and embedded apps cannot connect to it yet. ' +
  'To use this app, connect WE to the ADAM Launcher or to a hosted node instead.';

/**
 * Where ADAM Connect fetches the in-tab executor's Worker and Wasm files ("Run ADAM in this
 * browser"). Absolute from the app's base, not Connect's default `ad4m-web-executor/` relative to
 * the page: WE's routes are `/space/<id>`, and a relative default would resolve under that.
 *
 * Every tab of the origin must use the same settings, since one tab runs the executor and the others
 * reach it. This module is the only place WE calls `getAd4mConnect`, so that holds.
 */
export const WEB_EXECUTOR_OPTIONS = { assetBaseUrl: `${import.meta.env.BASE_URL ?? '/'}ad4m-web-executor/` };

/**
 * The web executor's boot seed, when `VITE_AD4M_WEB_SEED_URL` names one (dev and e2e only).
 *
 * Connect's browser mode boots the executor with no seed today, so the tab has no language
 * language, agent language or neighbourhood language: `neighbourhood.join` answers "Neighbourhood
 * language not loaded". Until Connect boots with a seed itself, this passes one (for example
 * ad4m's `rust-executor/src/mainnet_seed.json`, served beside the executor's assets).
 */
async function webExecutorOptions(): Promise<Record<string, unknown>> {
  const seedUrl = import.meta.env.VITE_AD4M_WEB_SEED_URL as string | undefined;
  if (!seedUrl) return WEB_EXECUTOR_OPTIONS;
  try {
    const seed = (await (await fetch(seedUrl)).json()) as Record<string, unknown>;
    return { ...WEB_EXECUTOR_OPTIONS, config: { seed } };
  } catch (error) {
    console.warn(`[ad4mConnector] could not read the web executor seed at ${seedUrl}:`, error);
    return WEB_EXECUTOR_OPTIONS;
  }
}

/**
 * Whether ADAM Connect runs the executor in this tab ("Run ADAM in this browser", coasys/ad4m#2100).
 * Read defensively: a Connect release without browser mode has no `mode` at all.
 */
export function inBrowserMode(core: unknown): boolean {
  return (core as { mode?: string } | null)?.mode === 'browser';
}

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
    const webExecutor = await webExecutorOptions();
    const { core, client: connecting } = getAd4mConnect({
      appInfo: {
        name: 'WE',
        description: 'Social media for the new internet',
        url: 'ad4m.weco.io',
        iconPath: 'https://avatars.githubusercontent.com/u/34165012',
      },
      hosting: true,
      // Spread so a Connect without browser mode (before coasys/ad4m#2100) type-checks and ignores it.
      ...{ webExecutor },
      capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }],
    });

    // Resolves when the user has connected and authorised WE — the connect UI is up until then, so
    // this is where a web boot waits.
    const client = await connecting;

    // Whether this connection operates the node it reached. A host chosen from the connect UI is
    // somebody else's by definition; a multi-user executor is one where this agent is a user rather
    // than the operator. It decides whether to offer changes that every user of the node shares —
    // "restart networking" on a shared machine being the clearest thing that should not exist.
    //
    // Short-circuits, so the extra round trip only happens for a connection that might be local.
    // An executor in this tab is this agent's own, and single-user by construction.
    const administersNode = inBrowserMode(core) || (!core.connectedHost && !(await core.isMultiUser()));

    // What the executor actually granted this session, read from the token it granted with. Paired
    // with `administersNode` rather than replacing it: the grant says an operation is permitted, and
    // `administersNode` says it is ours to perform. Reading models is the case that needs the first
    // without the second — a hosted guest holds `AI READ`, and hiding it made a working
    // transcription model look like no model at all.
    //
    // In browser mode there is no token to read: the executor runs in a Worker of this tab, owned by
    // this agent, and Connect talks to it without a grant. The agent operates its own executor and
    // holds every capability, so say so instead of reading an empty token.
    const browser = inBrowserMode(core);
    const capabilities = browser ? ALL_CAPABILITIES : capabilitiesFromToken(core.token);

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
      ports: createAd4mBackendPorts(client, ctx, {
        administersNode: administersNode && !isGuest,
        // Whether the token is the executor's operator credential or a grant. The app token this
        // connector asks for is a grant, so it is not the operator however much it holds — and the
        // executor keeps some calls (installing local AI, for one) to the operator alone.
        operator: browser || holdsOperatorCredential(core.token),
        capabilities,
        // ad4m-connect reaches 'authenticated' only after `agent.status` answered initialised and
        // unlocked, and hands the client over only then — so the session's first status is known.
        unlockedAtConnect: core.authState === 'authenticated',
        linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
        // Read on each use: ad4m-connect replaces the token when a session is re-authorised.
        // In browser mode there is no URL: `core.baseUrl` would still name a localhost port, and
        // nothing listens there. The executor is in a Worker of this tab. Omit the getter entirely
        // in that case so callers that check for its presence (e.g. `languageModelPort`) do not
        // expose capabilities that require a real connection.
        ...(!browser ? { connection: () => (core.baseUrl ? { url: core.baseUrl, token: core.token } : null) } : {}),
      }),
      ...(isGuest ? { guest: true as const } : {}),
      // Embedded apps reach the executor over a URL or the shell's WebSocket proxy; neither reaches a
      // Worker of this tab yet. Gate them with a message instead of a loading screen that never ends.
      ...(browser ? { embedsUnavailable: BROWSER_MODE_EMBEDS_MESSAGE } : {}),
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
      ...(!browser && core.token ? { connection: { port: core.port, token: core.token, url: core.baseUrl } } : {}),
    };
  },
};
