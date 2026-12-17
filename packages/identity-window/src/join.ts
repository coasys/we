/**
 * Joining an identity by an offer, as the window shows it, over any device key that does the join:
 * the phone's plugin and a browser's custody both answer these calls. The offer link is read (pasted
 * or scanned), the claim is posted to the offer's store, the code card shows the match code, and the
 * window waits until the identity's holder lets this device in.
 *
 * Shared by the phone's identity page (`apps/we-mobile/src/identity`) and the browser's link page
 * (`apps/we-web/link`), which differ in what else they do (the phone also adds devices and keeps a
 * master key) and in what they call themselves, not in how a join goes.
 */
import type { Screen } from './screens';

/** How a claim stands, as the device key reports it. */
export type JoinProgress =
  { state: 'waiting'; detail?: string } | { state: 'joined'; did: string } | { state: 'ended'; reason: string };

/** The calls of a device key a join makes; the phone's plugin and a browser's key both have them. */
export interface JoinKey {
  status(): Promise<{
    keys: unknown;
    identity: unknown;
    pending: { did: string; matchCode: string } | null;
    protection: string;
  }>;
  create(): Promise<{ protection: string }>;
  join(options: { link: string; hint?: string }): Promise<{ did: string; matchCode: string; progress: JoinProgress }>;
  waitJoined(options: { seconds: number }): Promise<{ progress: JoinProgress }>;
  identityStatus(): Promise<{ keyId: string | null }>;
  cancelJoin(): Promise<unknown>;
}

/** What a join says about the device it runs on. */
export interface JoinWords {
  /** Said on the join screen when the key is not kept in secure hardware; the device key is how this device signs in. */
  unprotected: string;
  /** Said when the device is linked already. */
  alreadyLinked: string;
  /** What the `joined` screen calls the key when the device cannot say its id. */
  keyFallback?: string;
}

/**
 * Said on the match screen while the store of the offer does not answer: the claim may not have
 * arrived, so the code will not either.
 */
export const STORE_UNREACHABLE = "Can't reach the store. Check your connection, or cancel and scan a new code.";

/** How long one `waitJoined` asks the store. */
export const JOIN_WAIT_SECONDS = 30;

/** A refusal's own words. */
export function reason(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message;
  }
  return typeof error === 'string' ? error : 'Something went wrong.';
}

/**
 * The store is not answering a claim: the device could not reach it (`unreachable`), or it answered
 * with a failure the claim goes on through (`http <status>`: a 5xx, or a non-2xx with no readable
 * body). A store that answers normally (`open`, `claimed`) is not. `unreadable` (a 2xx the device
 * could not read) is left out: the store did answer, so "check your connection" would mislead.
 */
export function storeNotAnswering(progress: { state: string; detail?: string }): boolean {
  const { state, detail } = progress;
  return state === 'waiting' && (detail === 'unreachable' || !!detail?.startsWith('http '));
}

/** The join's own state and the screens it makes. */
export interface Join {
  /** The first screen: the offer to enter, the code of a claim already posted, or why it cannot start. */
  begin(): Promise<Screen>;
  /** The screen after the person gave an offer: the code card, or the offer again with what went wrong. */
  offer(link: string, hint?: string): Promise<Screen>;
  /** Waits for the holder to let this device in; the screen to show when something changes. */
  wait(): Promise<Screen>;
  /** Drops the claim: the person gave up, so the next join does not open the same old code. */
  cancel(): Promise<void>;
}

export function createJoin(key: JoinKey, words: JoinWords, isCancelled: () => boolean, defaultHint?: string): Join {
  /** The key is kept without hardware protection: the join says so. */
  let unprotected = false;
  /** The code card shown, and whether the store last failed to answer for it. */
  let match: { code: string; did: string; unreachable: boolean } | null = null;

  const failed = (message: string): Screen => ({ screen: 'failed', message });

  /** The code card. A device joins with its own key, never as a desktop's first run: nothing to accept here. */
  function matching(code: string, did: string, unreachable = false): Screen {
    match = { code, did, unreachable };
    const notices = [...(unreachable ? [STORE_UNREACHABLE] : []), ...(unprotected ? [words.unprotected] : [])];
    return {
      screen: 'device-match',
      code,
      did,
      needsAccept: false,
      accepted: false,
      confirmed: false,
      ...(notices.length ? { notice: notices.join(' ') } : {}),
    };
  }

  /** The offer screen. Shown again with an error, it keeps the link the person gave. */
  function offerScreen(error: string | null, link?: string): Screen {
    return link ? { screen: 'enter-offer', error, link } : { screen: 'enter-offer', error };
  }

  return {
    async begin() {
      const status = await key.status();
      if (status.identity) return failed(words.alreadyLinked);
      const protection = status.keys ? status.protection : (await key.create()).protection;
      unprotected = protection === 'software' || protection === 'unknown';
      if (status.pending) return matching(status.pending.matchCode, status.pending.did);
      return offerScreen(null);
    },

    async offer(link, hint = defaultHint) {
      try {
        const joined = await key.join({ link, ...(hint ? { hint } : {}) });
        return matching(joined.matchCode, joined.did, storeNotAnswering(joined.progress));
      } catch (error) {
        return offerScreen(reason(error), link);
      }
    },

    async wait() {
      for (;;) {
        if (isCancelled()) return failed('Cancelled.');
        const { progress } = await key.waitJoined({ seconds: JOIN_WAIT_SECONDS });
        // The window waits again on the screen it is given. The key keeps asking while the store
        // answers, so a screen comes back when the notice has to appear or go.
        if (progress.state === 'waiting' && match) {
          const unreachable = storeNotAnswering(progress);
          if (unreachable || match.unreachable) return matching(match.code, match.did, unreachable);
        }
        if (progress.state === 'joined') {
          const keyId = await key.identityStatus().then(
            (view) => view.keyId,
            () => null,
          );
          return { screen: 'joined', did: progress.did, keyId: keyId ?? words.keyFallback ?? 'a new device key' };
        }
        if (progress.state === 'ended') return failed(progress.reason);
      }
    },

    async cancel() {
      await key.cancelJoin().catch(() => undefined);
    },
  };
}
