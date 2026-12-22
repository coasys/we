/**
 * The address a person's text names, as the origin the executor is dialed at: `https://host[:port]`.
 * A bare `host:port` is https; `wss:` is `https:`; plain `http:` and `ws:` are for this machine only,
 * because the statement and the executor's code travel in the clear on them.
 */
export function hostUrl(text: string): string {
  const typed = text.trim();
  if (!typed) throw new Error('Enter the address of a host.');
  const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
  const secure = url.protocol === 'https:' || url.protocol === 'wss:';
  const plain = url.protocol === 'http:' || url.protocol === 'ws:';
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (!secure && !(plain && loopback)) throw new Error('Enter a secure host address.');
  return `${secure ? 'https:' : 'http:'}//${url.host}`;
}
