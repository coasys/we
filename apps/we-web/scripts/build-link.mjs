#!/usr/bin/env node
/**
 * Builds `dist/link/`, the page that links a browser to an identity: the shared identity window
 * (`@we/identity-window`) over the browser's device key, under a policy of its own, apart from WE's
 * page (see `link/`). Run after `vite build`, which writes `dist/`; `build:steps` runs both.
 *
 * It wears the app's theme, name and mark as the app's screens before a session do (the seed this
 * build is for), and carries the build network's identity store (`identityStore` in
 * `scripts/seed-vite.mjs`). Its policy is the window's with `'wasm-unsafe-eval'` (the key is a
 * WebAssembly module) and that store's origin for `connect-src`. A build with no store has no page:
 * the app then says a browser cannot be linked, and offers no way to it.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { identityCspFor, identityWindowConfig } from '@we/identity-window/vite';
import { build } from 'vite';

import { identityStore, seedBase } from '../../../scripts/seed-vite.mjs';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const store = identityStore();

if (!store) {
  console.warn(
    '[link] No identity store for this build: dist/link/ is not built, and a browser here cannot be linked.',
  );
} else {
  const link = identityWindowConfig({
    root: join(app, 'link'),
    outDir: join(app, 'dist/link'),
    csp: identityCspFor({ origin: new URL(store.url).origin }),
    ...seedBase(),
  });
  await build({
    ...link,
    configFile: false,
    base: '/link/',
    logLevel: 'warn',
    define: { __WE_IDENTITY_STORE__: JSON.stringify(store) },
    build: { ...link.build, target: 'esnext' },
  });
  console.log(`dist/link/ built for the identity store ${store.url}`);
}
