#!/usr/bin/env node
/**
 * Makes the custody sidecar (`ad4m-custody`, a binary of ad4m's `ad4m-custody` crate) and puts it
 * at `apps/we-electron/.custody/ad4m-custody`, where main.js looks for it in development and
 * `electron-builder.config.js` copies it from when packaging.
 *
 * The crate lives in ad4m, so it is built from the ad4m commit WE pins (`node scripts/ad4m-pin.mjs
 * --commit`), the one the executor and the client come from:
 *
 * 0. `AD4M_CUSTODY`, a path to an `ad4m-custody` already built (a relative one is from the repository
 *    root): copied as it is. ad4m's Coasys app build sets it, to the binary of the same run as the
 *    executor.
 * 1. `AD4M_CHECKOUT`, a local ad4m checkout: built in place (`cargo build --release -p
 *    ad4m-custody` there), for someone working on ad4m. Never cached, and not the pinned commit.
 * 2. Otherwise `cargo install --git … --rev <pin> ad4m-custody --locked`, into a cache outside both
 *    repositories, as the executor is: `$XDG_CACHE_HOME/we/ad4m-custody/<commit>/ad4m-custody`
 *    (`~/.cache/…` without it). Keyed by commit and only ever written whole, by a rename, so a file
 *    there is that commit's and moving between branches that pin different commits finds each built.
 *    Built with the Rust toolchain ad4m's `rust-toolchain.toml` names at that commit (`RUSTUP_TOOLCHAIN`),
 *    which rustup would not see from outside the repository.
 *
 * Nothing on Windows: the crate has no Windows support, and the app starts there without identity.
 * `--soft` (development) reports a failed build and carries on, so the app still starts, with identity off.
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import { AD4M_REPO, pinCommit, readPin, ROOT } from '../../../scripts/ad4m-pin.mjs';

const BINARY = 'ad4m-custody';
export const OUT = resolve(import.meta.dirname, '..', '.custody', BINARY);

/** Where the binary of one ad4m commit is cached. */
export function cachedBinary(commit, env = process.env) {
  return join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'we', 'ad4m-custody', commit, BINARY);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) {
    throw new Error(result.error ? result.error.message : `${command} exited with ${result.status}`);
  }
}

/** The binary `AD4M_CUSTODY` names; throws when nothing is there. */
export function prebuiltBinary(path, root = ROOT) {
  const binary = resolve(root, path);
  if (!existsSync(binary)) throw new Error(`AD4M_CUSTODY names ${binary}, and there is nothing there`);
  return binary;
}

/** Builds in a local ad4m checkout and returns the binary. */
function buildInCheckout(checkout) {
  const manifest = join(checkout, 'Cargo.toml');
  if (!existsSync(manifest)) throw new Error(`AD4M_CHECKOUT ${checkout} has no Cargo.toml`);
  // From the checkout, so rustup takes the toolchain its `rust-toolchain.toml` pins.
  run('cargo', ['build', '--release', '--locked', '-p', 'ad4m-custody', '--bin', BINARY], { cwd: checkout });
  return join(process.env.CARGO_TARGET_DIR || join(checkout, 'target'), 'release', BINARY);
}

/** The `channel` a `rust-toolchain.toml` names, or null when it names none. */
export function toolchainChannel(text) {
  return /^\s*channel\s*=\s*"([^"]+)"/m.exec(text)?.[1] ?? null;
}

/**
 * The environment for building `commit` with `cargo install --git`. That build runs outside ad4m, so
 * rustup never sees ad4m's `rust-toolchain.toml` and would use the default toolchain, which may be
 * too old for the crate. `RUSTUP_TOOLCHAIN` set to the commit's channel restores the pin. One the
 * person set themselves is kept, and without a channel (the file unreadable) the default stands.
 */
export function toolchainEnv(channel, env = process.env) {
  if (!channel || env.RUSTUP_TOOLCHAIN) return env;
  return { ...env, RUSTUP_TOOLCHAIN: channel };
}

/** The toolchain channel ad4m pins at `commit`, or null when it cannot be read. */
async function pinnedChannel(commit) {
  try {
    const response = await fetch(`https://raw.githubusercontent.com/${AD4M_REPO}/${commit}/rust-toolchain.toml`);
    return response.ok ? toolchainChannel(await response.text()) : null;
  } catch {
    return null;
  }
}

/** The pinned commit's binary, built into the cache when it is not there. */
async function buildPinned() {
  const commit = await pinCommit(readPin());
  const cached = cachedBinary(commit);
  if (existsSync(cached)) return cached;
  const channel = await pinnedChannel(commit);
  if (channel)
    console.log(`[build-custody] Building with Rust ${channel}, the toolchain ad4m pins at ${commit.slice(0, 9)}`);
  const dir = resolve(cached, '..');
  mkdirSync(resolve(dir, '..'), { recursive: true });
  const root = mkdtempSync(`${dir}.tmp-`);
  try {
    // `--locked`: the binary that ships is built from the dependencies ad4m's lockfile names, not
    // whatever newer ones a resolver would pick today.
    run(
      'cargo',
      ['install', '--git', `https://github.com/${AD4M_REPO}`, '--rev', commit, BINARY, '--locked', '--root', root],
      { env: toolchainEnv(channel) },
    );
    mkdirSync(dir, { recursive: true });
    renameSync(join(root, 'bin', BINARY), cached);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  return cached;
}

/** Removes a sidecar an earlier run staged, so a refused build input never leaves another binary to start. */
export function removeStaged(out = OUT) {
  rmSync(out, { force: true });
}

async function main() {
  const soft = process.argv.includes('--soft');
  if (process.platform === 'win32') {
    console.log('[build-custody] Windows: no custody sidecar; identity is off.');
    return;
  }
  try {
    const { AD4M_CUSTODY: prebuilt, AD4M_CHECKOUT: checkout } = process.env;
    const built = prebuilt
      ? prebuiltBinary(prebuilt)
      : checkout
        ? buildInCheckout(resolve(checkout))
        : await buildPinned();
    mkdirSync(resolve(OUT, '..'), { recursive: true });
    copyFileSync(built, OUT);
    console.log(`[build-custody] ${OUT} (${checkout && !prebuilt ? `from ${checkout}` : built})`);
  } catch (error) {
    if (soft) {
      // main.js starts whatever is at OUT; an earlier build's binary is not the one asked for.
      removeStaged();
      console.warn(
        `[build-custody] The custody sidecar did not build (${error.message}); the app starts with identity off.`,
      );
      return;
    }
    console.error(`[build-custody] The custody sidecar did not build: ${error.message}`);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
