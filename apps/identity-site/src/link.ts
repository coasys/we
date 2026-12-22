import {
  checkMessage,
  claim,
  claimBytes,
  deviceLink,
  deviceString,
  matchCode,
  openMessage,
  preInboxAddress,
  ticketScid,
} from '@coasys/identity-wasm';

import { type BrowserKeyVault, freshNonce, type LinkedKey, makeKey, sign, withEnc } from './browserKey';
import type { StoreClient } from './store';
import { ready } from './wasm';

/** How long the QR code is good: the core refuses a device string that lives longer. */
export const CODE_LIFE_SECONDS = 300;
/** One long poll of the store, which refuses a `wait` over 8 s. */
export const POLL_SECONDS = 8;
/** How long after the offer's end this page still waits for the phone's last write. */
const LAST_WRITE_SECONDS = 30;
const RETRY_MS = 2000;
const TRIES = 5;

/** The offer ticket of an opened and checked message: what the WASM's `claim` takes. */
interface OfferTicket {
  scid: string;
  offerId: string;
  signedOffer: { offer: { expires: number } };
}

/** Why a link ended without a linked browser. */
export type LinkEnd = 'expired' | 'refused' | 'cancelled' | 'ended';

export class LinkEnded extends Error {
  constructor(readonly end: LinkEnd) {
    super(`the link ended: ${end}`);
    this.name = 'LinkEnded';
  }
}

export interface LinkRun {
  store: StoreClient;
  vault: BrowserKeyVault;
  /** What this browser calls itself on the phone. Nothing proves it. */
  hint: string;
  /** Where this site is served: the QR code opens its `/d`. */
  origin: string;
  signal: AbortSignal;
  /** The QR code's text. */
  onCode: (link: string) => void;
  /** The identity the phone offers. The person says whether it is theirs, before anything is claimed. */
  onIdentity: (scid: string) => Promise<boolean>;
  /** The match code: the person types it on the phone. */
  onMatch: (code: string) => void;
  /** Unix ms. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * The device link for the QR code. The format is the WASM's; only the host is this site's own, so that a
 * phone's camera opens the site the computer is on (`coasys.id` in production, where the two are the same).
 */
export function linkOn(origin: string, text: string): string {
  const link = new URL(deviceLink(text));
  return `${origin}${link.pathname}${link.hash}`;
}

/**
 * The computer's side of "link this browser": show a new key as a QR code, take the phone's sealed offer,
 * name the identity, claim the offer, show the match code, and wait until the identity's key log lists the
 * key. Only then is the key saved. Every run makes a key of its own.
 */
export async function runLink(run: LinkRun): Promise<LinkedKey> {
  await ready();
  const { store, signal } = run;
  const now = run.now ?? (() => Date.now());
  const seconds = () => Math.floor(now() / 1000);
  const sleep = run.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const live = () => {
    if (signal.aborted) throw new LinkEnded('cancelled');
  };
  /** A call to the store that a short loss of the network does not end. After `until` (unix seconds) it is `expired`. */
  const steady = async <T>(call: () => Promise<T>, until = Infinity): Promise<T> => {
    for (let tries = 1; ; tries++) {
      live();
      try {
        return await call();
      } catch (failure) {
        // A computer that slept comes back after the end, with a call the store no longer takes.
        if (seconds() >= until) throw new LinkEnded('expired');
        if (tries === TRIES || failure instanceof LinkEnded) throw failure;
        await sleep(RETRY_MS);
      }
    }
  };

  const key = await makeKey(now());
  const r = await freshNonce();
  const reader = { signMultikey: key.signMultikey, r, sign: (bytes: Uint8Array) => sign(key, bytes) };
  const expires = seconds() + CODE_LIFE_SECONDS;
  run.onCode(
    linkOn(run.origin, deviceString(key.signMultikey, key.encMultikey, r, expires, run.hint.slice(0, 64), store.base)),
  );

  const ticket = await waitForTicket();
  const mine = await run.onIdentity(ticket.scid);
  live();
  if (!mine) throw new LinkEnded('cancelled');

  const coSig = await sign(key, claimBytes(ticket, key.signMultikey, key.encMultikey, false));
  const body: unknown = claim(ticket, key.signMultikey, key.encMultikey, false, run.hint, coSig);
  const gone = await steady(() => store.claim(ticket.scid, ticket.offerId, body));
  if (gone) throw new LinkEnded(endOf(gone));
  live();
  run.onMatch(matchCode(ticket.scid, ticket.offerId, key.signMultikey, r));
  await waitForSpend();

  const keyId = await steady(async () => {
    const chain = await store.log(ticket.scid);
    try {
      return chain.deviceKeyId(key.signMultikey);
    } finally {
      chain.free();
    }
  });
  if (!keyId) throw new LinkEnded('ended');
  const linked: LinkedKey = { ...key, scid: ticket.scid, keyId, usedAt: now() };
  await run.vault.exclusive((tx) => tx.save(linked));
  return linked;

  async function waitForTicket(): Promise<OfferTicket> {
    const address = preInboxAddress(key.signMultikey, r);
    while (seconds() < expires) {
      const messages = await steady(
        () => store.readInbox(reader, Math.max(1, Math.min(POLL_SECONDS, expires - seconds()))),
        expires,
      );
      live();
      for (const message of messages) {
        const found = await steady(() => ticketIn(address, message.sealed));
        // The message is good for one try either way; the store drops it by itself if this fails.
        await store.ackInbox(reader, message.id).catch(() => undefined);
        if (found) return found;
      }
    }
    throw new LinkEnded('expired');
  }

  /**
   * The ticket in one inbox message, checked against the identity's replayed log: the sender, the
   * signatures and the ticket. A message that fails any of that is no ticket (the WASM throws a plain
   * `{code, reason}`). A failed network call is an `Error` and goes up.
   */
  async function ticketIn(address: string, sealed: string): Promise<OfferTicket | undefined> {
    try {
      const payload = await withEnc<unknown>(key, (enc) => openMessage(enc, address, r, sealed));
      const scid = ticketScid(payload);
      if (!scid) return undefined;
      const chain = await store.log(scid);
      try {
        const checked = checkMessage(payload, key.signMultikey, chain, seconds()) as {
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

  async function waitForSpend(): Promise<void> {
    const until = ticket.signedOffer.offer.expires + LAST_WRITE_SECONDS;
    for (;;) {
      const state = await steady(() => store.offerState(ticket.scid, ticket.offerId, key.signMultikey, POLL_SECONDS));
      live();
      if (state === 'spent') return;
      if (state !== 'open' && state !== 'claimed') throw new LinkEnded(endOf(state));
      if (seconds() >= until) throw new LinkEnded('expired');
    }
  }
}

/** The end an offer's state means here: the phone cancels an offer after a wrong code, or when the person stops. */
const endOf = (state: string | undefined): LinkEnd =>
  state === 'cancelled' ? 'refused' : state === 'expired' ? 'expired' : 'ended';

/** What a browser calls itself on the phone: "Firefox on Linux", or "A browser" when the text names none. */
export function browserName(userAgent: string): string {
  const find = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(userAgent))?.[1];
  const browser = find([
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/Firefox\//, 'Firefox'],
    [/Chrom(e|ium)\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ]);
  const system = find([
    [/Android/, 'Android'],
    [/iPhone|iPad/, 'iOS'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ]);
  return browser ? `${browser}${system ? ` on ${system}` : ''}` : 'A browser';
}

/** An identity's id in groups of four, for a person who compares two screens. */
export const idGroups = (scid: string): string => scid.replace(/(.{4})(?=.)/g, '$1 ');
