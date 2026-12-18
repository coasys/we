/**
 * The origin a URL is at, resolved against `base` the way the page resolves an `src`: so an app
 * registered at a relative address (`../flux/app/dist`) is at the origin of the page that loads it.
 * Null for a URL with no origin of its own to compare against (`about:`, `data:`, a file), and for
 * one that does not parse.
 */
export function originOf(url: string | null | undefined, base: string): string | null {
  if (!url) return null;
  try {
    const { origin } = new URL(url, base);
    return origin && origin !== 'null' ? origin : null;
  } catch {
    return null;
  }
}

/** The page's own address as a URL to resolve against, from the platform's parts of it. */
export function addressHref(address: { origin: string; pathname: string; search?: string }): string {
  return `${address.origin}${address.pathname}${address.search ?? ''}`;
}
