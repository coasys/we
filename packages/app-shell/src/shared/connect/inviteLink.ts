/**
 * What a host invite link is, in both directions.
 *
 * `https://<identity site>/invite#host=<host origin>&secret=<secret>`
 *
 * The host and the secret both sit in the fragment: a query reaches the identity site's server and
 * its logs (who is invited to which host), a fragment stays in the browser. A link in the older
 * query form (`?host=…`) is not read: it would put the host in a log.
 *
 * Building and reading live in one module because they are inverses, as in `guestLink.ts`: a link
 * the operator's app writes has to be one the person's app accepts. Pure functions over strings.
 */

/** What an invite link says: the host to join, and the secret that admits the person. */
export interface InviteTarget {
  /** The host's origin: `https://…`, or `http://` on this computer only. */
  hostUrl: string;
  /** Base64url, as the host made it. */
  secret: string;
}

/** The path the identity site answers the link on. */
const INVITE_PATH = '/invite';

/** What the host makes a secret of: base64url, with room for a longer one later. */
const SECRET_PATTERN = /^[A-Za-z0-9_-]{1,512}$/;

function isLoopback(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\./.test(h);
}

/** The origin of a URL with no credentials in it, or `null` when it is not one. */
function plainOrigin(text: string): URL | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  return url;
}

/**
 * Whether the text is meant as an invite link, read or not: a web address whose path is `/invite`.
 * A caller uses it to tell a link it cannot read ("ask for a new one") from an address to a host.
 */
export function looksLikeInviteLink(text: string): boolean {
  const url = plainOrigin(text.trim());
  return (
    !!url && (url.protocol === 'https:' || url.protocol === 'http:') && url.pathname.replace(/\/+$/, '') === INVITE_PATH
  );
}

/**
 * Read an invite link, or decide the text is not one.
 *
 * `null` for anything else: a link with the host in its query, a link with no host or no secret, a
 * host with credentials in it, a host that is neither `https` nor loopback. Nothing is guessed from
 * a half-understood link: the caller falls back to treating the text as an address.
 */
export function parseInviteLink(text: string): InviteTarget | null {
  const url = plainOrigin(text.trim());
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return null;
  if (url.pathname.replace(/\/+$/, '') !== INVITE_PATH) return null;
  // The old form named the host in the query. It is refused, not read.
  if (url.searchParams.has('host') || url.searchParams.has('secret')) return null;

  const fragment = new URLSearchParams(url.hash.replace(/^#/, ''));
  const host = fragment.get('host');
  const secret = fragment.get('secret');
  if (!host || !secret || !SECRET_PATTERN.test(secret)) return null;

  const hostUrl = plainOrigin(host);
  if (!hostUrl) return null;
  const secure = hostUrl.protocol === 'https:';
  if (!secure && !(hostUrl.protocol === 'http:' && isLoopback(hostUrl.hostname))) return null;

  return { hostUrl: hostUrl.origin, secret };
}

/**
 * Build the link, or return `''` when there is no link worth handing out.
 *
 * `''` rather than `undefined` because the only consumer is a `$if` in a schema, which reads
 * emptiness as "do not offer this". A host on a loopback address, or one without a certificate,
 * resolves to the recipient's own machine or is refused by the person's app, so no link is made.
 * The identity site has to be a secure origin too: the person opens it in a browser.
 */
export function buildInviteLink(input: {
  siteOrigin: string | undefined;
  hostUrl: string | undefined;
  secret: string | undefined;
}): string {
  const { siteOrigin, hostUrl, secret } = input;
  if (!siteOrigin || !hostUrl || !secret || !SECRET_PATTERN.test(secret)) return '';
  const site = plainOrigin(siteOrigin);
  const host = plainOrigin(hostUrl);
  if (!site || !host) return '';
  for (const url of [site, host]) {
    if (url.protocol !== 'https:' || isLoopback(url.hostname)) return '';
  }
  // Written as the agreed form, host unescaped: an origin holds no `&` or `#`, and the secret is base64url.
  return `${site.origin}${INVITE_PATH}#host=${host.origin}&secret=${secret}`;
}
