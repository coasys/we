#!/usr/bin/env node
/**
 * Writes the host contracts' language-neutral listing into `docs/spec/host-contracts/`.
 *
 * Run by the package build, so a contract edited without regenerating leaves the build changing a
 * tracked file, which CI refuses. Run it by hand with `pnpm --filter @we/schema-shared
 * generate:contracts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderContractSpec } from '../contracts/spec';

const specDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../docs/spec/host-contracts');
const { json, markdown } = renderContractSpec();

mkdirSync(specDir, { recursive: true });
writeFileSync(resolve(specDir, 'contracts.json'), json, 'utf-8');
writeFileSync(resolve(specDir, 'members.md'), markdown, 'utf-8');
console.log(`Wrote the host contracts to ${specDir}`);
