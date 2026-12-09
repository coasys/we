#!/usr/bin/env node
/**
 * Builds `www/`, the directory Capacitor serves: WE's web build, unchanged, plus the one page of the
 * app's own beside it.
 *
 * 1. Copies `apps/we-web/dist` (build it first: `pnpm build:web` at the repo root). WE's files are
 *    not edited: WE connects to its executor the way it does in a browser.
 * 2. Builds `www/mobile/error.html`, the page Capacitor opens instead of WE when the phone's
 *    Android System WebView is older than WE's build needs (`android.minWebViewVersion`), or when
 *    WE's page fails to load (`server.errorPath`). See src/webViewFloor.ts. It names the app as the
 *    seed does (`mobile`, in the seed `WE_SEED` names: use the one WE was built with).
 * 3. Builds `www/mobile/identity.html`, the phone's identity page: the shared identity window
 *    (`@we/identity-window`) over the `DeviceKey` plugin, under the window's own policy. WE opens it
 *    to join an identity and for each identity change. See src/identity/.
 */
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { identityWindowConfig } from '@we/identity-window/vite';
import { build } from 'vite';

import seedFile from '../../../scripts/seed.cjs';
import { errorPageConfig } from './error-page.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const weDist = resolve(app, '../we-web/dist');
const www = join(app, 'www');

if (!existsSync(join(weDist, 'index.html'))) {
  console.error(`No WE web build at ${weDist}. Run \`pnpm build:web\` at the repo root first.`);
  process.exit(1);
}

rmSync(www, { recursive: true, force: true });
cpSync(weDist, www, { recursive: true });
// Netlify's files: nothing in a Capacitor app reads them.
for (const f of ['_headers', '_redirects']) rmSync(join(www, f), { force: true });

const appName = seedFile.mobileOf(seedFile.readSeed()).productName;
await build(errorPageConfig({ outDir: join(www, 'mobile'), appName }));

const identity = identityWindowConfig({ root: join(app, 'src/identity'), outDir: join(www, 'mobile') });
await build({
  ...identity,
  configFile: false,
  base: '/mobile/',
  logLevel: 'warn',
  build: {
    ...identity.build,
    // Beside error.html, which the step above wrote.
    emptyOutDir: false,
    rollupOptions: { input: join(app, 'src/identity/identity.html') },
  },
});

console.log(`www/ assembled from ${weDist}, with mobile/error.html and mobile/identity.html`);
