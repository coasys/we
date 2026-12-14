#!/usr/bin/env node
/**
 * Runs a command for a seed: `WE_SEED` is the seed named first unless the caller already set one, and
 * that seed's registries are generated before the command runs.
 *
 *   node scripts/seeded.mjs seeds/coasys.seed.json pnpm dev:web
 *
 * A seed other than WE's has its own copies of the shell's generated registries under
 * `packages/app-shell/.seed-build/` (see `seed.cjs`), which the Vite plugin points the shell at. They
 * are written here, from the shell's own generators, so a dev server never finds them missing or out
 * of date. The root's `dev:coasys` and `build:coasys` run through it.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [seed, command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/seeded.mjs <seed> <command> [args…]');
  process.exit(2);
}
process.env.WE_SEED ??= seed;

const seedFile = createRequire(import.meta.url)('./seed.cjs');
const shell = join(seedFile.REPO_ROOT, 'packages/app-shell');

/** The shell's generators, in the order its own `build:steps` runs them. */
const GENERATORS = [
  'generateTemplateRegistry.mjs',
  'generateViewRegistry.mjs',
  'generateModuleRegistry.mjs',
  'generateElementRegistry.mjs',
  'generateBundleRegistry.mjs',
];

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// WE's own seed uses the shell's own registries, which its build writes.
if (!seedFile.isDefaultSeed()) {
  // The bundle registry reads `bundles/`, a build output of the cartridges: build them, and what they need, first.
  run('pnpm', ['--filter', '@we/template-cartridges...', 'build'], seedFile.REPO_ROOT);
  /*
    WE's own registries first: the shell's source imports them, so its build needs them whatever the
    seed, and they are build outputs, not checked in. Then this seed's, under `.seed-build/`.
  */
  const { WE_SEED: _seed, ...weSeed } = process.env;
  for (const generator of GENERATORS) run(process.execPath, [join('scripts', generator)], shell, weSeed);
  for (const generator of GENERATORS) run(process.execPath, [join('scripts', generator)], shell);
}

console.log(`[seeded] ${command} ${args.join(' ')} for ${seedFile.seedLabel()}`);
run(command, args, process.cwd());
