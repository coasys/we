/**
 * The network around the frame in the browser tests, as real HTTP servers on local ports: the
 * site (the built `dist-e2e` with its `_headers` applied), the registry, and the page of an
 * embedding app on its own origin.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { parseHeaders } from '../headers.ts';

export const PORTS = { site: 4400, platform: 4401, app: 4410, stranger: 4411 };
export const SITE = `http://127.0.0.1:${PORTS.site}`;
export const APP_ORIGIN = `http://localhost:${PORTS.app}`;
export const STRANGER_ORIGIN = `http://localhost:${PORTS.stranger}`;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
};

function listen(port: number, handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

/** Serves `dist` the way Cloudflare Pages does: `/connect` is `connect/index.html`, and `_headers` rules apply. */
function siteListener(dist: string): http.RequestListener {
  const rules = parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8'));
  const matches = (rule: string, url: string) =>
    rule.endsWith('/*') ? url.startsWith(rule.slice(0, -1)) : rule === url;
  return (req, res) => {
    const url = new URL(req.url ?? '/', SITE).pathname;
    let file = path.join(dist, url);
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(dist, url, 'index.html');
    if (!existsSync(file)) return void res.writeHead(404).end();
    const type =
      { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }[
        path.extname(file)
      ] ?? 'application/octet-stream';
    const headers = Object.assign(
      { 'content-type': type },
      ...rules.filter((r) => matches(r.path, url.replace(/\/$/, '') || '/')).map((r) => r.headers),
    );
    res.writeHead(200, headers).end(readFileSync(file));
  };
}

/**
 * The embedding app's page: a frame on the site and a log of every message the page receives. The
 * page sends its request when the test says so (`sendRequest`).
 */
const embedder = `<!doctype html><title>app</title><iframe id="f" src="${SITE}/connect" width="400" height="500"></iframe>
<script>
  window.log = [];
  window.frameWindow = () => document.getElementById('f').contentWindow;
  addEventListener('message', (e) => window.log.push({ origin: e.origin, data: e.data }));
  window.sendRequest = () => window.frameWindow().postMessage({ type: 'connect', app: { appId: 'app1', name: 'Notes', description: 'Notes' },
    origin: location.origin, capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }], state: 'state-1', codeChallenge: 'pkce-challenge' }, '${SITE}');
  window.sendToFrame = (m) => window.frameWindow().postMessage(m, '${SITE}');
</script>`;

export interface World {
  close(): Promise<void>;
}

/** The registry's answer for the one app the embedder asks as: `app1`, listed for the app's origin only. */
const registry: http.RequestListener = (req, res) => {
  const headers = { 'content-type': 'application/json', ...CORS };
  if (req.method === 'OPTIONS') return void res.writeHead(204, CORS).end();
  if (req.url !== '/v1/connect/apps/app1') return void res.writeHead(404, headers).end('{}');
  res
    .writeHead(200, headers)
    .end(JSON.stringify({ appId: 'app1', name: 'Notes', origins: [APP_ORIGIN], firstParty: false }));
};

export async function startWorld(dist: string): Promise<World> {
  const servers = await Promise.all([
    listen(PORTS.site, siteListener(dist)),
    listen(PORTS.platform, registry),
    listen(PORTS.app, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
    listen(PORTS.stranger, (_req, res) => void res.writeHead(200, { 'content-type': 'text/html' }).end(embedder)),
  ]);
  return {
    close: () =>
      Promise.all(servers.map((s) => new Promise<void>((r) => (s.closeAllConnections(), s.close(() => r()))))).then(
        () => undefined,
      ),
  };
}
