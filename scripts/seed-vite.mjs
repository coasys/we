/**
 * The seed, as an app's Vite build sees it.
 *
 *   plugins: [weSeed(), …]
 *
 * - `import seed from '@we/seed-file'` is the seed this build is for (`WE_SEED`, or `we-seed.json`).
 *   Apps import it under that name rather than by a path, so the path is decided in one place.
 * - For any seed but WE's own, the shell's `*.generated.ts` registries resolve to that seed's copies
 *   under `packages/app-shell/.seed-build/<name>/`, which the generators wrote there instead of over
 *   WE's own. See `scripts/seed.cjs`.
 * - The page's `<title>` is the seed's desktop product name where it sets one. A cartridge's brand
 *   names the window at runtime as well; this is the name before anything has run.
 * - In development, the bundles and the shell's registries are written as the server starts (see
 *   `writeGeneratedOnStart`), and for a seed that builds bundles in, an edit to a cartridge reaches
 *   the page (see `rebuildBundlesOnChange`).
 * - `__WE_DEV_FEATURES__` is `true` when Vite is serving, or when the build is made with
 *   `WE_DEV_FEATURES=true`, and `false` otherwise. Every app takes this plugin, so this is the one
 *   place that decides whether a build has developer features. See `devFeatures.ts` in
 *   `@we/module-shared`.
 * - `__WE_NETWORK__` is the network the build belongs to (`WE_NETWORK`: `dev`, `staging`, the default, or
 *   `production`). See `buildNetwork`.
 * - `__WE_IDENTITY_STORE__` is the identity store a browser of this build links to and logs in through
 *   (`{ url, keys }`, or `null` for a build that has none). See `identityStore`.
 * - The files the seed's examples refer to by hash are served at `<base>we-assets/<name>` while
 *   serving and written there by a build, exactly the ones the shell's generator listed
 *   (`seedAssets.generated.json`); `__WE_ASSET_BASE__` says where. See `bundles/assets.ts` in the shell.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

const seedFile = createRequire(import.meta.url)('./seed.cjs');

const SHELL_DIR = resolve(seedFile.REPO_ROOT, 'packages/app-shell');
const REGISTRIES_DIR = join(SHELL_DIR, 'src/shared/registries');
const BUNDLES_DIR = resolve(seedFile.REPO_ROOT, 'bundles');
/** What a cartridge is written from: the templates packages, and the portable kit beneath them. */
const CARTRIDGE_SOURCES = [
  resolve(seedFile.REPO_ROOT, 'packages/templates'),
  resolve(seedFile.REPO_ROOT, 'packages/schema-system/kit/src'),
];

/** The seed this build is for, as an absolute path — for a plugin that takes a seed file. */
export const seedPath = () => seedFile.seedPath();

