import type { PlatformTimers } from '../platform/port';

/** Credential-free connectivity probe. This browser's view is not an independent internet check. */
export interface HostingPublicEndpoint {
  https: string;
  wss: string;
}

export function hostingPublicEndpoint(input: string): HostingPublicEndpoint {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error('Enter a public HTTPS or WSS URL, for example https://host.example:12001.');
  }
  if (!['https:', 'wss:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Use HTTPS or WSS without credentials, query parameters or a fragment.');
  }
  const host = url.hostname.toLowerCase();
  const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host)?.slice(1).map(Number);
  if (
    !host.includes('.') ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes(':') ||
    (ipv4 &&
      (ipv4[0] === 0 ||
        ipv4[0] === 10 ||
        ipv4[0] === 127 ||
        ipv4[0] >= 224 ||
        (ipv4[0] === 169 && ipv4[1] === 254) ||
        (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31) ||
        (ipv4[0] === 192 && ipv4[1] === 168) ||
        (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)))
  ) {
    throw new Error('Use a public DNS name or public IPv4 address, not a local/private address.');
  }
  // Match Ad4mClient: the executor lives at the origin; WS RPC lives at /api/v1/ws.
  if (!['', '/', '/api/v1/ws', '/api/v1/ws/'].includes(url.pathname)) {
    throw new Error('Use the executor origin or its /api/v1/ws endpoint, without a proxy path prefix.');
  }
  url.protocol = 'https:';
  url.pathname = '/';
  const https = url.origin;
  url.protocol = 'wss:';
  url.pathname = '/api/v1/ws';
  return { https, wss: url.toString() };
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
