import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { Plugin } from 'vite';

import { appLinkFiles } from './appLinks.ts';
import { renderHeaders, renderNginxHeaders, type SiteEndpoints } from './headers.ts';
import { LOGO } from './src/look/logo.ts';

const integrity = (bytes: Buffer) => `sha384-${createHash('sha384').update(bytes).digest('base64')}`;

function filesUnder(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? filesUnder(full, base) : [path.relative(base, full)];
  });
}

const versionOf = (pkg: string) =>
  JSON.parse(readFileSync(path.resolve('node_modules', pkg, 'package.json'), 'utf8')).version as string;

function commit(): string {
  return process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
}

/**
 * After the bundle is written: subresource integrity on every script and stylesheet tag, then
 * `_headers` and `nginx-headers.conf` (the same rules), then the build manifest with the hash of every file, so the deploy and any visitor
 * can compare the live site with the build.
 */
export function siteOutputs(endpoints: SiteEndpoints & { authDomain: string }): Plugin {
  let dist = '';
  return {
    name: 'site-outputs',
    apply: 'build',
    configResolved: (config) => {
      dist = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      for (const file of filesUnder(dist).filter((f) => f.endsWith('.html'))) {
        const html = path.join(dist, file);
        // A share image needs an address with its origin: whoever shows the link does not know the page's.
        const shared = readFileSync(html, 'utf8').replace(
          /(<meta property="og:image" content=")(?=\/)/g,
          `$1${endpoints.authDomain}`,
        );
        const text = shared.replace(/<(script|link)\b[^>]*>/g, (tag) => {
          const href = /(?:src|href)="(\/[^"]+)"/.exec(tag)?.[1];
          if (!href || (!/type="module"/.test(tag) && !/rel="stylesheet"/.test(tag))) return tag;
          const hash = integrity(readFileSync(path.join(dist, href)));
          return tag.replace(/\s*\/?>$/, ` integrity="${hash}">`);
        });
        writeFileSync(html, text);
      }
      writeFileSync(path.join(dist, '_headers'), renderHeaders(endpoints));
      writeFileSync(path.join(dist, 'nginx-headers.conf'), renderNginxHeaders(endpoints));
      const links = appLinkFiles(endpoints.nativeApp);
      mkdirSync(path.join(dist, '.well-known'), { recursive: true });
      for (const [address, text] of Object.entries(links.files)) writeFileSync(path.join(dist, address), text);
      for (const line of links.missing) console.warn(`not served: ${line}`);
      const files = Object.fromEntries(
        filesUnder(dist)
          .sort()
          .map((f) => [
            f,
            createHash('sha256')
              .update(readFileSync(path.join(dist, f)))
              .digest('hex'),
          ]),
      );
      writeFileSync(
        path.join(dist, '.well-known/identity-site-build.json'),
        JSON.stringify(
          {
            commit: commit(),
            connect: versionOf('@coasys/connect'),
            identityWasm: versionOf('@coasys/identity-wasm'),
            files,
          },
          null,
          2,
        ) + '\n',
      );
    },
  };
}

const HEAD = readFileSync(path.join(import.meta.dirname, 'src/look/head.html'), 'utf8').trim();
const MARK = `<svg viewBox="0 0 61 60" aria-hidden="true"><path fill="currentColor" d="${LOGO}" /></svg>coasys<b>ID</b>`;

/**
 * The parts of the HTML that every page has once: the icons, the font and the browser's colour
 * (`<!-- site:head -->`), and the logo (`<!-- site:logo-link -->`, or `<!-- site:logo -->` with no link, on
 * the pages where a tap on it would lose what the person is doing). It runs before Vite reads the files the
 * page names.
 */
export const sharedParts = (): Plugin => ({
  name: 'site-shared-parts',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) =>
      html
        .replace('<!-- site:head -->', () => HEAD)
        .replace('<!-- site:logo-link -->', () => `<a class="logo" href="/" aria-label="Coasys ID, home">${MARK}</a>`)
        .replace('<!-- site:logo -->', () => `<span class="logo">${MARK}</span>`),
  },
});