export function weSeed() {
  const seed = seedFile.readSeed();
  const generated = seedFile.generatedDir(SHELL_DIR);
  const productName = seed.desktop?.productName;
  let assetBase = '/we-assets/';

  return {
    name: 'we-seed',
    enforce: 'pre',
    config(config, { command }) {
      assetBase = assetBaseFor(config.base);
      return {
        resolve: { alias: { '@we/seed-file': seedFile.seedPath() } },
        define: {
          __WE_DEV_FEATURES__: JSON.stringify(devFeatures(command)),
          __WE_NETWORK__: JSON.stringify(buildNetwork()),
          __WE_IDENTITY_STORE__: JSON.stringify(identityStore()),
          __WE_ASSET_BASE__: JSON.stringify(assetBase),
        },
      };
    },
    // The examples' files, as a build writes them: each under the name it is served by.
    generateBundle() {
      for (const [name, path] of Object.entries(servedAssets(generated))) {
        this.emitFile({ type: 'asset', fileName: `we-assets/${name}`, source: readFileSync(path) });
      }
    },
    resolveId(source, importer) {
      if (!generated || !importer) return null;
      const name = generatedRegistry(source, importer);
      return name ? seedRegistryFile(generated, name) : null;
    },
    transformIndexHtml(html) {
      if (!productName) return html;
      return html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(productName)}</title>`);
    },
    /*
      Awaited, so the start-up rebuild is done before the first page is served — see below. The
      watcher starts first and queues behind it, so a cartridge saved while it runs is built after it.
    */
    async configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0];
        if (!path.startsWith(assetBase)) return next();
        const file = servedAssets(generated)[path.slice(assetBase.length)];
        if (!file) return next();
        response.setHeader('Content-Type', contentTypeOf(file));
        // Named by what is in it, so a copy is good for as long as anybody keeps it.
        response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        response.end(readFileSync(file));
      });
      const startUp = writeGeneratedOnStart(server.config.logger);
      if (seed.bundles?.length || seed.examples?.length) rebuildBundlesOnChange(server, startUp);
      await startUp;
    },
  };
}

/** Where a build with this `base` serves the examples' files. */
export function assetBaseFor(base = '/') {
  if (!base || base.startsWith('.')) return './we-assets/';
  return `${base.endsWith('/') ? base : `${base}/`}we-assets/`;
}

let servedList = { file: '', mtime: 0, list: {} };

/**
 * The files this seed's examples refer to, by the name each is served under, as absolute paths —
 * from the list the shell's generator wrote (`seedAssets.generated.json`), read again when it changes.
 * Empty before the generator has run, or for a seed with no examples.
 */
export function servedAssets(generated = seedFile.generatedDir(SHELL_DIR)) {
  const file = join(generated ?? REGISTRIES_DIR, 'seedAssets.generated.json');
  if (!existsSync(file)) return {};
  const mtime = statSync(file).mtimeMs;
  if (servedList.file !== file || servedList.mtime !== mtime) {
    const listed = JSON.parse(readFileSync(file, 'utf8'));
    servedList = {
      file,
      mtime,
      list: Object.fromEntries(Object.entries(listed).map(([name, path]) => [name, resolve(seedFile.REPO_ROOT, path)])),
    };
  }
  return servedList.list;
}

/** The types of the names `assetFileName` (in @we/schema-shared) writes, as this plain script needs them. */
const CONTENT_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  weba: 'audio/webm',
  mp4: 'video/mp4',
  webm: 'video/webm',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
};
const contentTypeOf = (file) => CONTENT_TYPES[file.slice(file.lastIndexOf('.') + 1)] ?? 'application/octet-stream';

const run = promisify(execFile);

/** The cartridges written out as `bundles/`, which the shell's bundle registry reads. */
const writeBundles = () => run('pnpm', ['--filter', '@we/template-cartridges', 'build'], { cwd: seedFile.REPO_ROOT });

/**
 * Writes the bundles and every one of the shell's registries once, before anything is served.
 *
 * They are build outputs, not checked in, so a pull that adds or removes a template, a view, a module
 * or a cartridge leaves the last build's copies in place: the app drew without the new one, or failed
 * to import the one that had gone. A full `pnpm build` is not something to need after every pull, and
 * the generators take a couple of seconds, so a dev server runs them as it starts, for every seed. The
 * bundles come first because the bundle registry reads them, WE's own seed's included.
 *
 * And before anything is served: Vite waits for this before it listens. A registry rewritten while
 * the app was booting hot-swapped the stores that import it mid-start, and the new TemplateStore
 * looked for a ThemeStore context the old provider never made — the app failed to start.
 */
async function writeGeneratedOnStart(log) {
  /*
    A cartridge that does not build is logged, not fatal: the registries are written from the bundles
    already on disk, so a typo in one cartridge does not stop the whole app, and saving the fix
    rebuilds it through the watcher.
  */
  try {
    await writeBundles();
  } catch (error) {
    log.error(
      `[we-seed] the cartridges did not build; the registries are written from the bundles on disk:\n${error.stderr || error.message}`,
      { timestamp: true },
    );
  }
  /*
    The registries are fatal. The shell's source imports them, so a server started without them serves
    an app that cannot load, and fixing the cause would not write them until a restart. Refusing to
    start says what is wrong at once.
  */
  try {
    await run(process.execPath, [join(SHELL_DIR, 'scripts/generateRegistries.mjs')], { cwd: SHELL_DIR });
  } catch (error) {
    throw new Error(
      `[we-seed] the shell's registries could not be written, so the app cannot start:\n${error.stderr || error.message}`,
    );
  }
}

/**
 * Keeps a dev server's built-in bundles in step with the cartridges they are written from.
 *
 * A bundle reaches the page through two generated files, and nothing regenerated either: the
 * cartridge is written out as `bundles/<id>.bundle.json` (a build output), and the seed's bundles are
 * copied from there into the shell's `seedBundles.generated.ts`. An edit to a cartridge therefore
 * showed nothing until both were run by hand, and a reload after only the first still drew the old
 * chrome. So, as a chain, each step triggered by the file the one before it writes:
 *
 * 1. A change under the cartridges' sources writes the bundles again
 *    (`pnpm --filter @we/template-cartridges build`).
 * 2. A change to a bundle file regenerates the shell's registry for this seed, and reloads the page.
 *
 * Step 2 also catches a bundle file edited or pulled on its own. Runs one at a time, a moment after
 * the last change, so saving several files builds once. Development only: a build runs the
 * generators itself.
 */
