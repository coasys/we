const KEY = 'coasys-used-hosts';
const MOST = 20;

/** When this browser last signed in to each host, by address (unix ms). Addresses, not secrets. */
export function usedHosts(storage: Storage | undefined): Record<string, number> {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(KEY) ?? '{}');
    return kept && typeof kept === 'object' ? (kept as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** The addresses of `used`, the last used first. */
const newestFirst = (used: Record<string, number>): string[] => Object.keys(used).sort((a, b) => used[b] - used[a]);

/** The host this browser signed in to last. */
export const lastHost = (storage: Storage | undefined): string | undefined => newestFirst(usedHosts(storage))[0];

export function rememberHost(storage: Storage | undefined, address: string, now = Date.now()): void {
  const used = { ...usedHosts(storage), [address]: now };
  try {
    const kept = newestFirst(used).slice(0, MOST);
    storage?.setItem(KEY, JSON.stringify(Object.fromEntries(kept.map((url) => [url, used[url]]))));
  } catch {
    // The list is then only in another order next time.
  }
}

export function forgetHosts(storage: Storage | undefined): void {
  storage?.removeItem(KEY);
}
