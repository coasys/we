import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { appLinkFiles, type NativeApp } from '../appLinks.ts';
import { endpoints } from '../config/endpoints.mjs';
import { parseHeaders, renderHeaders, renderNginxHeaders } from '../headers.ts';
import { checkLive, urlOf } from '../scripts/check-live.ts';

const STORE_KEY = 'did:key:z6MkBuildTestOnly';

function build(env: string): string {
  const out = mkdtempSync(path.join(tmpdir(), `identity-site-${env}-`));
  execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], {
    env: { ...process.env, COASYS_ENV: env, COASYS_STORE_KEY: STORE_KEY },
    stdio: 'pipe',
  });
  return out;
}

const filesUnder = (dir: string, base = dir): string[] =>
  readdirSync(dir).flatMap((n) =>
    statSync(path.join(dir, n)).isDirectory()
      ? filesUnder(path.join(dir, n), base)
      : [path.relative(base, path.join(dir, n))],
  );

const staging = endpoints('staging', STORE_KEY);
const production = endpoints('production', STORE_KEY);
const development = endpoints('development', STORE_KEY);
let stagingDist = '';
let productionDist = '';
let developmentDist = '';
let e2eDist = '';

beforeAll(() => {
  stagingDist = build('staging');
  productionDist = build('production');
  developmentDist = build('development');
  e2eDist = build('e2e');
}, 240_000);

const scriptsOf = (dist: string) =>
  filesUnder(dist)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(path.join(dist, f), 'utf8'))
    .join('\n');

/** The page a rule is for, whatever its spelling. */
const pageOf = (p: string) => p.replace(/\/(index\.html)?$/, '') || '/';
const rules = (dist: string) => parseHeaders(readFileSync(path.join(dist, '_headers'), 'utf8'));
const rule = (dist: string, p: string) => rules(dist).find((r) => r.path === p)!.headers;
const directive = (csp: string, name: string) =>
  csp
    .split('; ')
    .find((d) => d.startsWith(`${name} `))
    ?.slice(name.length + 1);

