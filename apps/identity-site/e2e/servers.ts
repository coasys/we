/**
 * The network around the Connect page in the browser tests, as real HTTP servers on local ports: the
 * site (the built `dist-e2e` with its `_headers` applied) and the page of an app on its own origin.
 * The app opens `/connect` as a popup; the list of apps that may connect is the build's, so no
 * registry runs.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { parseHeaders } from '../headers.ts';

export const PORTS = { site: 4400, app: 4410, stranger: 4411 };
export const SITE = `http://127.0.0.1:${PORTS.site}`;
export const APP_ORIGIN = `http://localhost:${PORTS.app}`;
export const STRANGER_ORIGIN = `http://localhost:${PORTS.stranger}`;

export function listen(port: number, handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

/** Serves `dist` the way Cloudflare Pages does: `/connect` is `connect/index.html`, and `_headers` rules apply. */
export function siteListener(dist: string): http.RequestListener {
  const rules = parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8'));
  const matches = (rule: string, url: string) =>
    rule.endsWith('/*') ? url.startsWith(rule.slice(0, -1)) : rule === url;
  return (req, res) => {
    const url = new URL(req.url ?? '/', SITE).pathname;
    let file = path.join(dist, url);
    if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(dist, url, 'index.html');
    if (!existsSync(file)) return void res.writeHead(404).end();
    const type =
      {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.svg': 'image/svg+xml',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.woff2': 'font/woff2',
        '.mp4': 'video/mp4',
        '.vtt': 'text/vtt',
        '.txt': 'text/plain; charset=utf-8',
      }[path.extname(file)] ?? 'application/octet-stream';
    const headers = Object.assign(
      { 'content-type': type },
      ...rules.filter((r) => matches(r.path, url.replace(/\/$/, '') || '/')).map((r) => r.headers),
    );
    res.writeHead(200, headers).end(readFileSync(file));
  };
}

/** An address that the email check says is used. */
export const USED_EMAIL = 'used@example.org';

/** The site, with the email check at `/api/vouch`: it takes any code, except for `USED_EMAIL`. */
export function siteWithVouch(dist: string): http.RequestListener {
  const site = siteListener(dist);
  return (req, res) => {
    if (!req.url?.startsWith('/api/vouch/')) return site(req, res);
    let text = '';
    req.on('data', (part) => (text += String(part)));
    req.on('end', () => {
      const { email } = JSON.parse(text) as { email: string };
      const [status, body] = req.url!.endsWith('/start')
        ? [202, {}]
        : email === USED_EMAIL
          ? [409, { error: 'already-vouched' }]
          : [200, { token: 'e2e' }];
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    });
  };
}

/**
 * The app's page: a button-less page that opens `/connect` in a popup when the test says so
 * (`openConnect`), logs every message it receives, and sends its request when the test says so
 * (`sendRequest`, whose argument replaces fields of it).
 */
export const embedder = `<!doctype html><title>app</title>
<script>
  window.log = [];
  addEventListener('message', (e) => window.log.push({ origin: e.origin, data: e.data }));
  window.openConnect = () => { window.popup = window.open('${SITE}/connect', 'coasys-connect', 'popup,width=420,height=560'); };
  window.sendRequest = (over = {}) => window.popup.postMessage({ type: 'connect', app: { appId: 'app1', name: 'Page-chosen name', description: 'A test app' },
    origin: location.origin, capabilities: [{ with: { domain: '*', pointers: ['*'] }, can: ['READ'] }], state: 'state-1',
    codeChallenge: 'pkce-challenge', host: 'http://127.0.0.1:4003', ...over }, '${SITE}');
</script>`;

export interface World {
  close(): Promise<void>;
}

export async function startWorld(dist: string): Promise<World> {
  const servers = await Promise.all([
    listen(PORTS.site, siteWithVouch(dist)),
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
