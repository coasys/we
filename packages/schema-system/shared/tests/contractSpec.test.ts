import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { renderContractSpec } from '../src/contracts/spec';

const specDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../docs/spec/host-contracts');

/*
  The build regenerates these, and CI fails on a tracked file the build changed. This says the same
  thing sooner, in the package's own tests, and names the command.
*/
describe('the contracts spec listing', () => {
  const { json, markdown } = renderContractSpec();

  it.each([
    ['contracts.json', json],
    ['members.md', markdown],
  ])('%s is what the definitions print — run pnpm --filter @we/schema-shared generate:contracts', (file, expected) => {
    expect(readFileSync(resolve(specDir, file), 'utf-8')).toBe(expected);
  });
});