describe('dist/_headers', () => {
  it('has one rule for each spelling of each page, the assets and .well-known', () => {
    const pages = [
      '/how-it-works',
      '/o',
      '/email',
      '/email/done',
      '/connect',
      '/create',
      '/restore',
      '/link',
      '/d',
      '/me',
    ];
    expect(rules(stagingDist).map((r) => r.path)).toEqual([
      '/',
      '/index.html',
      ...pages.flatMap((page) => [page, `${page}/`, `${page}/index.html`]),
      '/404',
      '/404/',
      '/404.html',
      '/assets/*',
      '/.well-known/identity-site-build.json',
    ]);
  });

  it('lets nothing frame /connect: it runs top-level in a popup that keeps its opener', () => {
    for (const dist of [stagingDist, productionDist, developmentDist]) {
      const headers = rule(dist, '/connect');
      expect(directive(headers['Content-Security-Policy'], 'frame-ancestors')).toBe("'none'");
      expect(headers['X-Frame-Options']).toBe('DENY');
      // `same-origin` would cut `window.opener`, and the app would never hear the answer.
      expect(headers['Cross-Origin-Opener-Policy']).toBe('unsafe-none');
    }
  });

  it('forbids framing of every route', () => {
    for (const p of [
      '/',
      '/how-it-works',
      '/o',
      '/email',
      '/create',
      '/restore',
      '/link',
      '/d',
      '/me',
      '/assets/*',
      '/email/done',
      '/.well-known/identity-site-build.json',
    ]) {
      const headers = rule(stagingDist, p);
      expect(directive(headers['Content-Security-Policy'], 'frame-ancestors'), p).toBe("'none'");
      expect(headers['X-Frame-Options'], p).toBe('DENY');
      expect(headers['Cross-Origin-Opener-Policy'], p).toBe('same-origin');
      expect(headers['Cross-Origin-Embedder-Policy'], p).toBe('require-corp');
    }
  });

  it('gives wasm to the pages that run it and to no other', () => {
    const withWasm = ['/connect', '/create', '/restore', '/link', '/d', '/me'];
    for (const { path, headers } of rules(productionDist)) {
      const p = pageOf(path);
      expect(directive(headers['Content-Security-Policy'], 'script-src'), p).toBe(
        withWasm.includes(p) ? "'self' 'wasm-unsafe-eval'" : "'self'",
      );
    }
  });

  it('lets only the scan page ask for the camera', () => {
    for (const { path, headers } of rules(productionDist)) {
      const p = pageOf(path);
      expect(headers['Permissions-Policy'], p).toContain(p === '/d' ? 'camera=(self)' : 'camera=()');
    }
  });

  it('gives media to no route', () => {
    for (const { path, headers } of rules(productionDist))
      expect(directive(headers['Content-Security-Policy'], 'media-src'), path).toBeUndefined();
  });

  it('frames the captcha’s own origin where a person checks an email address, and nothing anywhere else', () => {
    for (const [dist, page] of [
      [productionDist, 'https://check.coasys.id'],
      [stagingDist, 'https://staging-check.coasys.id'],
    ]) {
      for (const { path, headers } of rules(dist)) {
        const p = pageOf(path);
        const csp = headers['Content-Security-Policy'];
        expect(directive(csp, 'frame-src'), p).toBe(
          ['/email', '/create', '/connect', '/d'].includes(p) ? page : "'none'",
        );
        expect(directive(csp, 'script-src'), p).not.toContain('check.coasys.id');
        expect(directive(csp, 'connect-src'), p).not.toContain('check.coasys.id');
      }
    }
  });

  it('sends no referrer, no sniffing and HSTS on every route', () => {
    for (const { path, headers } of rules(productionDist)) {
      const p = pageOf(path);
      expect(headers['Referrer-Policy'], p).toBe('no-referrer');
      expect(headers['X-Content-Type-Options'], p).toBe('nosniff');
      expect(headers['Strict-Transport-Security'], p).toContain('max-age=');
      expect(headers['Permissions-Policy'], p).toContain('microphone=()');
    }
  });

  it('keeps pages out of every cache and fingerprinted assets in it', () => {
    expect(rule(stagingDist, '/connect')['Cache-Control']).toBe('no-store');
    expect(rule(stagingDist, '/assets/*')['Cache-Control']).toContain('immutable');
  });

  it('has a policy with no inline code, no eval and no third party', () => {
    for (const { path, headers } of rules(productionDist)) {
      const p = pageOf(path);
      const csp = headers['Content-Security-Policy'];
      expect(csp, p).toContain("default-src 'none'");
      expect(directive(csp, 'style-src'), p).toBe("'self'");
      expect(csp, p).not.toMatch(/unsafe-inline|(?<!wasm-)unsafe-eval|\*/);
      expect(directive(csp, 'require-trusted-types-for'), p).toBe("'script'");
      expect(directive(csp, 'form-action'), p).toBe("'none'");
      expect(directive(csp, 'base-uri'), p).toBe("'none'");
      expect(csp, p).toContain('upgrade-insecure-requests');
    }
  });

  it('allows the store and the identity services, and no other host, in connect-src of the other routes', () => {
    expect(directive(rule(productionDist, '/create')['Content-Security-Policy'], 'connect-src')).toBe(
      `'self' ${production.store} ${production.identityServices}`,
    );
    expect(production.identityServices).toBe('https://coasys.id');
    expect(production.store).toBe('https://store.coasys.id');
    expect(staging.store).toBe('https://store-staging.coasys.app');
    expect(development.store).toBe('https://store-dev.coasys.app');
    expect(development.authDomain).toBe('https://dev.coasys.id');
    expect(development.identityServices).toBe('https://dev.coasys.id');
  });

  it('lets /connect reach any executor over https and wss, and no other route', () => {
    expect(directive(rule(productionDist, '/connect')['Content-Security-Policy'], 'connect-src')).toMatch(
      / https: wss:/,
    );
    expect(directive(rule(productionDist, '/o')['Content-Security-Policy'], 'connect-src')).not.toMatch(/ https:( |$)/);
  });
});

/** The `location` blocks of nginx-headers.conf as `{ match, headers }`, the quoted values unescaped. */
function parseNginx(text: string) {
  return [...text.matchAll(/^location (.+?) \{\n([\s\S]*?)\n\}$/gm)].map(([, match, body]) => ({
    match,
    tryFiles: /try_files (.+?) =404;/.exec(body)?.[1],
    headers: Object.fromEntries([
      ...[...body.matchAll(/add_header (\S+) "((?:[^"\\]|\\.)*)" always;/g)].map(([, k, v]) => [
        k,
        v.replace(/\\(.)/g, '$1'),
      ]),
      ...[...body.matchAll(/default_type (\S+);/g)].map(([, type]) => ['Content-Type', type]),
    ]),
  }));
}

