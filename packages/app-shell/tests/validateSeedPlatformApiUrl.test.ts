/**
 * `validate:seed` accepts `platformApiUrl` only as the origin the host list appends `/v1/index/hosts`
 * to: https, a host, and nothing after it. Run as the script runs, against a seed written for the test.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');

function validate(platformApiUrl: unknown): string {
  const seed = { ...JSON.parse(readFileSync(join(ROOT, 'we-seed.json'), 'utf8')), platformApiUrl };
  const file = join(mkdtempSync(join(tmpdir(), 'we-seed-')), 'seed.json');
  writeFileSync(file, JSON.stringify(seed));
  const run = spawnSync('node', [join(ROOT, 'scripts', 'validate-seed.cjs')], {
    cwd: ROOT,
    env: { ...process.env, WE_SEED: file },
    encoding: 'utf8',
  });
  return `${run.stdout}${run.stderr}`;
}

describe('validate:seed platformApiUrl', () => {
  it.each(['https://api.example', 'https://api.example:8443'])('accepts the origin %s', (url) => {
    expect(validate(url)).not.toContain('platformApiUrl must be');
  });

  it.each([
    'https://api.example?env=staging',
    'https://api.example#top',
    'https://api.example/v1',
    'https://user:pw@api.example',
    'http://api.example',
    'https://',
    'https:api.example',
    'https:/api.example',
    'https:\\\\api.example',
    'https://api.example/ x',
  ])('refuses %s', (url) => {
    expect(validate(url)).toContain('platformApiUrl must be');
  });
});
