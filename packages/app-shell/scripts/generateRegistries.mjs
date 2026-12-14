#!/usr/bin/env node
/**
 * Writes the shell's generated registries, as the shell's `build:steps`, `scripts/seeded.mjs`, a dev
 * server as it starts (`scripts/seed-vite.mjs`) and the shell's own `test` and `typecheck` (through
 * `generate-registries`, after the cartridges' bundles) need them: WE's own seed's, which the shell's source imports whatever the seed, and — for a build for
 * another seed (`WE_SEED`) — that seed's as well, under `.seed-build/` (see `scripts/seed.cjs`).
 *
 * The registries are build outputs, not checked in, so a build for another seed on a clean checkout
 * has WE's own copies only because this writes them.
 *
 * Run: `node scripts/generateRegistries.mjs` (from `packages/app-shell`)
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const seedFile = createRequire(import.meta.url)('../../../scripts/seed.cjs');

/** In the order the shell's build has always run them. */
const GENERATORS = [
  'generateTemplateRegistry.mjs',
  'generateViewRegistry.mjs',
  'generateModuleRegistry.mjs',
  'generateElementRegistry.mjs',
  'generateBundleRegistry.mjs',
];

const { WE_SEED: _seed, ...weOwn } = process.env;
const seeds = seedFile.isDefaultSeed() ? [process.env] : [weOwn, process.env];

for (const env of seeds) {
  for (const generator of GENERATORS) {
    const result = spawnSync(process.execPath, [join(here, generator)], { stdio: 'inherit', env });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exit(result.status ?? 1);
  }
}
