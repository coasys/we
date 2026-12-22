/**
 * The connector that signs this page in with the browser's own key, through `@coasys/connect`: no
 * frame, no other origin. The page links this browser to the person's identity once (a code to scan
 * on a device that holds it), then asks which of their devices to sign in to, once: the signer
 * (`signer.ts`) signs for the one chosen and the session token stays in this page's memory.
 */
import type { Ad4mClient } from '@coasys/ad4m';
import { type Ad4mConnect, getAd4mConnect } from '@coasys/connect';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import { capabilitiesFromToken, createAd4mBackendPorts, holdsOperatorCredential } from '@we/backend-ad4m';
import weSeed from '@we/seed-file';

import { ConnectStopped } from '../platform/webBaseHost';
import { type BrowserKey, currentKey, indexedDbVault, keysSupported, makeKey } from './browserKey';
import { deviceLink, OFFER_LIFE_SECONDS, runLink, stillLinked } from './link';
import { type ConnectPrompts, createConnectPrompts } from './prompts';
import { pickerList } from './record';
import { createBrowserSigner } from './signer';
import { StoreClient } from './store';

/** The id this app is known by to the executor, and the one grant it asks for. */
export const APP_ID = 'coasys-app';
const CAPABILITIES = [{ with: { domain: '*', pointers: ['*'] }, can: ['*'] }];

export interface ConnectConfig {
  /** The identity store's address. */
  store: string;
  /** The store's head key, a `did:key`. */
  storeKey: string;
}

/** What a session is read from: Connect's core. */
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
  // A multi-user executor is one where this agent is a user rather than the operator.
  const administersNode = !(await client.runtime.multiUserEnabled().catch(() => false));
  return {
    client,
    ports: createAd4mBackendPorts(client, ctx, {
      administersNode,
      // The token this page holds is a grant, so it is not the operator however much it holds.
      operator: holdsOperatorCredential(live.token),
      capabilities: capabilitiesFromToken(live.token),
      unlockedAtConnect: live.authState === 'authenticated',
      linkServerUrl: (weSeed.ad4m as { linkServerUrl?: string }).linkServerUrl,
      connection: () => (live.baseUrl ? { url: live.baseUrl, token: live.token } : null),
    }),
    // Ending the session revokes the token at the executor and forgets it here.
    disconnect: () => live.disconnect(),
    // The token is read when it is used: Connect replaces it on renewal.
    ...(live.token
      ? {
          connection: {
            port: live.port,
            get token() {
              return live.token;
            },
            url: live.baseUrl,
          },
        }
      : {}),
  };
}

export interface ConnectConnectorDeps {
  config: ConnectConfig;
  prompts?: ConnectPrompts;
}

/** This browser's name in the identity's device list, for the person who links it. */
const browserHint = () => (globalThis.navigator?.userAgent ?? 'Browser').slice(0, 64);

export function createConnectConnector(deps: ConnectConnectorDeps): BackendConnector {
  const store = new StoreClient(deps.config.store, deps.config.storeKey);
  const vault = indexedDbVault;

  /**
   * The key of this browser once it is linked to an identity: made and linked now if it is not yet.
   * A linked key that the identity's log no longer lists (the person removed this browser) is
   * dropped, and a new key is linked in its place.
   */
  async function linkedKey(prompts: ConnectPrompts, linking: AbortController): Promise<BrowserKey> {
    let kept = await currentKey(vault);
    if (kept?.scid && kept.keyId) {
      if (await stillLinked(store, kept)) return kept;
      await vault.clear();
      kept = undefined;
    }
    const key = kept ?? (await makeKey());
    const cancel = () => linking.abort();
    const expiresAt = Math.floor(Date.now() / 1000) + OFFER_LIFE_SECONDS;
    prompts.offer(await deviceLink(key, store.base, browserHint(), expiresAt), cancel);
    return runLink({
      key,
      store,
      vault,
      hint: browserHint(),
      now: Date.now,
      onMatch: (code) => prompts.match(code, cancel),
      expiresAt,
      signal: linking.signal,
    });
  }

  return {
    async initialize(ctx): Promise<BackendInitResult> {
      const prompts = deps.prompts ?? createConnectPrompts();
      const linking = new AbortController();
      let signedIn: { client: Ad4mClient; core: LiveSession };
      // Any failure before the session exists sends the person back to the choice, with its reason.
      try {
        if (!(await keysSupported())) throw new Error("This browser can't sign you in. Try another browser.");
        await linkedKey(prompts, linking);
        const signer = createBrowserSigner({
          vault,
          devices: (key) => pickerList(store, key, vault, key.keyId!, key.scid!),
          pick: (devices, signal) => prompts.pick(devices, signal),
        });
        // `core` is there at once; the client settles when the signer has signed the person in.
        // Both are awaited before anything is built over them: the ports read the token and the URL.
        const { core, client: connecting } = getAd4mConnect({
          appId: APP_ID,
          capabilities: CAPABILITIES,
          appInfo: { name: weSeed.project.name || 'WE', description: 'WE' },
          signer,
        });
        signedIn = { client: await connecting, core };
      } catch (error) {
        throw new ConnectStopped(error);
      } finally {
        linking.abort();
        prompts.close();
      }
      return backendFor(signedIn.client, signedIn.core, ctx);
    },
  };
}