function rebuildBundlesOnChange(server, startUp) {
  const log = server.config.logger;
  const root = seedFile.REPO_ROOT;
  const inside = (file, dir) => file === dir || file.startsWith(dir + sep);
  const isSource = (file) =>
    CARTRIDGE_SOURCES.some((dir) => inside(file, dir)) &&
    // `.md`: a bundle may read prose from a file of its own, such as the Coasys spec map's topics.
    /\.(ts|tsx|json|svg|md)$/.test(file) &&
    !file.includes(`${sep}node_modules${sep}`) &&
    !/\.test\.tsx?$/.test(file);
  const isBundle = (file) =>
    (dirname(file) === BUNDLES_DIR && file.endsWith('.bundle.json')) ||
    (dirname(file) === resolve(BUNDLES_DIR, 'examples') && file.endsWith('.example.json'));

  // Behind the start-up rebuild, so a save during it runs after it. Its failure is reported there.
  let queue = startUp.catch(() => {});
  const timers = new Map();
  /** One step, debounced by name and run after whatever is already running. */
  const schedule = (name, step) => {
    clearTimeout(timers.get(name));
    timers.set(
      name,
      setTimeout(() => {
        queue = queue.then(step).catch((error) => {
          log.error(`[we-seed] ${name} failed:\n${error.stderr || error.message}`, { timestamp: true });
        });
      }, 200),
    );
  };

  const registry = seedFile.generatedPath(join(REGISTRIES_DIR, 'seedBundles.generated.ts'), SHELL_DIR);
  const read = () => (existsSync(registry) ? readFileSync(registry, 'utf8') : '');
  /*
    Reloads only when the registry actually changed. Every save under the templates rewrites the
    bundles, and most of those saves — a view, a fragment no cartridge uses — change nothing in them;
    Vite has already hot-updated the page for those, and a full reload on top would throw away the
    state the hot update kept.
  */
  const regenerate = async () => {
    const before = read();
    await run(process.execPath, [join(SHELL_DIR, 'scripts/generateBundleRegistry.mjs')], { cwd: root });
    if (read() === before) return;
    log.info(`[we-seed] built-in bundles regenerated for ${seedFile.seedLabel()}`, { timestamp: true });
    server.ws.send({ type: 'full-reload' });
  };

  // What changed while the server was down is caught by `writeGeneratedOnStart`.
  server.watcher.add([...CARTRIDGE_SOURCES, BUNDLES_DIR]);
  const onFile = (file) => {
    if (isBundle(file)) schedule('regenerate', regenerate);
    else if (isSource(file)) schedule('bundle', writeBundles);
  };
  for (const event of ['change', 'add', 'unlink']) server.watcher.on(event, onFile);
}

/**
 * The network this build belongs to, `WE_NETWORK`: `dev`, `staging` or `production`. Unset is staging, so a build
 * nobody labelled (a developer's, a preview's) is never taken for a release. It picks the hosting index
 * (`hosting.coasys.app`, `hosting-staging.coasys.app` or `hosting-dev.coasys.app`); see `hosting/network.ts` in `@we/app-shell`.
 */
export function buildNetwork(env = process.env) {
  const network = env.WE_NETWORK || 'staging';
  if (!['dev', 'staging', 'production'].includes(network)) {
    throw new Error(`WE_NETWORK is ${JSON.stringify(network)}: it is dev, staging or production`);
  }
  return network;
}

/**
 * The identity store of each network (coasys/ops `environments/networks.md`): the store's URL and the keys
 * that sign its heads. Staging and dev share the staging store, whose key is the one ad4m's mainnet seed
 * names (`cli/mainnet_seed.json`, `identityStore`). Production's store is `https://store.coasys.id`; its
 * keys are the repository variable `PRODUCTION_IDENTITY_STORE_KEYS`, which no file here carries, so a
 * production build is given them (see `identityStore`).
 */
export const IDENTITY_STORES = Object.freeze({
  staging: Object.freeze({
    url: 'https://store.ad4m.dev',
    keys: Object.freeze(['z6MkhPbF9K34GSKpCo9n7XVdAoCctP2Kw7SNJeRWLx7bu9Fj']),
  }),
  dev: Object.freeze({
    url: 'https://store.ad4m.dev',
    keys: Object.freeze(['z6MkhPbF9K34GSKpCo9n7XVdAoCctP2Kw7SNJeRWLx7bu9Fj']),
  }),
  production: Object.freeze({ url: 'https://store.coasys.id', keys: Object.freeze([]) }),
});

/**
 * The identity store a browser of this build uses: its network's ({@link IDENTITY_STORES}), or the one
 * `AD4M_IDENTITY_STORE_URL` and `AD4M_IDENTITY_STORE_KEYS` (comma-separated) name, the settings the
 * executor's own CLI and the phone and desktop builds read. `null` where no key is known: a store
 * without its signing keys cannot be trusted, so a production build given none links no browser
 * (and says so) rather than carry a key nobody checked.
 */
