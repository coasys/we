/**
 * Electron Builder Configuration
 *
 * Dynamically loads extraResources from the generated seed configuration.
 * This allows electron-builder to read the build configuration that was
 * generated from we-seed.json by the prebuild script.
 */

import { existsSync, readFileSync } from 'fs';
import { createRequire } from 'module';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// What this build is called and installed as comes from the seed (`desktop`), WE's own by default.
// See `scripts/seed.cjs`.
const seedFile = createRequire(import.meta.url)('../../scripts/seed.cjs');
const desktop = seedFile.desktopOf(seedFile.readSeed());
// Another seed's icon is generated beside this app, not over WE's checked-in one (`@we/brand`).
const seedIconDir = seedFile.generatedDir(__dirname);
const seedIcon = seedIconDir && join(seedIconDir, 'icon.png');
// One file for the package and for the running window, so the two cannot disagree.
const appIcon = seedIcon && existsSync(seedIcon) ? seedIcon : 'build/icon.png';

// Load the generated extraResources configuration
const extraResourcesPath = join(__dirname, 'electron', 'seed-extra-resources.json');
const extraResources = JSON.parse(readFileSync(extraResourcesPath, 'utf8'));

export default {
  /*
    Product first, runtime second — `io.weco.we.tauri` is the counterpart in tauri.conf.json.

    Both hosts are shipped, so they need identifiers that differ: an identifier is what macOS and
    Windows install *by*, so two apps sharing one cannot be installed side by side. The runtime is
    the qualifier rather than the product because the product is the same product either way — the
    old `io.weco.electron` named only the runtime, and left no room to say which app it was.
  */
  appId: `${desktop.appId}.electron`,
  /*
    The packaged app's own package.json `desktopName` (Electron's app_id / WM_CLASS on Linux, and with
    `linux.syncDesktopName` the .desktop file's name and StartupWMClass), per universe like the
    appId: a development, a staging and a production copy would otherwise all be one launcher
    entry. electron-builder merges `extraMetadata` over package.json before it reads `desktopName`.
    package.json keeps production's value, which an unpackaged `electron:dev` run reads.
  */
  extraMetadata: { desktopName: `${desktop.appId}.electron.desktop` },
  // Capitalised, because this is the name a person reads — the window title, the .desktop `Name=`,
  // the macOS bundle. The lowercase spelling is for what a machine reads: `executableName` below,
  // the Rust crate, the `@we/*` scope. Nothing should carry both spellings for the same job.
  productName: desktop.productName,
  // The same 512x512 mark the Tauri build ships, so the two desktop apps are not
  // two different icons. electron-builder derives every other size from it.
  icon: appIcon,
  directories: {
    output: 'dist-electron',
  },
  // Packaging never uploads: a release workflow (WE's electron-package.yaml, ad4m's Coasys build) publishes the files. Without this,
  // electron-builder publishes on its own from a CI run that holds a GitHub token.
  publish: null,
  /*
    `files` governs what goes into app.asar, which serves the MAIN PROCESS ONLY. The renderer is
    not in here: `extraResources` copies the Vite bundle to `resources/app/dist`, and main.js loads
    it from `process.resourcesPath` (see `launcherDir`).

    electron-builder additionally packs everything in `dependencies`, and that is where 311 MB of a
    345 MB download came from — Cesium, three, leaflet and the @we packages, shipped twice over: once
    compiled and tree-shaken into the 12 MB bundle that runs, and once as raw npm packages nothing
    can reach. Only 0.2 MB of the asar was reachable from `electron/*.js`.

    So the renderer's libraries live in `devDependencies`, which electron-builder never packs, and
    `dependencies` holds exactly what the main process imports: electron-context-menu, express, uuid.
    Adding a runtime `import` to electron/*.js therefore means moving that package back into
    `dependencies` — otherwise it resolves in dev and is absent from the package.
  */
  // Not the main process's tests or the stand-in programs they spawn (`electron/fixtures`).
  files: ['dist/**/*', 'electron/**/*', '!electron/**/*.test.js', '!electron/fixtures/**'],
  /*
    `icon` above packages the .desktop entry and the hicolor theme; neither gives a *running window*
    an icon, which on Linux comes from `_NET_WM_ICON` and so from BrowserWindow's own `icon` option.
    That needs the file on disk at runtime, so it is copied in beside the executor and the renderer
    bundle — see `windowIcon()` in electron/main.js, which reads it from `process.resourcesPath`.
  */
  extraResources: [...extraResources, { from: appIcon, to: 'icon.png' }, ...custodySidecar()],
  /*
    Without this the artifact is `WE-0.1.0.AppImage`, naming neither platform nor architecture —
    which stops being merely untidy the moment a second target sits beside it in a release.

    The Tauri host emits the same shape with a `tauri` segment (`WE-0.1.0-tauri-linux-x86_64`),
    written by `apps/we-tauri/scripts/rename-bundle.cjs` because Tauri has no equivalent of this
    template. Electron's carries no qualifier: it is the primary download, and a reader should not
    have to know what a runtime is to pick the right file.
  */
  artifactName: '${productName}-${version}-${os}-${arch}.${ext}',
  mac: {
    category: 'public.app-category.social-networking',
    target: ['dmg', 'zip'],
  },
  linux: {
    target: ['AppImage'],
    // electron-builder 26 defaults the Linux binary name to the sanitized package
    // name rather than productName, which for a scoped name (@we/app-electron)
    // becomes "@weapp-electron" and is rejected as an unsafe file path.
    executableName: machineName(desktop.productName),
    // Name the .desktop entry (and its StartupWMClass) after package.json's
    // desktopName, which is also what Electron reports as its own app_id/WM_CLASS —
    // otherwise a desktop environment cannot link the running window to the launcher.
    syncDesktopName: true,
  },
};

/**
 * The custody sidecar, beside the executor (`custodyBinary` in electron/main.js), built by
 * `scripts/build-custody.mjs` before packaging. None on Windows, where the app runs without identity.
 */
function custodySidecar() {
  if (process.platform === 'win32') return [];
  return [{ from: join(__dirname, '.custody', 'ad4m-custody'), to: 'ad4m-custody' }];
}

/** The spelling a machine reads — `WE` → `we`, `Coasys` → `coasys`. */
function machineName(productName) {
  return productName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
