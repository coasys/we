import type { PlatformTimers } from '../platform/port';

/** Credential-free connectivity probe. This browser's view is not an independent internet check. */
export interface HostingPublicEndpoint {
  https: string;
  wss: string;
  /**
   * `private` addresses (loopback, RFC1918, link-local, CGNAT, tailnet/local names, single-label
   * hosts) can be probed so a host can be tested on a private network, but they must never be
   * published to the public index. A browser cannot see that a public-looking name resolves to a
   * private address, so `public` is a statement about the name, not about where it points.
   */
  reach: 'private' | 'public';
}

function isPrivateIpv4(host: string): boolean {
  const parts = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)?.slice(1).map(Number);
  if (!parts) return false;
  const [a, b] = parts;
  return (
    a === 0 || // "this network", 0.0.0.0
    a >= 224 || // multicast and reserved: never a host on the internet
    a === 127 || // loopback
    a === 10 || // RFC1918
    (a === 172 && b >= 16 && b <= 31) || // RFC1918
    (a === 192 && b === 168) || // RFC1918
    (a === 169 && b === 254) || // link-local
    (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64.0.0/10
  );
}

function isPrivateIpv6(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '');
  if (!h.includes(':')) return false;
  if (h === '::1' || h === '::') return true; // loopback and unspecified
  const first = parseInt(h.split(':')[0] || '0', 16);
  if ((first >= 0xfc00 && first <= 0xfdff) || (first >= 0xfe80 && first <= 0xfebf)) return true; // ULA, link-local
  // IPv4-mapped ::ffff:a.b.c.d arrives hex-encoded, e.g. ::ffff:7f00:1.
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/i.exec(h);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return isPrivateIpv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return false;
}

const PRIVATE_NAME_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.ts.net'];

/** Loopback, RFC1918, link-local, CGNAT, private IPv6 and local-only names are `private`. */
function endpointReach(host: string): 'private' | 'public' {
  const name = host.toLowerCase().replace(/\.$/, '');
  if (name.includes(':')) return isPrivateIpv6(name) ? 'private' : 'public';
  if (name === 'localhost' || !name.includes('.') || PRIVATE_NAME_SUFFIXES.some((s) => name.endsWith(s)))
    return 'private';
  if (isPrivateIpv4(name)) return 'private';
  return 'public';
}

export function hostingPublicEndpoint(input: string): HostingPublicEndpoint {
  let url: URL;
  try {
    const address = input.trim();
    url = new URL(address.includes('://') ? address : `https://${address}`);
  } catch {
    throw new Error('Enter a public HTTPS or WSS URL, for example https://host.example:12001.');
  }
  if (!['https:', 'wss:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use HTTPS or WSS without credentials, query parameters or a fragment.');
  }
  const host = url.hostname.toLowerCase();
  // Match Ad4mClient: the executor lives at the origin; WS RPC lives at /api/v1/ws.
  if (!['', '/', '/api/v1/ws', '/api/v1/ws/'].includes(url.pathname)) {
    throw new Error('Use the executor origin or its /api/v1/ws endpoint, without a proxy path prefix.');
  }
  url.protocol = 'https:';
  url.pathname = '/';
  const https = url.origin;
  url.protocol = 'wss:';
  url.pathname = '/api/v1/ws';
  return { https, wss: url.toString(), reach: endpointReach(host) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export interface HostingProbeOptions {
  /** The platform's timers: a store reads no runtime clock of its own. */
  timers: PlatformTimers;
  fetch?: typeof globalThis.fetch;
  openSocket?: (url: string) => WebSocket;
  timeoutMs?: number;
}

/** No admin/index/user token is ever sent to the operator-entered endpoint. */
export async function verifyHostingReachability(input: string, options: HostingProbeOptions) {
  const { timers } = options;
  const endpoint = hostingPublicEndpoint(input);
  const timeoutMs = options.timeoutMs ?? 10000;
  const controller = new AbortController();
  const timer = timers.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetch ?? globalThis.fetch)(`${endpoint.https}/`, {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTPS answered ${response.status}.`);
    const info: unknown = await response.json();
    if (!isRecord(info) || info.name !== 'AD4M Executor' || info?.ws !== '/api/v1/ws') {
      throw new Error('HTTPS did not identify an AD4M executor. Check the proxy destination.');
    }
  } catch (error) {
    throw new Error(
      `HTTPS check failed. Check certificate, DNS, firewall and browser CORS access. ${error instanceof Error ? error.message : ''}`,
    );
  } finally {
    timers.clearTimeout(timer);
  }
  await new Promise<void>((resolve, reject) => {
    const socket = (options.openSocket ?? ((url) => new WebSocket(url)))(endpoint.wss);
    const timer = timers.setTimeout(
      () => finish(new Error('WSS check timed out. Enable WebSocket forwarding.')),
      timeoutMs,
    );
    let done = false;
    function finish(error?: Error) {
      if (done) return;
      done = true;
      timers.clearTimeout(timer);
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      socket.close();
      if (error) reject(error);
      else resolve();
    }
    socket.onopen = () => socket.send(JSON.stringify({ id: 'hosting-reachability', type: 'runtime.info', params: {} }));
    socket.onmessage = (event) => {
      try {
        const answer: unknown = JSON.parse(String(event.data));
        if (isRecord(answer) && answer.id === 'hosting-reachability' && ('result' in answer || 'error' in answer))
          finish();
      } catch {
        /* Ignore non-RPC frames; only a correlated RPC answer proves the route works. */
      }
    };
    socket.onerror = () => finish(new Error('WSS check failed. Check TLS and WebSocket forwarding.'));
    socket.onclose = () =>
      finish(new Error('WSS closed before an RPC answer. Check anonymous access and proxy settings.'));
  });
  return { ...endpoint, scope: 'this-browser' as const };
}