describe('dist/nginx-headers.conf', () => {
  it.each(['staging', 'production', 'development'])('carries the headers of _headers, rule for rule (%s)', (env) => {
    const dist = { staging: stagingDist, production: productionDist, development: developmentDist }[env]!;
    const locations = parseNginx(readFileSync(path.join(dist, 'nginx-headers.conf'), 'utf8'));
    const expected = rules(dist);
    expect(locations).toHaveLength(expected.length);
    locations.forEach((location, i) => {
      expect(location.headers, expected[i].path).toEqual(expected[i].headers);
    });
  });

  it('serves each spelling of a page from its own folder and each prefix from the file it names', () => {
    const locations = parseNginx(readFileSync(path.join(stagingDist, 'nginx-headers.conf'), 'utf8'));
    const served = Object.fromEntries(locations.map(({ match, tryFiles }) => [match, tryFiles]));
    expect(served['= /']).toBe('/index.html');
    expect(served['= /index.html']).toBe('/index.html');
    for (const spelling of ['/me', '/me/', '/me/index.html']) expect(served[`= ${spelling}`]).toBe('/me/index.html');
    for (const spelling of ['/404', '/404/', '/404.html']) expect(served[`= ${spelling}`]).toBe('/404.html');
    expect(served['^~ /assets/']).toBe('$uri');
    expect(locations).toHaveLength(rules(stagingDist).length);
  });

  it('has the same policy text as the Pages file, for the whole policy of each page', () => {
    const csp = parseNginx(readFileSync(path.join(productionDist, 'nginx-headers.conf'), 'utf8')).find(
      (l) => l.match === '= /connect/',
    )!.headers['Content-Security-Policy'];
    expect(csp).toBe(rule(productionDist, '/connect')['Content-Security-Policy']);
    expect(csp).toContain("frame-ancestors 'none'");
  });
});

/** Made up for these tests: no config has values like them. */
const PRINT = Array(32).fill('AB').join(':');
const APP: NativeApp = {
  name: 'App',
  ids: ['org.test.one', 'org.test.two'],
  androidCertificates: {},
  appleTeamId: null,
};

describe('the files that let a phone’s app take /email/done', () => {
  it('are left out, with the reason, while a value is missing', () => {
    expect(appLinkFiles(APP)).toEqual({
      files: {},
      missing: [
        '/.well-known/assetlinks.json: no Android certificate fingerprint for org.test.one',
        '/.well-known/assetlinks.json: no Android certificate fingerprint for org.test.two',
        '/.well-known/apple-app-site-association: no Apple Team ID',
      ],
    });
  });

  it('name each app that has its value, and this one address', () => {
    const { files, missing } = appLinkFiles({
      ...APP,
      androidCertificates: { 'org.test.one': [PRINT] },
      appleTeamId: 'TESTTEAM00',
    });
    expect(missing).toEqual(['/.well-known/assetlinks.json: no Android certificate fingerprint for org.test.two']);
    expect(JSON.parse(files['/.well-known/assetlinks.json'])).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: 'org.test.one', sha256_cert_fingerprints: [PRINT] },
      },
    ]);
    expect(JSON.parse(files['/.well-known/apple-app-site-association'])).toEqual({
      applinks: {
        details: [
          { appIDs: ['TESTTEAM00.org.test.one', 'TESTTEAM00.org.test.two'], components: [{ '/': '/email/done' }] },
        ],
      },
    });
  });

  it('stop the build at a value that cannot be right', () => {
    const values: Partial<NativeApp>[] = [
      { appleTeamId: 'team' },
      { androidCertificates: { 'org.test.one': [PRINT.toLowerCase()] } },
      { androidCertificates: { 'org.test.one': ['AB:CD'] } },
      { androidCertificates: { 'org.other': [PRINT] } },
    ];
    for (const wrong of values)
      expect(() => appLinkFiles({ ...APP, ...wrong }), JSON.stringify(wrong)).toThrow(/nativeApp/);
  });

  it('are served as JSON, each at its one address, on both hosts', () => {
    const e = {
      ...endpoints('staging', STORE_KEY),
      nativeApp: { ...APP, androidCertificates: { 'org.test.one': [PRINT] }, appleTeamId: 'TESTTEAM00' },
    };
    const served = parseHeaders(renderHeaders(e));
    const nginx = parseNginx(renderNginxHeaders(e));
    for (const address of ['/.well-known/assetlinks.json', '/.well-known/apple-app-site-association']) {
      const { headers } = served.find((r) => r.path === address)!;
      expect(headers['Content-Type']).toBe('application/json');
      const location = nginx.find((l) => l.match === `= ${address}`)!;
      expect(location.tryFiles).toBe(address);
      expect(location.headers).toEqual(headers);
    }
    // A build without the values has no rule for them either.
    expect(rules(stagingDist).some((r) => /assetlinks|apple-app/.test(r.path))).toBe(false);
  });
});

