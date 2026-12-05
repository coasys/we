#!/usr/bin/env node
/*
  Points WE web at a local ADAM Connect build, for "Run ADAM in this browser" before a Connect release
  carries it (coasys/ad4m#2100).

    node scripts/link-local-connect.mjs <path-to-ad4m-checkout>   # or AD4M_CHECKOUT=<path>
    node scripts/link-local-connect.mjs --unlink                  # back to the pinned release

  It does two things, both outside git:
    1. replaces apps/we-web/node_modules/@coasys/ad4m-connect with a symlink to <ad4m>/connect;
    2. copies <ad4m>/connect/dist/ad4m-web-executor/ (the Worker and its Wasm) into
       apps/we-web/public/ad4m-web-executor/, which .gitignore leaves out.

  Build the ad4m side first, in <ad4m>/connect: `pnpm build && pnpm run build:web-executor`.
  Nothing here writes a path into package.json or the lockfile: a link to one developer's checkout
  must never be committed. `pnpm install` undoes step 1 on its own; --unlink does both.
*/
import { cpSync, existsSync, lstatSync, rmSync, symlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const app = path.join(root, 'apps/we-web');
const linkPath = path.join(app, 'node_modules/@coasys/ad4m-connect');
const assetsOut = path.join(app, 'public/ad4m-web-executor');

const arg = process.argv[2];

if (arg === '--unlink') {
  rmSync(assetsOut, { recursive: true, force: true });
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
const assetsIn = path.join(connect, 'dist/ad4m-web-executor');
for (const [what, p] of [
  ['Connect build', path.join(connect, 'dist/index.js')],
  ['web executor assets', path.join(assetsIn, 'worker.js')],
]) {
  if (!existsSync(p)) {
    console.error(`No ${what} at ${p}. In ${connect}: pnpm build && pnpm run build:web-executor`);
    process.exit(1);
  }
}

rmSync(linkPath, { recursive: true, force: true });
symlinkSync(connect, linkPath, 'dir');
rmSync(assetsOut, { recursive: true, force: true });
cpSync(assetsIn, assetsOut, { recursive: true });

console.log(`Linked @coasys/ad4m-connect -> ${connect}`);
console.log(`Copied web executor assets -> ${path.relative(root, assetsOut)}/`);
console.log('Restart `pnpm dev` in apps/we-web so Vite picks the link up.');
