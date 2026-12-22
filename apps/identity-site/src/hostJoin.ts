import { checkClaim, openNodeOffer, signAdd, signStoreRequest } from '@coasys/identity-wasm';

import { type MasterKey, type MasterVault, withMaster } from './masterVault';
import type { Executor } from './session';
import { appendBody, appendPath, offersPath, type StoreClient, type StoreOffer } from './store';
import { ready } from './wasm';

/**
 * The first sign-in to a host: coasys.id unseals the master key and adds a device key that the host
 * makes and keeps for this identity (a cloud device). The steps, each one master-signed call of
 * `@coasys/identity-wasm` and one call to the store or the host:
 *
 * 1. `host.info`: the host takes new people.
 * 2. `openNodeOffer`: a node offer for the store, put in the store; its string goes to `host.join`.
 * 3. The host makes its device key and claims the offer at the store. The site lists its offers
 *    (a signed read) until the claim is there and checks it with `checkClaim`.
 * 4. `signAdd` spends the claim; the `add` event goes to the store under the master key's request header.
 * 5. `host.joinStatus` until the host reports `active`.
 *
 * The master key is unsealed once for each step, never held across a wait. The master key itself
 * is never given to the host: a node offer carries no master key.
 */

/**
 * The wasm calls this flow makes, with the result shapes `@coasys/identity-wasm` documents (its
 * generated types say `any`); the defaults are the package's own.
 */
export interface JoinOps {
  openNodeOffer: (
    master: MasterKey,
    events: unknown[],
    storeUrl: string,
    nowSeconds: number,
  ) => { signedOffer: unknown; offerString: string };
  checkClaim: (signedOffer: unknown, claimView: unknown) => unknown;
  signAdd: (master: MasterKey, events: unknown[], signedOffer: unknown, claimView: unknown) => unknown;
  signStoreRequest: typeof signStoreRequest;
}

export const wasmJoinOps: JoinOps = { openNodeOffer, checkClaim, signAdd, signStoreRequest };

export interface JoinDeps {
  vault: MasterVault;
  store: StoreClient;
  host: Pick<Executor, 'hostInfo' | 'hostJoin' | 'hostJoinStatus'>;
  /** The identity this master key belongs to. */
  scid: string;
  ops?: JoinOps;
  /** Unix ms. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** How long the host has to claim the offer and then to report `active`, each. */
  timeoutMs?: number;
}

/** A reason in words for a person: the host refused, or did not finish. */
export class HostJoinError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HostJoinError';
  }
}

const LIST_WAIT_SECONDS = 8;
const STATUS_INTERVAL_MS = 1000;
const encoder = new TextEncoder();

/** Adds the host's device key to the identity, or throws a `HostJoinError` that says why not. */
export async function addHostedDevice(deps: JoinDeps): Promise<void> {
  const { vault, store, host, scid } = deps;
  const ops = deps.ops ?? wasmJoinOps;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = deps.timeoutMs ?? 60_000;
  const seconds = () => Math.floor(now() / 1000);
  const did = `did:scid:coasys:1:${scid}`;
  await ready();

  const info = await host.hostInfo();
  if (!info.multiUser) throw new HostJoinError('This host does not take other people.');
  if (info.full) throw new HostJoinError('This host is full.');

  const events = await store.events(scid);
  if (!events) throw new HostJoinError('The identity store has no log for this identity.');
  const { signedOffer, offerString } = await withMaster(vault, (master: MasterKey) =>
    ops.openNodeOffer(master, events, store.base, seconds()),
  );
  await store.openOffer(scid, signedOffer);
  const { joinHandle } = await host.hostJoin(did, offerString);

  // The host claims the offer with the device key it makes: wait for the claim at the store.
  const offerId = (signedOffer as StoreOffer['offer']).offer.offerId;
  const claim = await waitForClaim();
  async function waitForClaim(): Promise<unknown> {
    const until = now() + timeoutMs;
    while (now() < until) {
      const header = await withMaster(vault, (master) =>
        ops.signStoreRequest(master, events!, store.storeKey, 'GET', offersPath(scid), new Uint8Array(), seconds()),
      );
      const listed = await store.offers(scid, header, LIST_WAIT_SECONDS);
      const mine = listed.find((entry) => entry.offer.offer.offerId === offerId);
      if (mine?.state.state === 'claimed') return mine.state.claim;
      if (mine && mine.state.state !== 'open') throw new HostJoinError('The host did not take the offer.');
      if (!mine) throw new HostJoinError('The offer is gone from the store.');
    }
    throw new HostJoinError('The host did not answer in time.');
  }

  // A claim whose device signature does not cover the offer throws here: nothing is added for it.
  ops.checkClaim(signedOffer, claim);

  const add = await withMaster(vault, (master) => ops.signAdd(master, events, signedOffer, claim));
  const body = appendBody([add]);
  const header = await withMaster(vault, (master) =>
    ops.signStoreRequest(master, events, store.storeKey, 'POST', appendPath(scid), encoder.encode(body), seconds()),
  );
  await store.appendEvents(scid, [add], undefined, header);

  const until = now() + timeoutMs;
  for (;;) {
    const status = await host.hostJoinStatus(joinHandle);
    if (status.state === 'active') return;
    if (status.state === 'failed' || status.state === 'expired') {
      throw new HostJoinError(`The host could not finish joining${status.reason ? `: ${status.reason}` : '.'}`);
    }
    if (now() >= until) throw new HostJoinError('The host did not finish joining in time.');
    await sleep(STATUS_INTERVAL_MS);
  }
}
