import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { identityProgram } from './identity-tools.mjs';

test('finds the programs under AD4M_TARGET_DIR', () => {
  const target = mkdtempSync(join(tmpdir(), 'we-e2e-tools-'));
  try {
    mkdirSync(join(target, 'examples'));
    writeFileSync(join(target, 'identity-store'), '');
    writeFileSync(join(target, 'examples', 'holder'), '');
    const env = { AD4M_TARGET_DIR: target };
    assert.equal(identityProgram('identity-store', env), join(target, 'identity-store'));
    assert.equal(identityProgram('holder', env), join(target, 'examples', 'holder'));
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test('lets one program be named on its own', () => {
  const target = mkdtempSync(join(tmpdir(), 'we-e2e-tools-'));
  try {
    const own = join(target, 'my-holder');
    writeFileSync(own, '');
    assert.equal(identityProgram('holder', { AD4M_HOLDER: own }), own);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
});

test('says how to point at a program that is not there', () => {
  assert.throws(() => identityProgram('holder', {}), /AD4M_TARGET_DIR/);
  assert.throws(
    () => identityProgram('identity-store', { AD4M_TARGET_DIR: '/nonexistent-we-e2e' }),
    /No identity-store at/,
  );
});
