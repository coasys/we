/**
 * `AD4M_CUSTODY`: the sidecar a release build is handed, in place of building the pinned commit's.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { prebuiltBinary, removeStaged, toolchainChannel, toolchainEnv } from './build-custody.mjs';

const dir = mkdtempSync(join(tmpdir(), 'we-custody-'));
const binary = join(dir, 'ad4m-custody');
writeFileSync(binary, 'the-prebuilt-sidecar');
chmodSync(binary, 0o755);
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('removeStaged', () => {
  it('removes a staged sidecar, and is no error when there is none', () => {
    const staged = join(dir, 'staged-sidecar');
    writeFileSync(staged, 'an-earlier-build');
    removeStaged(staged);
    expect(existsSync(staged)).toBe(false);
    expect(() => removeStaged(staged)).not.toThrow();
  });
});

// A `cargo install --git` build is outside ad4m, where its `rust-toolchain.toml` does not apply: an
// older default toolchain stopped at the first newer API (`File::lock`, Rust 1.89).
describe('the toolchain of the pinned commit', () => {
  it('reads the channel a rust-toolchain.toml names', () => {
    const file = '[toolchain]\nchannel = "1.96.1"\ncomponents = ["rustfmt"]\n';
    expect(toolchainChannel(file)).toBe('1.96.1');
    expect(toolchainChannel('[toolchain]\ncomponents = []\n')).toBeNull();
  });

  it('builds with that channel unless the person chose one, and with the default when there is none', () => {
    expect(toolchainEnv('1.96.1', { PATH: '/bin' })).toEqual({ PATH: '/bin', RUSTUP_TOOLCHAIN: '1.96.1' });
    expect(toolchainEnv('1.96.1', { RUSTUP_TOOLCHAIN: 'nightly' }).RUSTUP_TOOLCHAIN).toBe('nightly');
    const env = { PATH: '/bin' };
    expect(toolchainEnv(null, env)).toBe(env);
  });
});

describe('prebuiltBinary', () => {
  it('takes an absolute path as it is, and a relative one from the given root', () => {
    expect(prebuiltBinary(binary)).toBe(binary);
    expect(prebuiltBinary('ad4m-custody', dir)).toBe(binary);
  });

  it('refuses a path with nothing at it', () => {
    expect(() => prebuiltBinary(join(dir, 'missing'))).toThrow(/there is nothing there/);
  });

  it.skipIf(process.platform === 'win32')('fails the build when AD4M_CUSTODY names nothing', () => {
    const run = spawnSync(process.execPath, [join(import.meta.dirname, 'build-custody.mjs')], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, AD4M_CUSTODY: join(dir, 'missing') },
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/AD4M_CUSTODY names/);
  });
});
