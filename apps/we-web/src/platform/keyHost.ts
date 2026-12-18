/**
 * The executor this phone logs in to with its device key: a URL, kept in the app's localStorage.
 *
 * Under its own key, apart from the session store's (`we.hosted.session`) and the guest mark's
 * (`storedSession`): those are about a password session and a guest's, and a key login must never be
 * confused with them, or replace them. Only read now:
 * the phone's join screen no longer writes it (hosts are added in Settings > Devices), but an older
 * install may hold one, and it still counts as a host.
 */
export const KEY_HOST_KEY = 'we-phone/key-host';

/**
 * Set when the person chose "Not now" on the phone's join screen: WE then boots to its own sign-in
 * rather than sending them back to join. {@link forgetJoinDeclined} asks again.
 */
export const JOIN_DECLINED_KEY = 'we-phone/join-declined';

/** Whether the person said "Not now" to joining with this phone's device key. */
export function joinDeclined(storage: Pick<Storage, 'getItem'> | undefined = safeLocalStorage()): boolean {
  try {
    return !!storage?.getItem(JOIN_DECLINED_KEY);
  } catch {
    return false;
  }
}

/** Lets the next boot offer joining again. */
export function forgetJoinDeclined(storage: Pick<Storage, 'removeItem'> | undefined = safeLocalStorage()): void {
  try {
    storage?.removeItem(JOIN_DECLINED_KEY);
  } catch {
    // No storage: nothing was kept.
  }
}

/** The URL, when one is set and is http(s). */
export function readKeyHost(storage: Pick<Storage, 'getItem'> | undefined = safeLocalStorage()): string | null {
  let value: string | null = null;
  try {
    value = storage?.getItem(KEY_HOST_KEY) ?? null;
  } catch {
    return null;
  }
  return value && isHttpUrl(value) ? value.replace(/\/+$/, '') : null;
}

/** Remembers `url` as the executor to log in to; `null` forgets it. */
export function rememberKeyHost(
  url: string | null,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeLocalStorage(),
): void {
  if (!storage) return;
  if (url === null) {
    storage.removeItem(KEY_HOST_KEY);
    return;
  }
  if (!isHttpUrl(url)) throw new Error('the executor URL is http(s)');
  storage.setItem(KEY_HOST_KEY, url.replace(/\/+$/, ''));
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The hosts the person added in Settings, as a JSON list of origins. The host an older install
 * kept under {@link KEY_HOST_KEY} is one of them whether or not it was added here, so a phone that
 * joined before this list existed keeps its host.
 */
export const HOSTS_KEY = 'we-phone/hosts';

type HostStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The hosts, in the order they were added; the legacy key host, when it is none of them, last. */
export function readHosts(storage: HostStorage | undefined = safeLocalStorage()): string[] {
  const hosts: string[] = [];
  try {
    const stored: unknown = JSON.parse(storage?.getItem(HOSTS_KEY) ?? '[]');
    if (Array.isArray(stored)) {
      for (const item of stored) {
        const host = typeof item === 'string' ? normaliseHost(item) : null;
        if (host) hosts.push(host);
      }
    }
  } catch {
    // A list that cannot be read is no list: the legacy key host below is still there.
  }
  const joined = normaliseHost(readKeyHost(storage) ?? '');
  if (joined) hosts.push(joined);
  return [...new Set(hosts)];
}

/**
 * The one form a host is kept and compared in: origin and path, without a trailing slash, query or
 * fragment. The path stays because the key login uses the address whole (a host behind a reverse
 * proxy lives under one) and the legacy key host kept the full address it was given, so both sources name
 * the same host the same way. `null` when it is not an http(s) address.
 */
export function normaliseHost(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/**
 * The address a typed host names, in the form hosts are kept in ({@link normaliseHost}), or an error
 * in words for the person. `https://` only: the release app allows no cleartext traffic.
 */
export function parseHostAddress(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('That isn’t an address. Use one like https://host.example:12000.');
  }
  if (url.protocol !== 'https:') throw new Error('Use an https:// address, like https://host.example:12000.');
  return normaliseHost(url.href) as string;
}

/** Adds the host at `input` to the list; a host already listed is not listed twice. */
export function addHostAddress(input: string, storage: HostStorage | undefined = safeLocalStorage()): string {
  const origin = parseHostAddress(input);
  if (!storage) throw new Error('This device can’t keep a host list.');
  const hosts = readHosts(storage);
  if (!hosts.includes(origin)) {
    try {
      storage.setItem(HOSTS_KEY, JSON.stringify([...hosts, origin]));
    } catch {
      throw new Error('This device couldn’t save the host. Check its storage and try again.');
    }
  }
  return origin;
}

/** Forgets the host at `address`, including as the legacy key host. */
export function removeHostAddress(address: string, storage: HostStorage | undefined = safeLocalStorage()): void {
  if (!storage) return;
  const target = normaliseHost(address) ?? address;
  const rest = readHosts(storage).filter((host) => host !== target);
  try {
    storage.setItem(HOSTS_KEY, JSON.stringify(rest));
    const joined = readKeyHost(storage);
    if (joined !== null && normaliseHost(joined) === target) storage.removeItem(KEY_HOST_KEY);
  } catch {
    throw new Error('This device couldn’t remove the host. Check its storage and try again.');
  }
}
