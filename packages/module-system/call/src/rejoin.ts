/**
 * What a tab remembers about its call, so a reload can put it back.
 *
 * A call lives in memory — the tracks, the connections, the presence lease — so a reload ends it
 * without a word, and the person lands on the page of a call they are no longer in. Discord puts you
 * back; this is the minimum that lets this module do the same: which space, and which call record.
 * The microphone and camera are not kept — a call always starts with both off (see `join`), so
 * resuming one is the same press it always was and no permission prompt appears on a reload.
 *
 * ## `sessionStorage`, not `localStorage`
 *
 * Per tab, and gone when the tab closes. A call is a thing *this tab* is in; a second tab opened
 * afterwards has not joined anything, and `localStorage` would have it join on arrival.
 *
 * A duplicated tab copies `sessionStorage`, so the copy resumes the call too, and takes it over from
 * the original as a join from any second tab does (see the store's `continueCall`).
 */

const KEY = 'we.call.rejoin';

/** The call a tab is in: the space it is in (`Focus.datasetUri`) and the call's record. */
export interface Resume {
  datasetUri: string;
  recordId: string;
}

/**
 * `sessionStorage` throws in some contexts (blocked site data, an opaque origin), so it is reached
 * through this: a tab that cannot remember simply does not resume, and the call itself is untouched.
 */
function storage(): Storage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

/** The call this tab was in when it was last written, or `null` — also for anything unreadable. */
export function readResume(): Resume | null {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Resume>;
    return value.datasetUri &&
      value.recordId &&
      typeof value.datasetUri === 'string' &&
      typeof value.recordId === 'string'
      ? { datasetUri: value.datasetUri, recordId: value.recordId }
      : null;
  } catch {
    return null;
  }
}

/** Remember the call this tab has just joined. */
export function writeResume(resume: Resume): void {
  try {
    storage()?.setItem(KEY, JSON.stringify(resume));
  } catch {
    // A tab that cannot remember its call can still be in it.
  }
}

/** Forget it: the call was left, ended, or is not this tab's to resume. */
export function clearResume(): void {
  try {
    storage()?.removeItem(KEY);
  } catch {
    // Nothing was stored that could be wrong.
  }
}
