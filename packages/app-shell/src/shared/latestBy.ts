/**
 * `latest`, kept once for each key: a newer call under a key makes the older ones under that key
 * stale, and says nothing about another key's.
 *
 * What a store needs when the calls that overlap are about different things. A template choose
 * still reading for the space just left must not be cancelled by the choose for the space the user
 * arrived in; a newer choose for the same space must. Keyed by whatever names the thing the call is
 * for, from a small set — the spaces somebody has joined: a key's tracker is kept for as long as the
 * store is, so a key per record or per field would grow without end over a long session.
 */
import { type Latest, latest } from '@we/module-shared';

/** The tracker for `key`, made on first use and the same one every time after. */
export function latestBy<K>(): (key: K) => Latest {
  const byKey = new Map<K, Latest>();
  return (key) => {
    let tracker = byKey.get(key);
    if (!tracker) {
      tracker = latest();
      byKey.set(key, tracker);
    }
    return tracker;
  };
}
