/**
 * `AD4M_CUSTODY`: the sidecar a release build is handed, in place of building the pinned commit's.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { prebuiltBinary, removeStaged } from './build-custody.mjs';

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
