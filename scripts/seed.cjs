/**
 * Which seed this build is for, and where what it generates goes.
 *
 * A seed describes a deployment. `we-seed.json` at the repository root is WE's own and the default;
 * any other lives under `seeds/` and is chosen with `WE_SEED`:
 *
 *   WE_SEED=seeds/coasys.seed.json pnpm build
 *
 * Every script and config that reads a seed reads it through here, so they cannot disagree about
 * which one is in use.
 *
 * ## Why another seed's generated files go somewhere else
 *
 * Several registries are generated from the seed (`*.generated.ts` in the shell, gitignored build
 * outputs), and the shell's source imports WE's own seed's copies. A build for another seed
 * writes its versions into a `.seed-build/<name>/` directory beside the package that generates them
 * (ignored by git; beside the package so the bare package imports inside them still resolve), and
 * the apps' Vite plugin (`scripts/seed-vite.mjs`) points the shell at them. Building a second
 * deployment never overwrites WE's own lists, so a WE dev server beside it keeps drawing WE.
 *
 * CommonJS, so the `.cjs` scripts can `require` it and the ESM ones and the Vite configs can import it.
 */
const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.resolve(__dirname, '..');
const DEFAULT_SEED = 'we-seed.json';

/** The seed file this run is for, as an absolute path. */
function seedPath() {
  const chosen = process.env.WE_SEED;
  if (!chosen) return path.join(REPO_ROOT, DEFAULT_SEED);
  return path.isAbsolute(chosen) ? chosen : path.resolve(REPO_ROOT, chosen);
}

/** Whether this run is for WE's own seed, whose generated files are the shell's own. */
function isDefaultSeed() {
  return seedPath() === path.join(REPO_ROOT, DEFAULT_SEED);
}

/** A short name for the seed: `we` for the default, else the file's name without `.seed.json`. */
function seedName() {
  if (isDefaultSeed()) return 'we';
  return path.basename(seedPath()).replace(/\.seed\.json$|\.json$/, '');
}

