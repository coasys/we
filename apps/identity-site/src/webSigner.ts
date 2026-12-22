import type { SignedKeyStatement } from '@coasys/ad4m';
import { KelChain, signWebLogin as wasmSignWebLogin } from '@coasys/identity-wasm';

import { HostIsNew, type LoginAnswer, type LoginAsk, NeedsLink, type RenewAsk, type WebSigner } from './frame';
import { type AddedHost, addHostedDevice, type JoinOps, wasmJoinOps } from './hostJoin';
import { hostUrl } from './hostUrl';
import { type MasterKey, type MasterVault, withMaster } from './masterVault';
import { Refused } from './request';
import {
  type ExecutorFactory,
  type HostInfo,
  loginStatement,
  renewStatement,
  type SignedStatement,
  type Statement,
  type StatementSigner,
} from './session';
import type { StoreClient } from './store';
import { ready } from './wasm';

/** `signWebLogin` with the result shape the package documents (its generated type says `any`). */
const signWebLogin = (master: MasterKey, statement: unknown): SignedKeyStatement =>
  wasmSignWebLogin(master, statement) as SignedKeyStatement;

/** Whether the executor refused a login because it holds no device of this identity yet. */
export const isNotKnown = (failure: unknown): boolean =>
  /\bnot-known\b/.test(String((failure as Error)?.message ?? ''));

/**
 * One web sign-in at the host at `address`: its challenge, the `client: web` login statement for `who`,
 * signed by `sign`, and the one-time code the host answers.
 */
export async function signInAt(
  factory: ExecutorFactory,
  address: string,
  who: StatementSigner,
  ask: LoginAsk,
  sign: (statement: Statement) => Promise<SignedStatement>,
): Promise<LoginAnswer> {
  const executor = factory(address);
  try {
    const challenge = await executor.sessionChallenge();
    const statement = loginStatement(
      who,
      address,
      challenge,
      ask.origin,
      ask.request.codeChallenge,
      { appId: ask.request.app.appId, capabilities: ask.capabilities },
      ask.nowSeconds,
    );
    const { code } = await executor.loginWithKeyForWeb(await sign(statement), ask.app);
    return { executor: address, code, did: `did:scid:coasys:1:${who.scid}` };
  } finally {
    executor.close();
  }
}

/** What a sign-in tells the list of hosts. */
export interface HostKeeper {
  /** Waits for a write in progress, which may add a key to the log. */
  idle(): Promise<void>;
  added(address: string, host: AddedHost): Promise<void>;
  /** A sign-in at a host that knew the person already. */
  signedIn(address: string, info: () => Promise<HostInfo>): Promise<void>;
}

export interface MasterSignerDeps {
  vault: MasterVault;
  store: StoreClient;
  executor: ExecutorFactory;
  /** Keeps the person's list of hosts up to date. It never fails a sign-in: it throws nothing. */
  hosts?: HostKeeper;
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
    throw new Refused('old-key', 'This browser holds an old key. Bring your ID back with your 12 words.');
  }
  return { events, key: masters[index].sign };
}

/**
 * The `WebSigner` of the Connect page: the master key sealed in this browser signs a `client: web`
 * login statement (`signWebLogin`), and the executor admits it because the signer is the identity's
 * current master key.
 *
 * The first time the person signs in to a host, the executor knows no device of this identity and
 * refuses with `not-known`. Only when the person agreed to a new host (`mayAdd`) does the site then add the host's own
 * device key (`addHostedDevice`) and sign in again. Every later sign-in is the one statement.
 */
export function masterSigner(deps: MasterSignerDeps): WebSigner {
  const sealedOrThrow = async () => {
    const sealed = await deps.vault.load();
    if (!sealed) throw new NeedsLink('There is no ID in this browser.');
    return sealed;
  };

  async function signIn(ask: LoginAsk, address: string, scid: string, index: number): Promise<LoginAnswer> {
    const { key } = await currentKey(deps.store, scid, index);
    return signInAt(deps.executor, address, { scid, key }, ask, (statement) =>
      withMaster(deps.vault, (master) => signWebLogin(master, statement)),
    );
  }

  return {
    async login(ask) {
      const sealed = await sealedOrThrow();
      const address = hostUrl(ask.host);
      try {
        const answer = await signIn(ask, address, sealed.scid, sealed.index);
        await deps.hosts?.signedIn(address, async () => {
          const executor = deps.executor(address);
          try {
            return await executor.hostInfo();
          } finally {
            executor.close();
          }
        });
        return answer;
      } catch (failure) {
        if (!isNotKnown(failure)) throw failure;
      }
      if (!ask.mayAdd) throw new HostIsNew();
      // The host holds no device of this identity: add the one it makes, then sign in again.
      ask.screen.message('Setting up', 'This host becomes one of your devices. This takes a moment.');
      await deps.hosts?.idle();
      const executor = deps.executor(address);
      try {
        await addHostedDevice({
          vault: deps.vault,
          store: deps.store,
          host: executor,
          scid: sealed.scid,
          ops: { ...wasmJoinOps, ...deps.join },
          onAdded: (host) => deps.hosts?.added(address, host) ?? Promise.resolve(),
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
