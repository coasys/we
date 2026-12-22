import type { SignedKeyStatement } from '@coasys/ad4m';
import { KelChain, signWebLogin as wasmSignWebLogin } from '@coasys/identity-wasm';

import type { LoginAnswer, LoginAsk, RenewAsk, WebSigner } from './frame';
import { addHostedDevice, type JoinOps, wasmJoinOps } from './hostJoin';
import { type MasterKey, type MasterVault, withMaster } from './masterVault';
import { type ExecutorFactory, loginStatement, renewStatement } from './session';
import type { StoreClient } from './store';
import { ready } from './wasm';

/** `signWebLogin` with the result shape the package documents (its generated type says `any`). */
const signWebLogin = (master: MasterKey, statement: unknown): SignedKeyStatement =>
  wasmSignWebLogin(master, statement) as SignedKeyStatement;

/**
 * The address a person's text names, as the origin the executor is dialed at: `https://host[:port]`.
 * A bare `host:port` is https; `wss:` is `https:`; plain `http:` and `ws:` are for this machine only,
 * because the statement and the executor's code travel in the clear on them.
 */
export function hostUrl(text: string): string {
  const typed = text.trim();
  if (!typed) throw new Error('Enter the address of a host.');
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  const secure = url.protocol === 'https:' || url.protocol === 'wss:';
  const plain = url.protocol === 'http:' || url.protocol === 'ws:';
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (!secure && !(plain && loopback)) throw new Error('Enter a secure host address.');
  return `${secure ? 'https:' : 'http:'}//${url.host}`;
}

/** Whether the executor refused a login because it holds no device of this identity yet. */
export const isNotKnown = (failure: unknown): boolean =>
  /\bnot-known\b/.test(String((failure as Error)?.message ?? ''));

export interface MasterSignerDeps {
  vault: MasterVault;
  store: StoreClient;
  executor: ExecutorFactory;
  /** The wasm calls of the device add; the defaults are `@coasys/identity-wasm`'s. */
  join?: Partial<JoinOps>;
}

/**
 * The master key of the identity on the log's head: the key the executor must see as the signer.
 * The sealed key's index must be the log's current master (`masters.length - 1`); a key that is not
 * (the identity rotated elsewhere) is for the person to restore, not for the site to sign with.
 */
async function currentKey(
  store: StoreClient,
  scid: string,
  index: number,
): Promise<{ events: unknown[]; key: string }> {
  await ready();
  const events = await store.events(scid);
  if (!events) throw new Error('The identity store has no log for this identity.');
  const masters = (KelChain.fold(events).state() as { masters: { sign: string }[] }).masters;
  if (masters.length - 1 !== index) {
    throw new Error('This browser holds an old master key. Restore with your recovery phrase.');
  }
  return { events, key: masters[index].sign };
}

/**
 * The `WebSigner` of the Connect page: the master key sealed in this browser signs a `client: web`
 * login statement (`signWebLogin`), and the executor admits it because the signer is the identity's
 * current master key.
 *
 * The first time the person signs in to a host, the executor knows no device of this identity and
 * refuses with `not-known`. Then the site adds the host's own device key (`addHostedDevice`) and
 * signs in again. Every later sign-in is the one statement. No device key is made or kept here.
 */
export function masterSigner(deps: MasterSignerDeps): WebSigner {
  const sealedOrThrow = async () => {
    const sealed = await deps.vault.load();
    if (!sealed) throw new Error('There is no identity in this browser. Create one or restore one first.');
    return sealed;
  };

  async function signIn(ask: LoginAsk, address: string, scid: string, index: number): Promise<LoginAnswer> {
    const executor = deps.executor(address);
    try {
      const { key } = await currentKey(deps.store, scid, index);
      const challenge = await executor.sessionChallenge();
      const statement = loginStatement(
        { scid, key },
        address,
        challenge,
        ask.origin,
        ask.request.codeChallenge,
        { appId: ask.request.app.appId, capabilities: ask.capabilities },
        ask.nowSeconds,
      );
      const proof = await withMaster(deps.vault, (master) => signWebLogin(master, statement));
      const { code } = await executor.loginWithKeyForWeb(proof, ask.request);
      return { executor: address, code, did: `did:scid:coasys:1:${scid}` };
    } finally {
      executor.close();
    }
  }

  return {
    async login(ask) {
      const sealed = await sealedOrThrow();
      const address = hostUrl(ask.host);
      try {
        return await signIn(ask, address, sealed.scid, sealed.index);
      } catch (failure) {
        if (!isNotKnown(failure)) throw failure;
      }
      // The host holds no device of this identity: add the one it makes, then sign in again.
      ask.screen.message('Setting up', 'Adding this host to your identity. This takes a moment.');
      const executor = deps.executor(address);
      try {
        await addHostedDevice({
          vault: deps.vault,
          store: deps.store,
          host: executor,
          scid: sealed.scid,
          ops: { ...wasmJoinOps, ...deps.join },
        });
      } finally {
        executor.close();
      }
      return signIn(ask, address, sealed.scid, sealed.index);
    },

    async renew(ask: RenewAsk) {
      const sealed = await sealedOrThrow();
      const { key } = await currentKey(deps.store, sealed.scid, sealed.index);
      const statement = renewStatement(
        { scid: sealed.scid, key },
        hostUrl(ask.executor),
        ask.challenge,
        ask.origin,
        ask.grantId,
        ask.nowSeconds,
      );
      return withMaster(deps.vault, (master) => signWebLogin(master, statement));
    },
  };
}
