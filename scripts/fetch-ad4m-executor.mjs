#!/usr/bin/env node
/**
 * Puts the web executor assets (the files Connect's "Run ADAM in this browser" fetches: the Wasm,
 * its Worker, the host shim and the mainnet seed) into apps/we-web/public/ad4m-web-executor/,
 * from the @coasys/ad4m-executor snapshot of the same ad4m commit as WE's pin.
 *
 *   node scripts/fetch-ad4m-executor.mjs [outDir]
 *
 * ad4m publishes @coasys/ad4m-executor to pkg.pr.new next to @coasys/ad4m and @coasys/ad4m-connect
 * for every commit on its `dev` and every PR head, built in ad4m's CI, so no WE build compiles
 * Rust. The commit comes from scripts/ad4m-pin.mjs, the one reader of the pin, so the executor
 * always matches the Connect that loads it.
 *
 * A version pin has no executor package on npm yet: the script says so and leaves the directory
 * as it is, and Connect then offers no browser mode.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, cpSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, SNAPSHOT_BASE } from './ad4m-pin.mjs';

const NAME = '@coasys/ad4m-executor';
const out = process.argv[2] ?? join(ROOT, 'apps/we-web/public/ad4m-web-executor');

const pin = execFileSync('node', [join(ROOT, 'scripts/ad4m-pin.mjs')], { encoding: 'utf8' });
const commit = /^commit=([0-9a-f]{40})$/m.exec(pin)?.[1];
if (!commit) {
  console.warn(`── ${NAME}: the ad4m pin is not a snapshot; no executor assets (browser mode off)`);
  process.exit(0);
}

const url = `${SNAPSHOT_BASE}${NAME}@${commit}`;
const res = await fetch(url);
if (!res.ok) {
  console.error(`── ${NAME}: ${url} answered ${res.status}. Has ad4m's snapshot job for ${commit} finished?`);
  process.exit(1);
}
const tmp = mkdtempSync(join(tmpdir(), 'ad4m-executor-'));
try {
  const tgz = join(tmp, 'pkg.tgz');
  writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
  execFileSync('tar', ['xzf', tgz, '-C', tmp]);
  const dist = join(tmp, 'package', 'dist');
  const files = readdirSync(dist);
  if (!files.includes('worker.js') || !files.includes('web_executor_bg.wasm')) {
    throw new Error(`${url} has no worker.js and web_executor_bg.wasm in dist/ (has: ${files.join(', ')})`);
  }
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  cpSync(dist, out, { recursive: true });
  console.log(`── ${NAME}@${commit.slice(0, 9)}: ${files.length} files in ${out}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
