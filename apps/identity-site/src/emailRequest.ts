/** What an app of this device asks `/email` for: a check of an email address for the ID that the person is making in it. */
export interface EmailRequest {
  did: string;
  state: string;
  /** Where the answer goes: a program on this computer, or an app link of this site's list. */
  returnTo: string;
}

/**
 * A program that listens on this computer: the loopback address as a number, a port that no system service has, and a
 * plain path. The text itself is matched, before any parser reads another address into it. A path has no dot, no `%`
 * and no empty part, so that no other local program can be led to send the token on (`//evil.example/`).
 */
const LOOPBACK = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):(\d{4,5})(?:\/[A-Za-z0-9_-]{1,64}){1,4}$/;

function mayReturnTo(address: string, appLinks: readonly string[]): boolean {
  if (appLinks.includes(address)) return true;
  const port = Number(LOOPBACK.exec(address)?.[1]);
  return port >= 1024 && port <= 65535;
}

/**
 * The request in the page's query, or `undefined` when one part is missing, doubled or not allowed.
 *
 * Whoever sends a stranger here with an ID of his own (`did`) wants the token for it. It is bound to that ID, so
 * nothing in the link can prove who made it. What protects the person is `returnTo`: the token never leaves their device.
 */
export function readEmailRequest(search: string, appLinks: readonly string[]): EmailRequest | undefined {
  const query = new URLSearchParams(search);
  const one = (name: string): string => {
    const values = query.getAll(name);
    return values.length === 1 ? values[0] : '';
  };
  const [did, state, returnTo] = [one('did'), one('state'), one('return')];
  if (!/^did:scid:coasys:1:[1-9A-HJ-NP-Za-km-z]{20,100}$/.test(did)) return undefined;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state) || !mayReturnTo(returnTo, appLinks)) return undefined;
  return { did, state, returnTo };
}

/** The address that brings the answer to the app. */
export const emailAnswer = ({ returnTo, state }: EmailRequest, answer: { token: string } | { error: 'cancelled' }) =>
  `${returnTo}?${new URLSearchParams({ state, ...answer }).toString()}`;
