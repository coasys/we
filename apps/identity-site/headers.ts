/**
 * The one source of the site's headers: the header set of every route, rendered as `dist/_headers`
 * (Cloudflare Pages) and as `dist/nginx-headers.conf` (nginx), so the policy is the same text on both.
 * Each route gets one rule with its whole set and no rule overlaps another: Pages adds the headers
 * of every rule that matches a path and cannot remove one, and an nginx `add_header` in a `location`
 * replaces every one from the levels above.
 *
 * `'wasm-unsafe-eval'` is in `script-src` of `/connect`, `/create`, `/restore`, `/link`, `/d` and
 * `/me`, the pages that run
 * `@coasys/identity-wasm`; no other page has it. `/connect` is a top-level page the app opens in a
 * popup: nothing may frame it, and its opener link is kept (`Cross-Origin-Opener-Policy: unsafe-none`).
 */

import { appLinkFiles, DONE, type NativeApp } from './appLinks.ts';

export interface SiteEndpoints {
  env: string;
  store: string;
  /** The origin of the identity services (the email check at `/api/vouch`). */
  identityServices: string;
  /** The origin of the captcha's page: the only page this site ever frames. */
  captchaPage: string;
  /** The phone's Coasys app, for the files that let it take `/email/done`. */
  nativeApp: NativeApp;
  /** Extra `connect-src` sources a local test build needs; empty in production and staging. */
  connectExtra: string[];
}

type Rule = {
  path: string;
  headers: Record<string, string>;
  /** A file with this one address, not a page with its spellings. */
  file?: true;
};

/** A JSON file. Its type is said, because the address of one has no ending to tell it by. */
const exact = ({ path, headers }: Rule): Rule => ({
  path,
  headers: { ...headers, 'Content-Type': 'application/json' },
  file: true,
});

/** Only `/d` scans a QR code; no other page may ask for the camera. */
const permissions = (camera: boolean) =>
  `camera=${camera ? '(self)' : '()'}, microphone=(), geolocation=(), clipboard-read=(), payment=(), usb=()`;

/** The pages with the email step, which frames the captcha: `/email`, `/create`, and in its place `/connect` and `/d`. */
const CHECKS_EMAIL = ['/email', '/create', '/connect', '/d'];

/** The page of an address that has none. */
const NOT_FOUND = '/404';

type Route = 'locked' | 'wasm' | 'connect' | 'asset';

function rule(path: string, e: SiteEndpoints, route: Route): Rule {
  const local = e.env === 'e2e';
  const connect =
    route === 'connect'
      ? ["'self'", e.store, e.identityServices, 'https:', 'wss:', ...e.connectExtra]
      : ["'self'", e.store, e.identityServices];
  const wasm = route === 'connect' || route === 'wasm';
  const csp = [
    "default-src 'none'",
    wasm ? "script-src 'self' 'wasm-unsafe-eval'" : "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    `frame-src ${CHECKS_EMAIL.includes(path) ? e.captchaPage : "'none'"}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
    // A local test build is served over http: the policy would upgrade its own fetches.
    ...(local ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
  const headers: Record<string, string> = {
    'Content-Security-Policy': csp,
    'Cross-Origin-Opener-Policy': route === 'connect' ? 'unsafe-none' : 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': permissions(path === '/d'),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': route === 'asset' ? 'public, max-age=31536000, immutable' : 'no-store',
  };
  headers['X-Frame-Options'] = 'DENY';
  if (route !== 'connect') headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
  if (!local) headers['Strict-Transport-Security'] = 'max-age=63072000; includeSubDomains; preload';
  return { path, headers };
}

/** Every rule of the site, in the order of the file. */
function headerRules(e: SiteEndpoints): Rule[] {
  return pageRules(e).flatMap((page) =>
    (page.file ? [page.path] : spellings(page.path)).map((path) => ({ ...page, path })),
  );
}

/**
 * Every address a host may serve a page at: `/d`, `/d/` and `/d/index.html`. A path that no rule matches would come with no
 * policy at all, on the page that unseals the key.
 */
function spellings(path: string): string[] {
  if (path.endsWith('*')) return [path];
  if (path === '/') return ['/', '/index.html'];
  // The one page that is a file and no folder.
  if (path === NOT_FOUND) return [path, `${path}/`, `${path}.html`];
  return [path, `${path}/`, `${path}/index.html`];
}

function pageRules(e: SiteEndpoints): Rule[] {
  return [
    rule('/', e, 'locked'),
    rule('/how-it-works', e, 'locked'),
    rule('/o', e, 'locked'),
    rule('/email', e, 'locked'),
    rule(DONE, e, 'locked'),
    rule('/connect', e, 'connect'),
    rule('/create', e, 'wasm'),
    rule('/restore', e, 'wasm'),
    rule('/link', e, 'wasm'),
    rule('/d', e, 'wasm'),
    rule('/me', e, 'wasm'),
    rule(NOT_FOUND, e, 'locked'),
    rule('/assets/*', e, 'asset'),
    exact(rule('/.well-known/identity-site-build.json', e, 'locked')),
    ...Object.keys(appLinkFiles(e.nativeApp).files).map((path) => exact(rule(path, e, 'locked'))),
  ];
}

/** The text of `_headers`. */
export function renderHeaders(e: SiteEndpoints): string {
  return headerRules(e)
    .map(
      ({ path, headers }) =>
        `${path}\n${Object.entries(headers)
          .map(([k, v]) => `  ${k}: ${v}`)
          .join('\n')}`,
    )
    .join('\n\n')
    .concat('\n');
}

/** An nginx double-quoted string: the characters nginx reads inside quotes are escaped. */
const quoted = (value: string): string => `"${value.replace(/[\\"$]/g, (c) => `\\${c}`)}"`;

/** The nginx `location` that serves a rule's path, and what it serves. */
function nginxLocation(path: string): { match: string; serve: string } {
  if (path.endsWith('/*')) return { match: `^~ ${path.slice(0, -1)}`, serve: '$uri' };
  if (path.startsWith(NOT_FOUND)) return { match: `= ${path}`, serve: `${NOT_FOUND}.html` };
  return { match: `= ${path}`, serve: `${path.replace(/\/(index\.html)?$/, '')}/index.html` };
}

/**
 * The text of `nginx-headers.conf`: one `location` per route with that route's whole header set as
 * `add_header … always` lines (so error pages carry them too), built from the same rules as `_headers`.
 * Include it in the `server` block that serves the build's directory as `root`.
 */
export function renderNginxHeaders(e: SiteEndpoints): string {
  return headerRules(e)
    .map(({ path, headers, file }) => {
      const { match, serve } = file ? { match: `= ${path}`, serve: path } : nginxLocation(path);
      // `add_header` would send a second type beside nginx's own.
      const lines = Object.entries(headers).map(([k, v]) =>
        k === 'Content-Type' ? `    types {}\n    default_type ${v};` : `    add_header ${k} ${quoted(v)} always;`,
      );
      return `location ${match} {\n    try_files ${serve} =404;\n${lines.join('\n')}\n}`;
    })
    .join('\n\n')
    .concat('\n');
}

/** Parses `_headers` text back to rules, for the checks that read the built file or a live site. */
export function parseHeaders(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (!line.startsWith(' ')) rules.push({ path: line.trim(), headers: {} });
    else {
      const at = line.indexOf(':');
      rules[rules.length - 1].headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return rules;
}
