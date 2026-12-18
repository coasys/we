/**
 * The host-contract half of `pnpm record` — excluded from the default test projects so `pnpm
 * test` never rewrites vectors. Runs every case on WE's own stores and writes `vectors/contracts.json`.
 *
 * A re-record is a change to the contract another host tests against, so its diff is what a reviewer
 * reads.
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

import { HOST_CONTRACTS } from '@we/schema-shared';
import { describe, expect, it } from 'vitest';

import { runContractCase, worldEntities } from '../../../app-shell/tests/support/contractHost.ts';
import { solidContractHost } from '../../../app-shell/tests/support/contractHostSolid.ts';
import { CONTRACT_CASES, CONTRACT_WORLDS, contractWorldEntities } from '../src/cases/contracts';
import { CONTRACT_VECTORS_FILE, contractRun, type ContractVectorFile, contractVectorOf } from '../src/contracts';

describe('record contracts.json', () => {
  it('runs every case and writes the vector file', async () => {
    const cases = [];
    for (const c of CONTRACT_CASES)
      cases.push(contractVectorOf(c, await runContractCase(contractRun(c, CONTRACT_WORLDS), solidContractHost)));
    const file: ContractVectorFile = {
      version: 1,
      contracts: Object.fromEntries(HOST_CONTRACTS.map((p) => [p.id, p.version])),
      worlds: CONTRACT_WORLDS,
      entities: worldEntities(contractWorldEntities()),
      cases,
    };
    writeFileSync(CONTRACT_VECTORS_FILE, JSON.stringify(file, null, 2) + '\n');
    /*
      Formatted as the repository formats JSON, so a re-record's diff is only what changed. Through
      prettier's own command: this project resolves packages for the browser, where prettier is its
      standalone build without the config lookup.
    */
    const prettier = createRequire(CONTRACT_VECTORS_FILE).resolve('prettier/bin/prettier.cjs');
    execFileSync(process.execPath, [prettier, '--write', CONTRACT_VECTORS_FILE]);
    expect(cases.length).toBe(CONTRACT_CASES.length);
  }, 600_000);
});
