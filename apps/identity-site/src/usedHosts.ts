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

const APPROVED = 'coasys-approved-hosts';

/** The hosts the person signed in to for an app in this browser, by the app's origin: only for them is a renewal signed. */
export function approvedHosts(storage: Storage | undefined) {
  const read = (): Record<string, string[]> => {
    try {
      const kept: unknown = JSON.parse(storage?.getItem(APPROVED) ?? '{}');
      return kept && typeof kept === 'object' ? (kept as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  };
  const of = (all: Record<string, string[]>, origin: string): string[] => {
    const hosts = Object.hasOwn(all, origin) ? all[origin] : [];
    return Array.isArray(hosts) ? hosts : [];
  };
  return {
    has: (origin: string, host: string): boolean => of(read(), origin).includes(host),
    add: (origin: string, host: string): void => {
      const all = read();
      const hosts = [host, ...of(all, origin).filter((other) => other !== host)].slice(0, MOST);
      try {
        storage?.setItem(APPROVED, JSON.stringify({ ...all, [origin]: hosts }));
      } catch {
        // The app then asks the person to sign in again.
      }
    },
  };
}

export function forgetHosts(storage: Storage | undefined): void {
  storage?.removeItem(KEY);
  storage?.removeItem(APPROVED);
}
