#!/usr/bin/env node
/**
 * Builds `www/`, the directory Capacitor serves: WE's web build for the Coasys seed, unchanged, plus
 * the pages of the phone's own beside it.
 *
 * 1. Copies `apps/we-web/dist` (build it first: `pnpm build:coasys` at the repo root), and refuses a
 *    build for another seed. Its files are not edited. It is the same page as in a browser: it finds
 *    the `DeviceKey` plugin and boots as the phone's host, with the identity, the phone's join and
 *    the choice of where the session comes from before any executor (see apps/we-web/README.md).
 * 2. Builds `www/mobile/error.html`, the page Capacitor opens instead of WE when the phone's
 *    Android System WebView is older than WE's build needs (`android.minWebViewVersion`), or when
 *    WE's page fails to load (`server.errorPath`). See src/webViewFloor.ts. It names the app as the
 *    seed does (`mobile`, in the seed `WE_SEED` names: use the one WE was built with).
 * 3. Builds `www/mobile/identity.html`, the phone's identity page: the shared identity window
 *    (`@coasys/identity-portal`) over the `DeviceKey` plugin, under the window's own policy. WE opens it
 *    to join an identity and for each identity change. See src/identity/. It wears the app's theme,
 *    name and mark as the app's screens before a session do, from the seed the web build is for
 *    (`WE_SEED`, the Coasys seed unless set, as `pnpm build:coasys` has it).
 */
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { identityWindowConfig } from '@coasys/identity-portal/vite';
import { build } from 'vite';

import seedFile from '../../../scripts/seed.cjs';
import { seedBase } from '../../../scripts/seed-vite.mjs';
import { builtFor } from './builtFor.mjs';
import { errorPageConfig } from './error-page.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const weDist = resolve(app, '../we-web/dist');
const www = join(app, 'www');
// The seed the web build and the identity page are both for.
process.env.WE_SEED ??= 'seeds/coasys.seed.json';

const index = join(weDist, 'index.html');
if (!existsSync(index) || !builtFor(readFileSync(index, 'utf8'), seedFile.readSeed())) {
  console.error(
    `No web build for ${process.env.WE_SEED} at ${weDist}. Run \`pnpm build:coasys\` at the repo root first.`,
  );
  process.exit(1);
}

rmSync(www, { recursive: true, force: true });
cpSync(weDist, www, { recursive: true });
// The web host's files: nothing in a Capacitor app reads them.
for (const f of ['_headers', '_redirects']) rmSync(join(www, f), { force: true });

const appName = seedFile.mobileOf(seedFile.readSeed()).productName;
await build(errorPageConfig({ outDir: join(www, 'mobile'), appName }));

const identity = identityWindowConfig({
  root: join(app, 'src/identity'),
  outDir: join(www, 'mobile'),
  ...seedBase(),
});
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
