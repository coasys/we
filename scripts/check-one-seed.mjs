#!/usr/bin/env node
// Does every app's bundle hold exactly one copy of the app shell's seed registry?
//
// `packages/app-shell/src/shared/seedRegistry.ts` keeps the seed in a module variable, and the
// shell's other shared modules keep state the same way. If an app loads that code twice — once as
// source through `@we/app-shell/solid`, once from a second path such as a built copy — `BaseApp`
// seeds one copy while app code reads the other. That shipped once: the web and Electron host lists
// read an unseeded registry and were always empty, with no error. Nothing at runtime says so, and a
// minifier reduces the unseeded copy's `getSeed` to a function that only throws, so the bundle is
// where it shows.
//
// The registry's error message survives minification, so a copy of the module is a copy of the
// message. Zero is a failure too: either the app was not built, or the message changed and this
// check would otherwise pass forever.
//
// Run after `pnpm build`: pnpm check:one-seed

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const MARKER = 'seed not provided — pass the deployment seed to PlatformProvider';
const APPS = ['we-web', 'we-electron', 'we-tauri', 'we-preview'];

/** Every .js file under a directory. */
function jsFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return jsFiles(path);
    return name.endsWith('.js') ? [path] : [];
  });
}

const source = readFileSync(join(ROOT, 'packages/app-shell/src/shared/seedRegistry.ts'), 'utf8');
if (!source.includes(MARKER)) {
  console.error(`✗ seedRegistry.ts no longer says "${MARKER}" — update MARKER in scripts/check-one-seed.mjs`);
  process.exit(1);
}

let failed = false;
for (const app of APPS) {
  const dist = join(ROOT, 'apps', app, 'dist');
  if (!existsSync(dist)) {
    console.error(`✗ apps/${app}/dist does not exist — run pnpm build first`);
    failed = true;
    continue;
  }
  const copies = jsFiles(dist).reduce((n, file) => n + readFileSync(file, 'utf8').split(MARKER).length - 1, 0);
  if (copies === 1) {
    console.log(`✓ apps/${app}: one seed registry`);
  } else {
    console.error(
      `✗ apps/${app}: ${copies} seed registries — the app loads @we/app-shell's shared code from more than one path`,
    );
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