describe('the built site', () => {
  it('lists the connecting apps in the bundle and names no platform API', () => {
    const scripts = filesUnder(stagingDist).filter((f) => f.endsWith('.js'));
    const text = scripts.map((f) => readFileSync(path.join(stagingDist, f), 'utf8')).join('\n');
    expect(text).toContain('https://staging.coasys.app');
    expect(text).not.toMatch(/api\.coasys\.app|api-staging\.coasys\.app/);
  });

  it('has the show-everything-on-any-device switch in development and e2e builds only', () => {
    // The switch's name (`ANY_DEVICE` in src/device.ts) is the one string every test of it uses.
    const name = 'coasys-any-device';
    expect(scriptsOf(developmentDist)).toContain(name);
    expect(scriptsOf(e2eDist)).toContain(name);
    expect(scriptsOf(stagingDist)).not.toContain(name);
    expect(scriptsOf(productionDist)).not.toContain(name);
  });

  it('has the pages', () => {
    const files = filesUnder(stagingDist);
    expect(files).toEqual(
      expect.arrayContaining([
        'index.html',
        '404.html',
        'how-it-works/index.html',
        'connect/index.html',
        'create/index.html',
        'restore/index.html',
        'email/index.html',
        'email/done/index.html',
        'link/index.html',
        'd/index.html',
        'me/index.html',
        'o/index.html',
        '_headers',
        'nginx-headers.conf',
        '.well-known/identity-site-build.json',
      ]),
    );
  });

  it('gives /email no way to a key: none of its scripts opens a database or runs the core', () => {
    const seen = new Set<string>();
    const follow = (file: string): string => {
      if (seen.has(file)) return '';
      seen.add(file);
      const text = readFileSync(path.join(stagingDist, file), 'utf8');
      const next = [...text.matchAll(/["'](?:\.\/|\/assets\/)([\w.-]+\.js)["']/g)].map(([, name]) => `assets/${name}`);
      return text + next.map(follow).join('');
    };
    expect(follow('email/done/index.html')).not.toMatch(/indexedDB|localStorage|sessionStorage|fetch\(|\.wasm/);
    seen.clear();
    const all = follow('email/index.html');
    expect(seen.size).toBeGreaterThan(1);
    expect(all).toContain('email/verify');
    expect(all).not.toMatch(/indexedDB|localStorage|sessionStorage|\.wasm/);
  });

  it('has no inline script, style or handler, and an integrity hash that matches each file', () => {
    for (const file of filesUnder(stagingDist).filter((f) => f.endsWith('.html'))) {
      const html = readFileSync(path.join(stagingDist, file), 'utf8');
      expect(html, file).not.toMatch(/<style|\son[a-z]+=|style=|<script(?![^>]*\ssrc=)/);
      for (const tag of html.match(/<(?:script|link)\b[^>]*>/g) ?? []) {
        // Integrity covers scripts and stylesheets; a browser ignores it on an icon or a font.
        const href = /(?:src|href)="(\/[^"]+)"/.exec(tag)?.[1];
        if (!href || /rel="(icon|apple-touch-icon|preload)"/.test(tag)) continue;
        const sri = /integrity="sha384-([^"]+)"/.exec(tag)?.[1];
        expect(sri, `${file} ${href}`).toBe(
          createHash('sha384')
            .update(readFileSync(path.join(stagingDist, href)))
            .digest('base64'),
        );
      }
    }
  });

  it('gives every page the same head and the same logo, with no part left to fill in', () => {
    const marks = new Set<string>();
    for (const file of filesUnder(stagingDist).filter((f) => f.endsWith('.html'))) {
      const html = readFileSync(path.join(stagingDist, file), 'utf8');
      expect(html, file).not.toContain('<!-- site:');
      expect(html, file).toMatch(/<link rel="icon"[^>]*href="\/assets\/icon-/);
      expect(html.match(/name="theme-color"/g), file).toHaveLength(2);
      marks.add(/class="logo"[^>]*>(<svg.*?<\/svg>)/s.exec(html)![1]);
    }
    expect(marks.size).toBe(1);
  });

  it('names no origin of a third party', () => {
    // Two sites a person can follow a link to; nothing is loaded from them (checked below).
    const linked = ['https://github.com', 'https://coasys.org'];
    const allowed = [
      staging.store,
      staging.identityServices,
      staging.captchaPage,
      ...Object.keys(staging.apps),
      'http://www.w3.org',
      ...linked,
    ];
    for (const file of filesUnder(stagingDist).filter((f) => /\.(js|css|html)$/.test(f))) {
      for (const url of readFileSync(path.join(stagingDist, file), 'utf8').match(/https?:\/\/[a-z0-9.-]+/gi) ?? []) {
        expect(
          allowed.some((a) => a.startsWith(url) || url.startsWith(a)),
          `${file}: ${url}`,
        ).toBe(true);
      }
    }
  });

  it('loads every file of a page from the site itself', () => {
    for (const file of filesUnder(stagingDist).filter((f) => f.endsWith('.html'))) {
      const html = readFileSync(path.join(stagingDist, file), 'utf8');
      for (const [tag, address] of html.matchAll(/<(?!a\b)[a-z]+\b[^>]*?\s(?:src|href|poster)="([^"]+)"[^>]*>/g)) {
        // `#name` is a drawing in the page itself.
        expect(address, `${file}: ${tag}`).toMatch(/^(#|\/(?!\/))/);
      }
    }
  });

  it('keeps the visitor pages readable without a script, and the licence link on a real file', () => {
    for (const file of ['index.html', 'how-it-works/index.html']) {
      const html = readFileSync(path.join(stagingDist, file), 'utf8');
      // Who hosts the list is the beta; what comes later is said as not built.
      expect(html, file).toMatch(/>Beta<\/span>\s*Coasys hosts it\./);
      expect(html, file).toMatch(/>Later<\/span>\s*Holochain\.\s*<small>Not built yet\.<\/small>/);
      expect(html, file).not.toMatch(/likely|peer-to-peer|Mira/i);
      expect(html, file).toMatch(/<a class="by" href="https:\/\/coasys\.org">Built by Coasys<\/a>/);
      const links = [...html.matchAll(/<a\b[^>]*\sdata-file\b[^>]*>/g)].map(([tag]) => /href="([^"]+)"/.exec(tag)![1]);
      expect(links, file).toHaveLength(1);
      for (const link of links) expect(filesUnder(stagingDist), link).toContain(link.slice(1));
      expect(html, file).toMatch(/og:image" content="https:\/\/staging\.coasys\.id\/assets\/share-[^"]+\.jpg"/);
    }
  });

  it('keeps a visitor page light: HTML, script, style and font under 200 kB, and no film', () => {
    const size = (f: string) => statSync(path.join(stagingDist, f)).size;
    for (const file of ['index.html', 'how-it-works/index.html']) {
      const html = readFileSync(path.join(stagingDist, file), 'utf8');
      const loaded = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="\/([^"]+\.(?:js|css|woff2))"/g)].map(
        (m) => m[1],
      );
      expect(loaded.length, file).toBeGreaterThan(2);
      const scripts = loaded.filter((f) => f.endsWith('.js'));
      const imported = scripts.flatMap((f) =>
        [...readFileSync(path.join(stagingDist, f), 'utf8').matchAll(/from\s*["'`]\.\/([^"'`]+)/g)].map(
          (m) => `assets/${m[1]}`,
        ),
      );
      const total = [file, ...new Set([...loaded, ...imported])].reduce((sum, f) => sum + size(f), 0);
      expect(total, file).toBeLessThan(200_000);
    }
    expect(filesUnder(stagingDist).filter((f) => f.endsWith('.mp4'))).toEqual([]);
  });

  it('writes a manifest with the commit, both package versions and the hash of each file', () => {
    const manifest = JSON.parse(readFileSync(path.join(stagingDist, '.well-known/identity-site-build.json'), 'utf8'));
    expect(manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    const version = (pkg: string) =>
      JSON.parse(readFileSync(path.resolve('node_modules', pkg, 'package.json'), 'utf8')).version;
    expect(manifest.connect).toBe(version('@coasys/connect'));
    expect(manifest.identityWasm).toBe(version('@coasys/identity-wasm'));
    const listed = Object.keys(manifest.files).sort();
    expect(listed).toEqual(
      filesUnder(stagingDist)
        .filter((f) => f !== '.well-known/identity-site-build.json')
        .sort(),
    );
    for (const [file, hash] of Object.entries(manifest.files)) {
      expect(
        createHash('sha256')
          .update(readFileSync(path.join(stagingDist, file)))
          .digest('hex'),
        file,
      ).toBe(hash);
    }
  });

  it('builds the same files twice', () => {
    const again = build('staging');
    const hashes = (dir: string) =>
      Object.fromEntries(
        filesUnder(dir).map((f) => [
          f,
          createHash('sha256')
            .update(readFileSync(path.join(dir, f)))
            .digest('hex'),
        ]),
      );
    expect(hashes(again)).toEqual(hashes(stagingDist));
  }, 60_000);
});

describe('the live check of the deploy', () => {
  // A fake of the site that serves the build with its `_headers`, the way Pages does.
  const serve =
    (dist: string, tamper?: string) =>
    async (url: string): Promise<Response> => {
      const { pathname } = new URL(url);
      const rule = rules(dist).find(
        (r) => r.path === pathname || (r.path.endsWith('/*') && pathname.startsWith(r.path.slice(0, -1))),
      );
      const file = filesUnder(dist).find((f) => urlOf(f) === pathname);
      // Pages sends the other spellings of a page to the one it serves, with the headers of the spelling.
      if (!file && rule) return new Response(null, { status: 308, headers: rule.headers });
      if (!file) return new Response('', { status: 404 });
      const body = readFileSync(path.join(dist, file));
      return new Response(file === tamper ? Buffer.concat([body, Buffer.from(' ')]) : body, { headers: rule?.headers });
    };

  it('finds no difference in the site that is the build', async () => {
    expect(await checkLive(stagingDist, 'https://site.test', serve(stagingDist))).toEqual([]);
  });

  it('names a page that comes without a policy at an address nobody listed', async () => {
    const fallback = async (url: string) =>
      url.endsWith('/no-such-page') ? new Response('home') : serve(stagingDist)(url);
    expect(await checkLive(stagingDist, 'https://site.test', fallback)).toEqual([
      '/no-such-page: answered with a page',
    ]);
  });

  it('names a file whose bytes differ and a route that lost a header', async () => {
    expect(await checkLive(stagingDist, 'https://site.test', serve(stagingDist, 'connect/index.html'))).toEqual([
      '/connect/: hash differs',
    ]);
    const lost = async (url: string) => {
      const response = await serve(stagingDist)(url);
      const headers = new Headers(response.headers);
      if (new URL(url).pathname === '/o/') headers.delete('Content-Security-Policy');
      return new Response(await response.arrayBuffer(), { status: response.status, headers });
    };
    const problems = await checkLive(stagingDist, 'https://site.test', lost);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/^\/o\/: header Content-Security-Policy is "null"/);
  });
});

describe('the source', () => {
  it('writes no markup from data and runs no string as code', () => {
    const sources = filesUnder('src').filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    for (const file of sources) {
      expect(readFileSync(path.join('src', file), 'utf8'), file).not.toMatch(
        /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function\(/,
      );
    }
  });
});

describe('endpoints', () => {
  it('refuses an unknown environment and a missing store key', () => {
    expect(() => endpoints('prod', STORE_KEY)).toThrow(/COASYS_ENV/);
    expect(() => endpoints('staging', undefined)).toThrow(/COASYS_STORE_KEY/);
  });

  it('names the phone’s app of each environment, and no value that nobody gave', () => {
    const app = (env: string) => endpoints(env, STORE_KEY).nativeApp;
    expect(app('production').ids).toEqual(['org.coasys.app']);
    expect(app('staging').ids).toEqual(['org.coasys.app.staging']);
    expect(app('development').ids).toEqual(['org.coasys.app.dev', 'org.coasys.app.dev.debug']);
  });
});
