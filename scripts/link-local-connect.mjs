#!/usr/bin/env node
/*
  Points WE web at a local ADAM Connect build, for trying a connect change against WE before a
  release carries it.

    node scripts/link-local-connect.mjs <path-to-ad4m-checkout>   # or AD4M_CHECKOUT=<path>
    node scripts/link-local-connect.mjs --unlink                  # back to the pinned release

  It does one thing, outside git: replaces
  apps/we-web/node_modules/@coasys/ad4m-connect with a symlink to <ad4m>/connect.

  The linked Connect resolves the web executor's files itself ("Run ADAM in this browser") and
  checks every fetched file against sha512 digests baked into its build — a plain `pnpm build`
  carries none and refuses to boot the in-tab executor. So for browser mode, build connect with
  the digests of the executor package it fetches. The pinned ad4m snapshot ships one: this
  script pulls that tarball, hashes its dist files, and prints the env to build with:

    AD4M_EXECUTOR_SNAPSHOT=<sha> AD4M_EXECUTOR_DIGESTS='<json>' pnpm build   # in <ad4m>/connect

  The executor then runs is the *published* one — a linked checkout's own wasm never runs this
  way (its bytes are not the snapshot's). To try a local executor build, serve its dist from the
  app's own origin and pass `webExecutor.assetBaseUrl` yourself; the app no longer passes it.

  Nothing here writes a path into package.json or the lockfile: a link to one developer's checkout
  must never be committed. `pnpm install` undoes it on its own; --unlink does too.
*/
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import zlib from 'node:zlib';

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

// For "Run ADAM in this browser" against the linked build: the env its `pnpm build` needs so
// the package it fetches passes the baked-digest check — the snapshot of the pinned ad4m
// commit, hashed here from that snapshot's own published files.
async function executorBuildEnv() {
  const pin = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).pnpm?.overrides?.[
    '@coasys/ad4m-connect'
  ];
  const sha = pin?.match(/ad4m-connect@([0-9a-f]{40})/)?.[1];
  if (!sha) return null;
  const response = await fetch(`https://pkg.pr.new/coasys/ad4m/@coasys/ad4m-executor@${sha}`);
  if (!response.ok) return null;
  const tar = zlib.gunzipSync(Buffer.from(await response.arrayBuffer()));
  const digests = {};
  for (let off = 0; off + 512 <= tar.length;) {
    const name = tar
      .subarray(off, off + 100)
      .toString()
      .replace(/\0.*$/s, '');
    const size = parseInt(
      tar
        .subarray(off + 124, off + 136)
        .toString()
        .trim() || '0',
      8,
    );
    if (!Number.isFinite(size)) break;
    const body = tar.subarray(off + 512, off + 512 + size);
    if (name.startsWith('package/dist/') && name !== 'package/dist/') {
      digests[name.slice('package/dist/'.length)] = `sha512-${createHash('sha512').update(body).digest('base64')}`;
    }
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return { sha, digests };
}

try {
  const env = await executorBuildEnv();
  if (env) {
    console.log('\nFor browser mode on the linked build (it verifies the executor it fetches):');
    console.log(`  cd ${connect}`);
    console.log(
      `  AD4M_EXECUTOR_SNAPSHOT=${env.sha} AD4M_EXECUTOR_DIGESTS='${JSON.stringify(env.digests)}' pnpm build`,
    );
  } else {
    console.log('\nBrowser mode on the linked build needs AD4M_EXECUTOR_SNAPSHOT + AD4M_EXECUTOR_DIGESTS of the');
    console.log('executor package it fetches (the pin is no pkg.pr.new snapshot to read them from).');
  }
} catch {
  console.log('\nBrowser mode on the linked build needs AD4M_EXECUTOR_SNAPSHOT + AD4M_EXECUTOR_DIGESTS of the');
  console.log('executor package it fetches (could not download the pinned snapshot to compute them).');
}
