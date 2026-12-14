/**
 * How a join is addressed and how long it is waited out — the pure half of `SpaceStore.joinSpace`.
 */

import { isSpaceId, parseGuestLink } from '../../guestLink';

/**
 * The three forms a space can be handed to `SpaceStore.joinSpace` in, reduced to the one they
 * share.
 *
 * A share link is an ordinary URL on the web, the backend's own URI everywhere else (see
 * `SpaceInvite.shareLink`), and what a join gate reads off the route is the bare id sitting
 * inside both. Nothing can ask "is this the space I am already joining?" — or "is this the space
 * that just arrived?" — until they collapse to one value, because comparing the raw strings makes a
 * link and the id inside it two different spaces.
 *
 * Scheme-agnostic on purpose: each backend spells its own, and this store is not supposed to know
 * which. Any `<scheme>://` prefix that is not the web's own is the backend's, and the id is
 * what follows it.
 */
export function sharedIdOf(input: string): string {
  const raw = cleanAddress(input);
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) {
    const scheme = raw.indexOf('://');
    return scheme === -1 ? raw : raw.slice(scheme + 3);
  }
  try {
    const segments = new URL(raw).pathname.split('/').filter(Boolean);
    const marker = segments.indexOf('space');
    return (marker === -1 ? segments[segments.length - 1] : segments[marker + 1]) ?? '';
  } catch {
    return raw;
  }
}

/**
 * A pasted address without what the paste brought along: surrounding whitespace, and the invisible
 * characters (zero-width spaces, a byte-order mark, no-break spaces) that chat apps and browsers put
 * around a copied link. Left in, they hide the link from the `https://` test, and the whole string
 * went to the backend as if it were an id.
 */
const INVISIBLE_ONLY = /[\u00a0\u180e\u200b-\u200d\u2060\ufeff]/g;
/** Invisibles are deleted, not spaced: one inside `://` must not split the link in two. */
const cleanAddress = (input: string): string => input.replace(INVISIBLE_ONLY, '').trim();

/** A join address that is none of the forms `joinTargetOf` reads. Its message is for the person. */
export class JoinAddressError extends Error {
  constructor(input: string) {
    super(`"${input}" is not a space address. Paste a share link, a neighbourhood:// address, or the id.`);
    this.name = 'JoinAddressError';
  }
}

/**
 * An address rejection from this store or from a backend adapter. Matched by name, since an adapter
 * cannot import the class; its message is for the person and says nothing about the transport.
 */
export const isJoinAddressError = (error: unknown): error is Error =>
  error instanceof JoinAddressError || (error instanceof Error && error.name === 'JoinAddressError');

/**
 * What to hand the backend, given what the caller had.
 *
 * Three forms are read, and nothing else:
 * - a share link on any WE host, `http(s)://<host>/space/<id>[/…][?…][#…]` — unwrapped to the id,
 *   because a web link is the one shape no backend can read;
 * - a backend URI, `<scheme>://<id>` — passed through, since each backend spells its own scheme;
 * - a bare `<id>` — passed through for the adapter to put its scheme on.
 *
 * Anything else throws a {@link JoinAddressError}. Passing it on was the bug: the adapter saw no
 * scheme it knew, put its own in front, and the backend was asked to join
 * `neighbourhood://<the whole pasted text>`.
 */
export function joinTargetOf(input: string): string {
  const raw = cleanAddress(input);
  if (/^https?:\/\//i.test(raw)) {
    const guest = parseGuestLink(raw);
    if (guest) return guest.spaceId;
    let segments: string[] = [];
    try {
      segments = new URL(raw).pathname.split('/').filter(Boolean);
    } catch {
      throw new JoinAddressError(raw);
    }
    const marker = segments.indexOf('space');
    const id = marker === -1 ? undefined : segments[marker + 1];
    if (id && isSpaceId(id)) return id;
    throw new JoinAddressError(raw);
  }
  const uri = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i.exec(raw);
  if (uri) {
    if (isSpaceId(uri[2])) return `${uri[1]}://${uri[2]}`;
    throw new JoinAddressError(raw);
  }
  if (isSpaceId(raw)) return raw;
  throw new JoinAddressError(raw);
}

/** Does this dataset answer to the id a caller asked to join, in whichever form they had it? */
export function datasetAnswersTo(ds: { id: string; sharedId?: string; sharedUri?: string }, input: string): boolean {
  const target = cleanAddress(input);
  const id = sharedIdOf(target);
  return ds.id === target || ds.id === id || ds.sharedId === id || ds.sharedUri === target;
}

/**
 * How long a join keeps looking for a dataset after the call to make it has already failed.
 *
 * Joining is a long-running backend operation wearing a request/response call's clothes: the
 * backend may have to fetch what the shared dataset is and install how it syncs before the dataset
 * exists at all, and only creates it at the very end. The transport can give up well before that on
 * a first join — one backend's client applies one flat 30s timeout to every call it makes — and
 * the resulting 408 says nothing whatsoever about whether the join is still running. It usually is.
 *
 * So a failed call is not a failed join, and the honest response to one is to keep watching for a
 * while. Five minutes is past the point where a join that is going to work has worked, and the
 * backoff keeps a remote host from being asked a hundred times to find out.
 */
export const JOIN_RECOVERY_WINDOW_MS = 5 * 60_000;
export const JOIN_RECOVERY_FIRST_POLL_MS = 2_000;
export const JOIN_RECOVERY_MAX_POLL_MS = 15_000;

/** When a join stops looking instant, so the UI can say so instead of spinning in silence. */
export const JOIN_SLOW_AFTER_MS = 8_000;

/**
 * Did the *call* give up, or did the backend answer?
 *
 * Only the first is worth waiting out. A timeout or a dropped socket says nothing about whether the
 * join is still running, so the question is simply unanswered and worth asking again. Anything else
 * is the backend having looked and told us: a URL that resolves to no space does not become one by
 * being asked about for another five minutes, and treating the two alike would leave someone who
 * pasted a bad link watching a spinner until the recovery window ran out.
 */
export function transportGaveUp(error: unknown): boolean {
  if (isJoinAddressError(error)) return false;
  const raw = error instanceof Error ? error.message : String(error);
  return /timed out|timeout|\b408\b|\b503\b|websocket|network error|failed to fetch|fetch failed/i.test(raw);
}

/**
 * What to tell someone whose join did not work.
 *
 * The two cases stay separate even here, past the end of the recovery window: a join that outlasted
 * the window may still be running (it is a budget, not a guarantee), which makes "try again" better
 * advice than it sounds — a second attempt is cheap once the dataset exists, because the backend
 * hands back the one it already made rather than making another.
 */
export const joinErrorMessage = (error: unknown): string =>
  isJoinAddressError(error)
    ? error.message
    : transportGaveUp(error)
      ? 'This is taking longer than expected. The space may still be joining in the background — try again in a minute.'
      : "Couldn't join this space. Check the link and try again.";
