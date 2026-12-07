#!/usr/bin/env node
/**
 * Writes the function catalogs' language-neutral listing into `docs/spec/host-functions/`.
 *
 * Run by the package build, so a catalog edited without regenerating leaves the build changing a
 * tracked file, which CI refuses. Run it by hand with `pnpm --filter @we/schema-shared
 * generate:catalogs`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderFunctionCatalogSpec } from '../catalogs/spec';

const specDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../docs/spec/host-functions');
const { json, markdown } = renderFunctionCatalogSpec();

mkdirSync(specDir, { recursive: true });
writeFileSync(resolve(specDir, 'functions.json'), json, 'utf-8');
writeFileSync(resolve(specDir, 'catalogs.md'), markdown, 'utf-8');
console.log(`Wrote the function catalogs to ${specDir}`);