/** The seed, parsed. Throws with the path in the message when it cannot be read. */
function readSeed() {
  const file = seedPath();
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new Error(`The seed ${path.relative(REPO_ROOT, file)} could not be read: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`The seed ${path.relative(REPO_ROOT, file)} is not valid JSON: ${error.message}`);
  }
}

/**
 * This seed's generated directory inside `packageDir` — `<packageDir>/.seed-build/<name>` — or null
 * for WE's own seed, whose generated files are the shell's own.
 */
function generatedDir(packageDir) {
  if (isDefaultSeed()) return null;
  return path.join(packageDir, '.seed-build', seedName());
}

/**
 * Where a generated file belongs for this seed: `checkedIn` (WE's own path) for WE's own seed, otherwise the
 * same file name in `generatedDir(packageDir)`, with the directory made.
 */
function generatedPath(checkedIn, packageDir) {
  const dir = generatedDir(packageDir);
  if (!dir) return checkedIn;
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, path.basename(checkedIn));
}

/**
 * What each universe adds to what a build is called and where it keeps things. Production keeps the
 * plain names; every other universe is its own app, so copies on one machine share nothing.
 *
 * - `name`: appended to the product name (` Staging`).
 * - `id`: appended to the application id (macOS, Windows, Android and iOS install by it).
 * - `data`: appended to the executor's data folder.
 * - `port`: the Electron app's own address, `http://localhost:<port>`, which is also its
 *   localStorage origin. Production's is the one every earlier install already has.
 */
const UNIVERSE_TABLE = {
  production: { name: '', id: '', data: '', port: 9080 },
  staging: { name: ' Staging', id: '.staging', data: '-staging', port: 9081 },
  development: { name: ' Dev', id: '.dev', data: '-dev', port: 9082 },
};

const UNIVERSES = ['development', 'staging', 'production'];

/**
 * The universe this build belongs to, `WE_UNIVERSE`: `development`, `staging` or `production`. Unset
 * means development, so a build nobody labelled (a developer's, a pull request's) is never taken for
 * a release. The release script (ad4m's scripts/build-we.sh) sets it from the universe of the seed
 * the ad4m executor of the same release compiles in, so the app and the executor in it cannot disagree.
 *
 * A production app keeps the plain names. A staging or a development app is its own app: another
 * name, another application id, another executor data folder and another Electron port, so the
 * development copy, the installed staging app and the installed production app on one machine share
 * nothing. There is no switch at run time.
 */
function universeOf(env = process.env) {
  const universe = env.WE_UNIVERSE || 'development';
  if (!UNIVERSES.includes(universe)) {
    throw new Error(`WE_UNIVERSE is ${JSON.stringify(universe)}: it is development, staging or production`);
  }
  return universe;
}

/** `value` with the universe's suffix of `part` (`name`, `id` or `data`) on it. */
function onUniverse(value, universe, part) {
  return `${value}${UNIVERSE_TABLE[universe][part]}`;
}

/** The port the Electron app serves its own UI on, per universe. */
function launcherPortOf(universe = universeOf()) {
  return UNIVERSE_TABLE[universe].port;
}

/** Where the executor of a desktop app keeps its data when `WE_AD4M_DATA_PATH` is not set. */
function ad4mDataPathOf(seed) {
  return onUniverse(seed.ad4m?.dataPath || '~/.ad4m', universeOf(), 'data');
}

/**
 * What a desktop build is called and installed as, with WE's own values where the seed is silent.
 * `appId` is the product part; each host appends its runtime (`.electron`, `.tauri`).
 */
function desktopOf(seed) {
  const desktop = seed.desktop ?? {};
  const universe = universeOf();
  return {
    productName: onUniverse(desktop.productName ?? 'WE', universe, 'name'),
    appId: onUniverse(desktop.appId ?? 'io.weco.we', universe, 'id'),
    icon: desktop.icon ? path.resolve(REPO_ROOT, desktop.icon) : null,
  };
}

/**
 * What the Tauri desktop app is called and installed as: `desktop.tauriId` when the seed sets it,
 * else `<appId>.tauri`. `formerIdentifier` is `<appId>.tauri` when `tauriId` replaces it, so the app
 * can move the folders the OS keyed by the identifier it had before (see `data_folder.rs` in
 * `apps/we-tauri/src-tauri`); it is null otherwise.
 */
function tauriOf(seed) {
  const universe = universeOf();
  const desktop = desktopOf(seed);
  const usual = `${desktop.appId}.tauri`;
  const identifier = seed.desktop?.tauriId ? onUniverse(seed.desktop.tauriId, universe, 'id') : usual;
  return {
    productName: desktop.productName,
    identifier,
    mainBinaryName: desktop.productName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    // Only production has an earlier identifier whose folders there is anything to move.
    formerIdentifier: universe === 'production' && identifier !== usual ? usual : null,
  };
}

/**
 * What the phone app (`apps/we-mobile`) is called and installed as: `mobile.appId` is the whole id,
 * with no runtime appended and nothing taken from `desktop.appId`. `mobile.productName` and
 * `mobile.icon` fall back to the desktop's.
 */
function mobileOf(seed) {
  const universe = universeOf();
  const icon = seed.mobile?.icon;
  return {
    productName: onUniverse(seed.mobile?.productName ?? seed.desktop?.productName ?? 'WE', universe, 'name'),
    appId: onUniverse(seed.mobile?.appId ?? 'io.weco.we', universe, 'id'),
    icon: icon ? path.resolve(REPO_ROOT, icon) : desktopOf(seed).icon,
  };
}

/** How a message names the seed: its path from the repository root. */
function seedLabel() {
  return path.relative(REPO_ROOT, seedPath());
}

module.exports = {
  REPO_ROOT,
  DEFAULT_SEED,
  seedPath,
  isDefaultSeed,
  seedName,
  readSeed,
  generatedPath,
  generatedDir,
  UNIVERSES,
  universeOf,
  ad4mDataPathOf,
  launcherPortOf,
  desktopOf,
  tauriOf,
  mobileOf,
  seedLabel,
};
