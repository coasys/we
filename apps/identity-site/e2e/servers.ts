/**
 * The network around the Connect page in the browser tests, as real HTTP servers on local ports: the
 * site (the built `dist-e2e` with its `_headers` applied) and the page of an app on its own origin.
 * The app opens `/connect` as a popup; the list of apps that may connect is the build's, so no
 * registry runs.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { parseHeaders } from '../headers.ts';

export const PORTS = { site: 4400, app: 4410, stranger: 4411, captcha: 4412, native: 4413 };
export const SITE = `http://127.0.0.1:${PORTS.site}`;
export const APP_ORIGIN = `http://localhost:${PORTS.app}`;
export const STRANGER_ORIGIN = `http://localhost:${PORTS.stranger}`;

export function listen(port: number, handler: http.RequestListener): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

/**
 * Serves `dist` the way Cloudflare Pages does (seen in its emulator): `connect/index.html` is at `/connect/`, the other
 * spellings lead there, a rule of `_headers` applies to its exact path only, and another address is a 404.
 */
export function siteListener(dist: string): http.RequestListener {
  const rules = parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8'));
  const matches = (rule: string, url: string) =>
    rule.endsWith('/*') ? url.startsWith(rule.slice(0, -1)) : rule === url;
  return (req, res) => {
    const { pathname: url, search } = new URL(req.url ?? '/', SITE);
    const own = Object.assign({}, ...rules.filter((r) => matches(r.path, url)).map((r) => r.headers)) as object;
    const page = url.replace(/\/(index\.html)?$/, '');
    if (url !== `${page}/` && existsSync(path.join(dist, page, 'index.html'))) {
      return void res.writeHead(308, { ...own, location: `${page}/${search}` }).end();
    }
    const file = path.join(dist, url.endsWith('/') ? `${url}index.html` : url);
    if (!existsSync(file) || statSync(file).isDirectory()) {
      return void res.writeHead(404, { 'content-type': 'text/html' }).end(readFileSync(path.join(dist, '404.html')));
    }
    const type =
      {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.wasm': 'application/wasm',
        '.svg': 'image/svg+xml',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.woff2': 'font/woff2',
        '.mp4': 'video/mp4',
        '.vtt': 'text/vtt',
        '.txt': 'text/plain; charset=utf-8',
      }[path.extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, { 'content-type': type, ...own }).end(readFileSync(file));
  };
}

/** An address that the email check says is used. */
export const USED_EMAIL = 'used@example.org';

/** How the captcha's page behaves: `blocked` is a page that never answers. */
export const captcha: { mode: 'token' | 'interactive' | 'blocked' } = { mode: 'token' };
/** The tokens it gave and nobody used, with what each was made for. */
const tokens = new Map<string, string>();

/** The widget page of the identity services on its own origin, after the contract, with a button for a captcha. */
const captchaPage = `<!doctype html><title>captcha</title><style>:root{color-scheme:light dark}body{margin:0;font:14px system-ui}button{font:inherit;height:40px}</style>
<button hidden>I am human (test)</button><p>Test captcha</p><script>
  const button = document.querySelector('button');
  addEventListener('message', ({ data, origin, source }) => {
    if (source !== parent || origin !== '${SITE}' || data.source !== 'coasys-captcha' || data.type !== 'init') return;
    const post = (type, more) => parent.postMessage({ source: 'coasys-captcha', v: 1, type, binding: data.binding, ...more }, origin);
    const solve = async () => post('token', { token: await (await fetch('/token?' + data.binding)).text() });
    post('ready');
    if (document.title === 'token') return void solve();
    post('interactive');
    button.hidden = false;
    button.onclick = solve;
  });
</script>`;

const captchaListener: http.RequestListener = (req, res) => {
  if (captcha.mode === 'blocked') return void req.socket.destroy();
  const url = new URL(req.url ?? '/', 'http://captcha');
  if (url.pathname === '/token') {
    const token = randomUUID();
    tokens.set(token, url.search.slice(1));
    return void res.writeHead(200, { 'content-type': 'text/plain' }).end(token);
  }
  res
    .writeHead(200, {
      'content-type': 'text/html',
      'content-security-policy': `frame-ancestors ${SITE}`,
      'cross-origin-embedder-policy': 'require-corp',
      'cross-origin-resource-policy': 'cross-origin',
    })
    .end(captchaPage.replace('<title>captcha', `<title>${captcha.mode}`));
};
export const startCaptcha = (): Promise<http.Server> => listen(PORTS.captcha, captchaListener);

/** Spends a token as the identity services do: once, and only for the DID and the nonce it was made with. */
function spend(did: string, answer?: { token: string; nonce: string }): string | undefined {
  if (!answer) return 'captcha-required';
  const made = tokens.get(answer.token);
  tokens.delete(answer.token);
  const binding = createHash('sha256').update(`coasys:captcha:v1\n${answer.nonce}\n${did}`).digest('base64url');
  return made === binding ? undefined : 'captcha-invalid';
}

/** The site, with the email check at `/api/vouch`: a mail takes a captcha, and any code is right, except for `USED_EMAIL`. */
export function siteWithVouch(dist: string): http.RequestListener {
  const site = siteListener(dist);
  return (req, res) => {
    if (!req.url?.startsWith('/api/vouch/')) return site(req, res);
    let text = '';
    req.on('data', (part) => (text += String(part)));
    req.on('end', () => {
      const { email, did, captcha } = JSON.parse(text) as {
        email: string;
        did: string;
        captcha?: { token: string; nonce: string };
      };
      const refused = req.url!.endsWith('/start') ? spend(did, captcha) : undefined;
      const [status, body] = refused
        ? [refused === 'captcha-required' ? 400 : 403, { error: refused }]
        : req.url!.endsWith('/start')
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
    startCaptcha(),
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
