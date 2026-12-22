/** What an app of this device asks `/email` for: a check of an email address for the ID that the person is making in it. */
export interface EmailRequest {
  did: string;
  state: string;
  /** Where the answer goes: a program on this computer, or this site's own address for the phone's app. */
  returnTo: string;
  waits: 'phone' | 'computer';
}

/**
 * A program that listens on this computer: the loopback address as a number, a port that no system service has, and a
 * plain path. The text itself is matched, before any parser reads another address into it. A path has no dot, no `%`
 * and no empty part, so that no other local program can be led to send the token on (`//evil.example/`).
 */
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):(\d{4,5})(?:\/[A-Za-z0-9_-]{1,64}){1,4}$/;

/** The address of this site that the phone's Coasys app takes over. */
const DONE = '/email/done';

/** Who waits for the answer: the phone's app, or a program on this computer. Undefined: nobody that may have it. */
function waitsAt(address: string, site: string): EmailRequest['waits'] | undefined {
  if (address === site + DONE) return 'phone';
  const port = Number(LOOPBACK.exec(address)?.[1]);
  return port >= 1024 && port <= 65535 ? 'computer' : undefined;
}

/**
 * The request in the page's query, or `undefined` when one part is missing, doubled or not allowed.
 *
 * Whoever sends a stranger here with an ID of his own (`did`) wants the token for it. It is bound to that ID, so
 * nothing in the link can prove who made it. What protects the person is `returnTo`: the token never leaves their device.
 * `site` is this site's origin.
 */
export function readEmailRequest(search: string, site: string): EmailRequest | undefined {
  const query = new URLSearchParams(search);
  const one = (name: string): string => {
    const values = query.getAll(name);
    return values.length === 1 ? values[0] : '';
  };
  const [did, state, returnTo] = [one('did'), one('state'), one('return')];
  if (!/^did:scid:coasys:1:[1-9A-HJ-NP-Za-km-z]{20,100}$/.test(did)) return undefined;
  const waits = waitsAt(returnTo, site);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state) || !waits) return undefined;
  return { did, state, returnTo, waits };
}

/**
 * The address that brings the answer to the app. A program on this computer reads it from the query. The phone's address is
 * one of this site, so the answer is in the fragment: when no app takes it, no server gets it either.
 */
export const emailAnswer = (
  { returnTo, waits, state }: EmailRequest,
  answer: { token: string } | { error: 'cancelled' },
): string => `${returnTo}${waits === 'phone' ? '#' : '?'}${new URLSearchParams({ state, ...answer }).toString()}`;
