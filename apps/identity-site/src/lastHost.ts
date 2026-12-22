const KEY = 'coasys-last-host';

/** The host this browser last signed in to, offered again when an app names none. An address, not a secret. */
export function lastHost(storage: Storage | undefined): string | undefined {
  try {
    return storage?.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberHost(storage: Storage | undefined, address: string): void {
  try {
    storage?.setItem(KEY, address);
  } catch {
    // The person types the address again next time.
  }
}
