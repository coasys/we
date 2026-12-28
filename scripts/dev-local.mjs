#!/usr/bin/env node
/**
 * `pnpm dev:local`: the Electron dev run on ad4m's local universe, every service of it on this
 * computer (identity store, identity site at http://127.0.0.1:8082, identity services, link server).
 *
 * The universe is ad4m's to run: `pnpm local up` in the ad4m checkout (its scripts/local-universe/README.md).
 * This script only checks that it runs, loads the `env` file that `up` wrote (the identity store's URL
 * and key, which an executor on `--universe local` needs) and starts `pnpm dev:electron` with
 * `WE_EXECUTOR_UNIVERSE=local`, which makes the app start its executor and its custody service on that
 * universe (`electron/executorProcess.js`, `executorUniverse`). The app's executor data lives in the
 * launcher's state folder, so `pnpm local reset` starts a first run again and no other account is touched.
 *
 * The ad4m checkout is `AD4M_DIR` (the name CI uses for it), else `../ad4m` beside this one. The
 * executor is `AD4M_EXECUTOR`, as everywhere in WE: it must have the `local` seed of that checkout.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AD4M_DIR = resolve(process.env.AD4M_DIR || join(ROOT, '..', 'ad4m'));
const CLI = join(AD4M_DIR, 'scripts', 'local-universe', 'cli.mjs');

function refuse(why) {
  console.error(
    `dev:local: ${why}\n` +
      `Start the local universe from the ad4m checkout (${AD4M_DIR}):\n` +
      `  pnpm local up\n` +
      `then run pnpm dev:local again. Another ad4m checkout: set AD4M_DIR.`,
  );
  process.exit(1);
}

if (!existsSync(CLI)) refuse(`there is no local universe launcher at ${CLI}.`);

const status = spawnSync(process.execPath, [CLI, 'status', '--json'], { encoding: 'utf8', env: process.env });
let universe;
try {
  universe = JSON.parse(status.stdout);
} catch {
  refuse(`\`status --json\` of the launcher gave no answer:\n${status.stdout}${status.stderr}`);
}
if (status.status !== 0 || !universe.running || !universe.healthy) {
  const down = (universe.services ?? [])
    .filter((service) => service.state !== 'running')
    .map((service) => service.name);
  refuse(
    down.length
      ? `the local universe is not healthy (${down.join(', ')} not running).`
      : 'the local universe is not running.',
  );
}

/** The `export NAME='value'` lines of the file `pnpm local up` wrote. */
function readEnvFile(file) {
  const env = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const match = line.match(/^export ([A-Z0-9_]+)='(.*)'$/);
    if (match) env[match[1]] = match[2];
  }
  return env;
}

const envFile = join(universe.stateDir, 'env');
if (!existsSync(envFile)) refuse(`the launcher's state folder has no env file (${envFile}).`);
const loaded = readEnvFile(envFile);
for (const name of ['AD4M_IDENTITY_STORE_URL', 'AD4M_IDENTITY_STORE_KEYS']) {
  if (!loaded[name]) refuse(`${envFile} does not set ${name}.`);
}

console.log(`[dev:local] local universe up (state ${universe.stateDir}); the app's executor runs on --universe local`);
const run = spawnSync('pnpm', ['dev:electron'], {
  cwd: ROOT,
  stdio: 'inherit',
  env: {
    ...process.env,
    ...loaded,
    WE_EXECUTOR_UNIVERSE: 'local',
    WE_AD4M_DATA_PATH: process.env.WE_AD4M_DATA_PATH || join(universe.stateDir, 'we-electron'),
  },
});
process.exit(run.status ?? 1);
