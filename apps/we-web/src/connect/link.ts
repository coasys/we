import { checkMessage, deviceString, matchCode, openMessage, ticketScid } from '@coasys/identity-wasm';
import qrcode from 'qrcode-generator';

import { type BrowserKey, type KeyVault, withEnc } from './browserKey';
import type { OfferTicket, StoreClient } from './store';
import { ready } from './wasm';

/** How long a link code is good for, from when it is shown. */
export const OFFER_LIFE_SECONDS = 300;
/** One long poll of the store: the store refuses a `wait` over 8 s (`MAX_WAIT_S` in ad4m's identity-store). */
export const POLL_SECONDS = 8;

/**
 * The device string the holder opens or scans: this browser's public keys, its nonce, the store to
 * write to, and `expiresAt` (Unix seconds), the end of the code.
 */
export async function deviceLink(key: BrowserKey, store: string, hint: string, expiresAt: number): Promise<string> {
  await ready();
  return deviceString(key.signMultikey, key.encMultikey, key.r, expiresAt, hint.slice(0, 64), store);
}

/**
 * Whether the identity's log, replayed now, still lists `key` under its key id and has not revoked
 * it. A browser the person removed on another device is not linked any more, and must link a new key.
 */
export async function stillLinked(store: StoreClient, key: BrowserKey): Promise<boolean> {
  if (!key.scid || !key.keyId) return false;
  const chain = await store.log(key.scid);
  try {
    return chain.deviceKeyId(key.signMultikey) === key.keyId;
  } finally {
    chain.free();
  }
}

export function qrSvg(text: string): string {
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return code.createSvgTag({ scalable: true, margin: 2 });
}

export interface LinkRun {
  key: BrowserKey;
  store: StoreClient;
  vault: KeyVault;
  hint: string;
  now: () => number;
  /** Called with the match code once the offer is claimed; the person compares it on the holder. */
  onMatch: (code: string) => void;
  /** The end of the code shown, in Unix seconds (`deviceLink`'s `expiresAt`). */
  expiresAt: number;
  signal: AbortSignal;
}

const cancelled = () => new Error('Linking was cancelled');
const expired = () => new Error('The code expired. Try again.');
/** Why the link's own signal aborted when the code ran out, as against the person cancelling. */
const DEADLINE = Symbol('deadline');

/** Stops the link when the person cancelled or the code ran out. */
function check(run: LinkRun): void {
  if (run.signal.aborted) throw run.signal.reason === DEADLINE ? expired() : cancelled();
  if (run.now() >= run.expiresAt * 1000) throw expired();
}

/** A store call failed: say why the link stopped, if that is why, else let the call's error go up. */
function stop(run: LinkRun, failure: unknown): never {
  check(run);
  throw failure;
}

/**
 * Opens one inbox message and returns the offer ticket in it, checked against the identity's
 * replayed log: the sender, the signatures and the ticket. A message that fails any of that is not
 * a ticket (the WASM throws a plain `{code, reason}`); a failed network call is an `Error` and goes
 * up, so the message stays in the inbox for the next try.
 */
async function ticketIn(run: LinkRun, address: string, sealed: string): Promise<OfferTicket | undefined> {
  try {
    const payload = await withEnc<unknown>(run.key, (enc) => openMessage(enc, address, run.key.r, sealed));
    const scid = ticketScid(payload);
    if (!scid) return undefined;
    const chain = await run.store.log(scid, run.signal);
    try {
      const checked = checkMessage(payload, run.key.signMultikey, chain, Math.floor(run.now() / 1000)) as {
        kind: string;
        ticket?: OfferTicket;
      };
      return checked.kind === 'claim-offer' ? checked.ticket : undefined;
    } finally {
      chain.free();
    }
  } catch (failure) {
    if (failure instanceof Error) throw failure;
    return undefined;
  }
}

/**
 * The link flow: wait for the holder's offer ticket, check it, claim it with this browser's key,
 * show the match code, wait until the holder spends the offer, then replay the log again and keep
 * the key id it gives this browser. The browser trusts its own key only through that log.
 */
export async function runLink(supplied: LinkRun): Promise<BrowserKey> {
  // Until the claim, every store request of the flow ends at the code's expiry, or when the person
  // cancels. The code's expiry ends only the wait for the scan.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(DEADLINE), Math.max(0, supplied.expiresAt * 1000 - supplied.now()));
  try {
    return await link({ ...supplied, signal: AbortSignal.any([supplied.signal, deadline.signal]) }, () => {
      // Claimed in time: from here the offer's own end counts (`expired` in `finish`), not the code's.
      clearTimeout(timer);
      return { ...supplied, expiresAt: Infinity };
    });
  } finally {
    clearTimeout(timer);
  }
}

async function link(run: LinkRun, claimed: () => LinkRun): Promise<BrowserKey> {
  const { key, store, signal } = run;
  const address = await store.address(key);
  for (;;) {
    check(run);
    const messages = await store.readInbox(key, POLL_SECONDS, signal).catch((failure: unknown) => stop(run, failure));
    for (const message of messages) {
      const ticket = await ticketIn(run, address, message.sealed).catch((failure: unknown) => stop(run, failure));
      await store.ackInbox(key, message.id, signal).catch((failure: unknown) => stop(run, failure));
      if (!ticket) continue;
      check(run);
      await store.claim(key, ticket, run.hint, signal).catch((failure: unknown) => stop(run, failure));
      const waiting = claimed();
      check(waiting);
      run.onMatch(matchCode(ticket.scid, ticket.offerId, key.signMultikey, key.r));
      return finish(waiting, ticket);
    }
  }
}

async function finish(run: LinkRun, ticket: OfferTicket): Promise<BrowserKey> {
  const { key, store, signal } = run;
  for (;;) {
    check(run);
    const state = await store
      .offerState(ticket.scid, ticket.offerId, key.signMultikey, POLL_SECONDS, signal)
      .catch((failure: unknown) => stop(run, failure));
    if (state?.state === 'spent') break;
    if (!state || state.state === 'expired') throw expired();
  }
  const chain = await store.log(ticket.scid, signal).catch((failure: unknown) => stop(run, failure));
  const keyId = chain.deviceKeyId(key.signMultikey);
  chain.free();
  if (!keyId) throw new Error('the key log does not list this browser');
  // Cancelled or expired during that read: the key is not kept.
  check(run);
  const linked = { ...key, scid: ticket.scid, keyId };
  await run.vault.save(linked);
  return linked;
}