export function identityStore(env = process.env, network = buildNetwork(env)) {
  const named = (env.AD4M_IDENTITY_STORE_KEYS ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter(Boolean);
  const base = IDENTITY_STORES[network];
  const url = (env.AD4M_IDENTITY_STORE_URL || base.url).replace(/\/+$/, '');
  // Keys of one store are never carried to another: a store of the build's own naming brings its keys.
  const keys = named.length ? named : env.AD4M_IDENTITY_STORE_URL ? [] : [...base.keys];
  if (!keys.length) {
    console.warn(
      `[we] No identity store keys for the ${network} build: browsers of it cannot be linked. Set AD4M_IDENTITY_STORE_KEYS.`,
    );
    return null;
  }
  return { url, keys };
}

/**
 * Whether a build has developer features: always while serving, and in a build only when asked for.
 * An explicit `WE_DEV_FEATURES=false` turns them off while serving too, to look at what ships.
 */
export function devFeatures(command, env = process.env) {
  if (env.WE_DEV_FEATURES === 'true') return true;
  if (env.WE_DEV_FEATURES === 'false') return false;
  return command === 'serve';
}

/**
 * The deployment's app before a session, as a build outside the app needs it: the theme its screens
 * before a session are drawn in, and its name and mark. The desktop identity windows and the phone's
 * identity page are built with these (`identityWindowConfig` in `@we/identity-window/vite`), so the
 * page that shows the 12 words looks like the app around it without running any of the app.
 *
 * The same choice `deploymentBase` in `@we/app-shell` makes from the built-in bundles: the app the
 * seed's `host.ui.app` names, else the first seed bundle that brings one; that bundle's base, its
 * first theme, its brand. Read from `bundles/<id>.bundle.json` — data, no cartridge code — and
 * `{}` for a deployment whose app brings no base. The shell's `seedBase.test.ts` holds the two to
 * the same answer.
 */
export function seedBase(seed = seedFile.readSeed(), bundlesDir = BUNDLES_DIR) {
  const bundles = (seed.bundles ?? []).map((id) =>
    JSON.parse(readFileSync(join(bundlesDir, `${id}.bundle.json`), 'utf8')),
  );
  // Under the bundle's id, as the shell lands an app (`bundlePieceId`).
  const appId = (bundle) => (bundle.app ? `${bundle.id}--${bundle.app.id}` : undefined);
  const wanted = seed.host?.ui?.app || bundles.map(appId).find(Boolean);
  const owner = bundles.find((bundle) => appId(bundle) === wanted && bundle.base);
  if (!owner) return {};
  const theme = (owner.themes ?? (owner.theme ? [owner.theme] : []))[0];
  return {
    ...(theme ? { theme: { overrides: theme.overrides ?? {} } } : {}),
    brand: { name: owner.brand?.name || owner.name, ...(owner.brand?.mark ? { mark: owner.brand.mark } : {}) },
  };
}

/**
 * The registry an import names, when it is one of the shell's generated registries: `./X.generated`
 * from inside the registries directory, or `@shared/registries/X.generated` from anywhere.
 */
export function generatedRegistry(source, importer) {
  const aliased = /^@shared\/registries\/([A-Za-z]+\.generated)(\.ts)?$/.exec(source);
  if (aliased) return aliased[1];
  const relative = /^\.\/([A-Za-z]+\.generated)(\.ts)?$/.exec(source);
  if (relative && dirname(importer.split('?')[0]) === REGISTRIES_DIR) return relative[1];
  return null;
}

/** That registry's file for this seed, refusing clearly when the shell was not generated for it. */
export function seedRegistryFile(generated, name) {
  const file = join(generated, `${name}.ts`);
  if (!existsSync(file)) {
    throw new Error(
      `${basename(file)} has not been generated for ${seedFile.seedLabel()}. Generate the shell's registries with the ` +
        'same WE_SEED first (`WE_SEED=… pnpm --filter @we/app-shell build`).',
    );
  }
  return file;
}

/** The same redirect for esbuild (tsup), so the shell's own `dist` agrees with the apps. */
export function weSeedEsbuild() {
  const generated = seedFile.generatedDir(SHELL_DIR);
  return {
    name: 'we-seed',
    setup(build) {
      if (!generated) return;
      build.onResolve({ filter: /\.generated(\.ts)?$/ }, (args) => {
        const name = generatedRegistry(args.path, args.importer);
        return name ? { path: seedRegistryFile(generated, name) } : undefined;
      });
    },
  };
}

export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
