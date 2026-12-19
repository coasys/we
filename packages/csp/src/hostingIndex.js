/**
 * What a hosting index address may be, in one place.
 *
 * The seed names a hosting index per universe (`hostingIndex`). The seed check, the
 * Content-Security-Policy and the app's index client all read that address, so all three apply this
 * one rule: an `https://` address at the root of its host, with no credentials, query or fragment.
 * A trailing slash is fine.
 */

/**
 * Why `value` is not a hosting index address, or `null` when it is one.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function hostingIndexProblem(value) {
  if (typeof value !== 'string' || !value.trim()) return 'it must be an https:// address';
  const text = value.trim();
  // `new URL` repairs `https:host`, `https:/host` and `https:\\host` into `https://host/`, so the written form is held to the rule.
  if (!/^https:\/\//i.test(text) || text.includes('\\')) return 'it must be an https:// address';
  // `new URL` drops an empty query or fragment (`https://host?`), so the raw text is checked too.
  if (/[?#]/.test(text)) return 'it must have no query or fragment';
  let url;
  try {
    url = new URL(text);
  } catch {
    return 'it is not a URL';
  }
  if (url.protocol !== 'https:' || !url.hostname) return 'it must be an https:// address';
  if (url.username || url.password) return 'it must have no user name or password';
  if (url.pathname !== '/') return 'it must have no path';
  return null;
}
