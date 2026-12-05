#!/usr/bin/env node
/*
  Points WE web at a local ADAM Connect build, for trying a connect change against WE before a
  release carries it.

    node scripts/link-local-connect.mjs <path-to-ad4m-checkout>   # or AD4M_CHECKOUT=<path>
    node scripts/link-local-connect.mjs --unlink                  # back to the pinned release

  It does one thing, outside git: replaces
  apps/we-web/node_modules/@coasys/ad4m-connect with a symlink to <ad4m>/connect.

  Build the ad4m side first, in <ad4m>/connect: `pnpm build`. The linked Connect resolves the
  web executor's files itself ("Run ADAM in this browser"): a build made with
  AD4M_EXECUTOR_SNAPSHOT=<sha> reads the pkg.pr.new snapshot of that commit, a plain one the npm
  tarball of its version — see connect/README.md on the ad4m side. An app-side assets copy is no
  longer part of this script: there is no `assetBaseUrl` to point at it.

  Nothing here writes a path into package.json or the lockfile: a link to one developer's checkout
  must never be committed. `pnpm install` undoes it on its own; --unlink does too.
*/
import { existsSync, lstatSync, rmSync, symlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const app = path.join(root, 'apps/we-web');
const linkPath = path.join(app, 'node_modules/@coasys/ad4m-connect');

const arg = process.argv[2];

if (arg === '--unlink') {
  if (existsSync(linkPath) || lstatSync(linkPath, { throwIfNoEntry: false })) rmSync(linkPath, { force: true });
  execSync('pnpm install --frozen-lockfile', { cwd: root, stdio: 'inherit' });
  console.log('Unlinked: @coasys/ad4m-connect is the pinned release again.');
  process.exit(0);
}

const checkout = arg ?? process.env.AD4M_CHECKOUT;
if (!checkout) {
  console.error('Usage: node scripts/link-local-connect.mjs <path-to-ad4m-checkout> | --unlink');
  process.exit(1);
}
const connect = path.resolve(checkout, 'connect');
if (!existsSync(path.join(connect, 'dist/index.js'))) {
  console.error(`No Connect build at ${connect}/dist/index.js. In ${connect}: pnpm build`);
  process.exit(1);
}

rmSync(linkPath, { recursive: true, force: true });
symlinkSync(connect, linkPath, 'dir');

console.log(`Linked @coasys/ad4m-connect -> ${connect}`);
console.log('Restart `pnpm dev` in apps/we-web so Vite picks the link up.');
