import { claim, claimBytes, CodeChain, deviceLink, deviceString, matchCode, newR } from '@coasys/identity-wasm';

import { type BrowserKey, sign } from './browserKey';
import { ready } from './wasm';

/** What this browser needs of a checked offer ticket to answer it. */
export interface TicketRef {
  scid: string;
  offerId: string;
}

export interface Answer {
  /** The claim to post to the store. */
  claim: unknown;
  /** The match code that belongs to it. */
  code: string;
}

/** The device string of one QR code, and what this browser keeps back for its match code. In memory only. */
export interface LinkCode {
  /** The nonce of the device string: it names this browser's inbox and opens what is in it. */
  r: string;
  /** The text of the QR code. */
  link: string;
  /** The claim of the ticket's offer and its code; nothing once this QR code took its last offer. */
  answer(ticket: TicketRef): Promise<Answer | undefined>;
  free(): void;
}

/**
 * One QR code of `key`. Every call of the core that shapes the device string, the claim's reveal and the
 * match code is in this file, so a change of that format is a change here.
 *
 * The device string commits to a value that only the claim reveals, so nobody who replaced the QR code can
 * search for an offer that makes this browser show the code the phone expects.
 *
 * `origin` is where this site is served. The core's link names `coasys.id`; the code opens the site the
 * computer is on, which is the same in production.
 */
export async function newLinkCode(
  key: BrowserKey,
  { origin, store, hint, expires }: { origin: string; store: string; hint: string; expires: number },
): Promise<LinkCode> {
  await ready();
  const r = newR();
  const codes = new CodeChain();
  const name = hint.slice(0, 64);
  const device = deviceString(key.signMultikey, key.encMultikey, r, codes.commit, expires, name, store);
  const { pathname, hash } = new URL(deviceLink(device));
  return {
    r,
    link: `${origin}${pathname}${hash}`,
    async answer(ticket) {
      const reveal = codes.revealFor(ticket.offerId);
      if (reveal === undefined) return undefined;
      // `false`: this browser does not ask to keep the master key.
      const coSig = await sign(key, claimBytes(ticket, key.signMultikey, key.encMultikey, false));
      return {
        claim: claim(ticket, key.signMultikey, key.encMultikey, false, name, coSig, reveal) as unknown,
        code: matchCode(ticket.scid, ticket.offerId, key.signMultikey, r, reveal),
      };
    },
    free: () => codes.free(),
  };
}
