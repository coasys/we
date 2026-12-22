/**
 * The web app's `ConnectSigner`: what `@coasys/connect` asks of the page that holds the person's
 * browser key. Connect runs in this page, in this origin, with no frame; the key is the WebCrypto
 * one in `browserKey.ts`, and the session token the library gets back stays in this page's memory.
 *
 * `connect` signs the login statement for this page: the app's fixed id, the capabilities it asks
 * for and the PKCE challenge, for the device the person chose (remembered with the key, so a page load
 * does not ask again); the executor answers a one-time code,
 * useless without the verifier that never left the library. `renew` signs a renewal without asking
 * the person. Both sign web statements only (`session.ts`), so this key can never act as a native app.
 */
import type { ConnectGrant, ConnectRequest, ConnectSigner, RenewProof, RenewRequest } from '@coasys/connect';

import { type BrowserKey, currentKey, indexedDbVault, type KeyVault, underVaultLock } from './browserKey';
import type { PickerDevice } from './record';
import { ad4mExecutor, type ExecutorFactory, loginStatement, renewStatement } from './session';

export interface BrowserSignerDeps {
  /** Where the browser key is kept. */
  vault?: KeyVault;
  /** The devices of the person's identity that run an executor, read for this key (`pickerList`). */
  devices(key: BrowserKey): Promise<PickerDevice[]>;
  /**
   * Asks the person which device to sign in to. Settles with their choice, or rejects when the
   * person cancels; `signal` aborts when the app ends the sign-in.
   */
  pick(devices: PickerDevice[], signal: AbortSignal): Promise<PickerDevice>;
  executor?: ExecutorFactory;
  /** This page's origin: the one origin the signer signs for. */
  origin?: string;
  now?: () => number;
}

const cancelled = () => new Error('Sign-in was cancelled');

/** `promise`, or a rejection as soon as `signal` aborts. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelled());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export function createBrowserSigner(deps: BrowserSignerDeps): ConnectSigner {
  const vault = deps.vault ?? indexedDbVault;
  const executorFor = deps.executor ?? ad4mExecutor;
  const now = deps.now ?? Date.now;
  const originOfPage = () => deps.origin ?? globalThis.location.origin;

  /** The key of a browser that is linked to an identity; a browser that is not has nothing to sign with. */
  async function linkedKey(): Promise<BrowserKey> {
    const key = await currentKey(vault, now());
    if (!key?.scid || !key.keyId) throw new Error('This browser is not linked to your identity');
    return key;
  }

  return {
    async connect(request: ConnectRequest): Promise<ConnectGrant> {
      const { signal } = request;
      if (request.origin !== originOfPage()) throw new Error('This signer signs in this page only');
      if (signal.aborted) throw cancelled();
      const key = await linkedKey();
      const devices = await unlessAborted(deps.devices(key), signal);
      if (!devices.length)
        throw new Error('None of your devices can sign you in. Open Coasys on your computer and try again.');
      // The token lives in this page's memory only, so every page load signs in again: to the
      // device the person chose last, while it is still theirs, else to the one they pick now.
      const device =
        devices.find((d) => d.keyId === key.device) ?? (await unlessAborted(deps.pick(devices, signal), signal));
      // Whoever aborts means the person no longer wants this sign-in: nothing is signed after that.
      if (signal.aborted) throw cancelled();
      // Read the key again before saving: listing the devices may have saved what it read of the record.
      const remember = (chosen: string | undefined) =>
        underVaultLock(async () => {
          const latest = await vault.load();
          if (latest && latest.device !== chosen) await vault.save({ ...latest, device: chosen });
        });
      const executor = executorFor(device.address);
      try {
        const challenge = await executor.sessionChallenge();
        if (signal.aborted) throw cancelled();
        const proof = await loginStatement(
          key,
          device.address,
          challenge,
          request.origin,
          request.codeChallenge,
          { appId: request.app.appId, capabilities: request.capabilities },
          Math.floor(now() / 1000),
        );
        const { code } = await executor.loginWithKeyForWeb(proof, request);
        // A reply that comes after the person cancelled is not a choice they made.
        if (signal.aborted) throw cancelled();
        await remember(device.keyId);
        return { executor: device.address, code, did: `did:scid:coasys:1:${key.scid}` };
      } catch (error) {
        // A device that fails is not chosen again without asking: the next sign-in lists them all.
        if (!signal.aborted) await remember(undefined);
        throw error;
      } finally {
        executor.close();
      }
    },

    async renew(request: RenewRequest): Promise<RenewProof> {
      const key = await linkedKey();
      return {
        proof: await renewStatement(
          key,
          request.executor,
          request.challenge,
          originOfPage(),
          request.grantId,
          Math.floor(now() / 1000),
        ),
      };
    },
  };
}
