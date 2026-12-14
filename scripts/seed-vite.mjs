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
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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

  return {
    name: 'we-seed',
    enforce: 'pre',
    config(_config, { command }) {
      return {
        resolve: { alias: { '@we/seed-file': seedFile.seedPath() } },
        define: { __WE_DEV_FEATURES__: JSON.stringify(devFeatures(command)) },
      };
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
      const startUp = writeGeneratedOnStart(server.config.logger);
      if (seed.bundles?.length || seed.examples?.length) rebuildBundlesOnChange(server, startUp);
      await startUp;
    },
  };
}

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
