/**
 * The executor this phone logs in to with its device key: a URL, kept in the app's localStorage.
 *
 * Under its own key, apart from ad4m-connect's: the connect UI's choice of node is about a
 * password session, and a key login must never be confused with it, or replace it. The phone's
 * join screen (`apps/we-mobile/src/identity`) asks for it beside the offer.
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
 * The hosts the person added in Settings, as a JSON list of origins. The host the join page remembers
 * ({@link KEY_HOST_KEY}) is one of them whether or not it was added here, so a phone that joined
 * before this list existed keeps its host.
 */
export const HOSTS_KEY = 'we-phone/hosts';

type HostStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The hosts, in the order they were added; the join page's host, when it is none of them, last. */
export function readHosts(storage: HostStorage | undefined = safeLocalStorage()): string[] {
  const hosts: string[] = [];
  try {
    const stored: unknown = JSON.parse(storage?.getItem(HOSTS_KEY) ?? '[]');
    if (Array.isArray(stored)) {
      for (const item of stored) if (typeof item === 'string' && isHttpUrl(item)) hosts.push(item.replace(/\/+$/, ''));
    }
  } catch {
    // A list that cannot be read is no list: the join page's host below is still there.
  }
  const joined = readKeyHost(storage);
  if (joined) hosts.push(joined);
  return [...new Set(hosts)];
}

/** Whether `host` is this computer, the one place `http://` is allowed. */
function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || /^127(\.\d{1,3}){3}$/.test(hostname);
}

/**
 * The origin a typed address names, or an error in words for the person. `https://` for any host;
 * `http://` only for one on this device, where no one can read the traffic on the way.
 */
export function parseHostAddress(input: string): string {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error('That isn’t an address. Use one like https://host.example:12000.');
  }
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:') {
    if (isLoopback(url.hostname)) return url.origin;
    throw new Error('Use an https:// address. http:// works only for a host on this device.');
  }
  throw new Error('Use an https:// address, like https://host.example:12000.');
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

/** Forgets the host at `address`, including as the join page's host. */
export function removeHostAddress(address: string, storage: HostStorage | undefined = safeLocalStorage()): void {
  if (!storage) return;
  const rest = readHosts(storage).filter((host) => host !== address);
  storage.setItem(HOSTS_KEY, JSON.stringify(rest));
  if (readKeyHost(storage) === address) storage.removeItem(KEY_HOST_KEY);
}
