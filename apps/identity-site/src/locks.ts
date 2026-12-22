/**
 * Every write to the sealed master key's IndexedDB vault runs under one Web Lock, shared by every tab
 * of the origin. A create or a removal reads, decides and writes inside one hold, so two tabs never
 * interleave them.
 *
 * There is no fallback: a browser without Web Locks cannot make the guarantee, so it fails here
 * rather than writing without it.
 */
export function withLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return Promise.reject(new Error('this browser has no Web Locks, so it cannot keep a key safely'));
  return locks.request(name, work);
}
