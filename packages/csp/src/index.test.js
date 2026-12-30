import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy, seedSources, SKYBOX_TEXTURES, webHeadersFile } from './index.js';

/** One directive's sources, as a list — so a substring of one source cannot pass for another. */
function sources(policy, name) {
  const directive = policy.split('; ').find((d) => d.startsWith(`${name} `));
  if (!directive) throw new Error(`no ${name} in: ${policy}`);
  return directive.split(' ').slice(1);
}

const production = buildContentSecurityPolicy({ host: 'electron', dev: false });
const development = buildContentSecurityPolicy({ host: 'electron', dev: true });

describe('the content security policy', () => {
  it('refuses to let WE be framed by anybody, except where a meta tag cannot say so', () => {
    expect(production).toContain("frame-ancestors 'none'");
    // A meta tag ignores frame-ancestors and the browser warns; the Pages header carries it instead.
    expect(buildContentSecurityPolicy({ host: 'web', meta: true })).not.toContain('frame-ancestors');
  });

  it('does not permit eval or inline script in a shipped build', () => {
    // As a list rather than a substring: `'wasm-unsafe-eval'` contains "unsafe-eval".
    expect(sources(production, 'script-src')).not.toContain("'unsafe-eval'");
    expect(sources(production, 'script-src')).not.toContain("'unsafe-inline'");
    expect(sources(development, 'script-src')).toContain("'unsafe-eval'");
  });

  it('permits WebAssembly, which Cesium needs to load at all', () => {
    // script-src governs WASM compilation too, so without this every Cesium module that ships a
    // .wasm throws on import — and a rejected chunk import takes app boot down with it.
    expect(sources(production, 'script-src')).toContain("'wasm-unsafe-eval'");
  });

  it('permits blob: script and workers, which the transcribe AudioWorklet and Cesium need', () => {
    expect(sources(production, 'script-src')).toContain('blob:');
    expect(sources(production, 'worker-src')).toContain('blob:');
  });

  it('permits inline style, which is how every design-system prop resolves', () => {
    expect(sources(production, 'style-src')).toContain("'unsafe-inline'");
  });

  it('needs no font CDN, because the webfaces are vendored', () => {
    // The first policy blocked Google Fonts, where DM Sans came from, and the whole interface fell
    // back to sans-serif. The fix was to vendor the faces, which also makes the app work offline.
    expect(sources(production, 'font-src')).toEqual(["'self'", 'data:']);
  });

  it('lets no third-party host run script, style or workers in the app', () => {
    // Cesium's workers, wasm and widget CSS came from jsDelivr until the globe served them from the
    // app's own origin. Script from anywhere but 'self' would be a host that can run code in WE.
    for (const host of ['electron', 'tauri', 'web']) {
      const policy = buildContentSecurityPolicy({ host });
      for (const name of ['script-src', 'worker-src', 'style-src']) {
        expect(
          sources(policy, name).filter((source) => /^https?:\/\//.test(source)),
          `${host} ${name}`,
        ).toEqual([]);
      }
    }
  });

  it("draws the globe's surface and sky, and the sky only from its pinned folder", () => {
    const images = sources(production, 'img-src');
    expect(images).toContain('https://gibs.earthdata.nasa.gov');
    expect(images).toContain(SKYBOX_TEXTURES);
    // Not the whole CDN: its public per-file statistics would let a template read back a path it built.
    expect(images).not.toContain('https://cdn.jsdelivr.net');
    expect(SKYBOX_TEXTURES.endsWith('/')).toBe(true);
  });

  it('draws the imagery each commercial provider the globe offers serves, and only over https', () => {
    // Without these a provider somebody chose and keyed draws nothing, with only a CSP line in the
    // console to say why. Bing alone also needs http, for the reason given beside its entry.
    const images = sources(production, 'img-src');
    expect(images).toEqual(
      expect.arrayContaining([
        'https://*.tiles.virtualearth.net',
        'https://ibasemaps-api.arcgis.com',
        'https://*.tiles.mapbox.com',
      ]),
    );
    expect(images.filter((source) => source.startsWith('http://'))).toEqual(['http://*.tiles.virtualearth.net']);
  });

  it('lets the app reach its executor wherever it is, and nothing else in cleartext', () => {
    const connect = sources(production, 'connect-src');
    expect(connect).toEqual(expect.arrayContaining(['https:', 'wss:', 'http://localhost:*', 'ws://localhost:*']));
    // Cleartext only to loopback and Bing's tiles, never in general.
    expect(connect).not.toContain('http:');
    expect(connect).not.toContain('ws:');
    // A custom-element library fetches its own icons as data URIs, which reach no server.
    expect(connect).toContain('data:');
  });

  it('shuts the doors nothing here needs', () => {
    expect(production).toContain("object-src 'none'");
    expect(production).toContain("base-uri 'self'");
    expect(production).toContain("form-action 'self'");
  });
});

describe('where a template could send data', () => {
  /*
    The reason the policy names sources. Data leaves a page only in a request, so these three — the
    requests a template can cause by naming a URL — must not allow every https site, or a template
    that builds `https://attacker.example/?data=…` into an image, a video or a frame sends it there.
  */
  for (const host of ['electron', 'tauri', 'web']) {
    it(`does not let an image, a video or a frame load from anywhere (${host})`, () => {
      const policy = buildContentSecurityPolicy({ host });
      for (const name of ['img-src', 'media-src', 'frame-src']) {
        expect(sources(policy, name), name).not.toContain('https:');
        expect(sources(policy, name), name).not.toContain('*');
      }
    });
  }

  it('still embeds the video players a post can contain', () => {
    expect(sources(production, 'frame-src')).toEqual(
      expect.arrayContaining([
        'https://www.youtube.com',
        'https://www.youtube-nocookie.com',
        'https://player.vimeo.com',
      ]),
    );
  });

  it('frames localhost only on a desktop host, where embedded apps are served from', () => {
    expect(sources(production, 'frame-src')).toContain('http://localhost:*');
    expect(sources(buildContentSecurityPolicy({ host: 'web' }), 'frame-src')).not.toContain('http://localhost:*');
  });
});

describe('what a deployment adds', () => {
  const seed = {
    contentSecurity: { images: ['https://upload.wikimedia.org'], media: ['https://*.example.org'], frames: [] },
    apps: [{ paths: { webUrl: 'https://flux.example.org/app' } }],
  };

  it('adds its sources to the right directives, and its embedded apps to frames', () => {
    const policy = buildContentSecurityPolicy({ host: 'web', seed });
    expect(sources(policy, 'img-src')).toContain('https://upload.wikimedia.org');
    expect(sources(policy, 'media-src')).toContain('https://*.example.org');
    expect(sources(policy, 'frame-src')).toContain('https://flux.example.org');
  });

  it('allows the pictures of the hosts each of its hosting indexes lists, and nobody else’s', () => {
    const policy = buildContentSecurityPolicy({
      host: 'web',
      seed: {
        hostingIndex: { production: 'https://hosting.example.org/', staging: 'https://hosting-staging.example.org' },
      },
    });
    expect(sources(policy, 'img-src')).toEqual(
      expect.arrayContaining(['https://hosting.example.org', 'https://hosting-staging.example.org']),
    );
    expect(sources(buildContentSecurityPolicy({ host: 'web' }), 'img-src')).not.toContain(
      'https://hosting.example.org',
    );
    // The address rule is the app's: an index the client would refuse is refused here too.
    for (const bad of ['https://hosting.example.org?region=eu', 'https://hosting.example.org/#x', 'https://u:p@h.org'])
      expect(() => seedSources({ hostingIndex: { production: bad } })).toThrow(/hostingIndex/);
  });

  it('accepts a platform address and refuses one the app would refuse', () => {
    expect(() => seedSources({ platformApi: 'https://api.example.org' })).not.toThrow();
    expect(() => seedSources({})).not.toThrow();
    for (const bad of ['http://api.example.org', 'https://api.example.org/v1', 'https://api.example.org?x=1', '', 5])
      expect(() => seedSources({ platformApi: bad }), String(bad)).toThrow(/platformApi/);
  });

  it('refuses a source that would allow everywhere, and says which', () => {
    for (const bad of ['https:', '*', 'https://*', 'http://example.org', 'https://example.org/path', 'example.org']) {
      expect(() => seedSources({ contentSecurity: { images: [bad] } }), bad).toThrow(/is not an origin/);
    }
  });

  it('refuses a list that is not a list', () => {
    expect(() => seedSources({ contentSecurity: { frames: 'https://a.example' } })).toThrow(/must be a list/);
  });
});

describe('the web host header file', () => {
  const file = webHeadersFile(buildContentSecurityPolicy({ host: 'web' }));
  const header = (name) => file.split('\n').find((line) => line.trim().startsWith(`${name}:`));

  it('applies to every path and carries the policy with frame-ancestors', () => {
    expect(file.startsWith('/*\n')).toBe(true);
    expect(header('Content-Security-Policy')).toContain("frame-ancestors 'none'");
  });

  it("lets the web app frame Connect's auth domain, and no desktop host", () => {
    const frames = sources(buildContentSecurityPolicy({ host: 'web' }), 'frame-src');
    expect(frames).toEqual(expect.arrayContaining(['https://coasys.id', 'https://staging.coasys.id']));
    expect(sources(production, 'frame-src')).not.toContain('https://coasys.id');
  });

  it('keeps opener links to popups only, and leaks no referrer', () => {
    expect(header('Cross-Origin-Opener-Policy')).toBe('  Cross-Origin-Opener-Policy: same-origin-allow-popups');
    expect(header('Referrer-Policy')).toBe('  Referrer-Policy: no-referrer');
    expect(header('Strict-Transport-Security')).toContain('max-age=31536000');
    expect(header('X-Content-Type-Options')).toContain('nosniff');
    expect(header('Permissions-Policy')).toContain('geolocation=()');
  });
});

describe('Tauri', () => {
  it('lets the page talk to its own core', () => {
    expect(sources(buildContentSecurityPolicy({ host: 'tauri' }), 'connect-src')).toEqual(
      expect.arrayContaining(['ipc:', 'http://ipc.localhost']),
    );
  });
});

describe('the identity site the web app may frame', () => {
  const frames = (policy) =>
    policy
      .split('; ')
      .find((directive) => directive.startsWith('frame-src '))
      .split(' ')
      .slice(1);

  it("is the build's own when it names one (the live suite's, on this computer), not coasys.id", () => {
    const own = buildContentSecurityPolicy({ host: 'web', authDomains: ['http://127.0.0.1:4410'] });
    expect(frames(own)).toContain('http://127.0.0.1:4410');
    expect(frames(own)).not.toContain('https://coasys.id');
  });

  it('is coasys.id and staging when it names none', () => {
    expect(frames(buildContentSecurityPolicy({ host: 'web' }))).toEqual(
      expect.arrayContaining(['https://coasys.id', 'https://staging.coasys.id']),
    );
  });
});
