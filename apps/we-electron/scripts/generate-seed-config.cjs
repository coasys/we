#!/usr/bin/env node

/**
 * Electron Seed Configuration Generator
 *
 * Reads we-seed.json and generates:
 * 1. Port mappings for production Express servers
 * 2. extraResources configuration for package.json
 * 3. Express server setup code for main.js
 * 4. Runtime settings the main process needs before any window exists (the executor's data path)
 *
 * This ensures a single source of truth (the seed file) for all platform configurations.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

// Paths
const WORKSPACE_ROOT = path.resolve(__dirname, '../../..');
// The seed this build is for: `WE_SEED`, or WE's own `we-seed.json`. See `scripts/seed.cjs`.
const SEED_FILE = require('../../../scripts/seed.cjs').seedPath();
const OUTPUT_DIR = path.join(__dirname, '../electron');
const PORT_MAP_FILE = path.join(OUTPUT_DIR, 'seed-port-map.json');
const EXTRA_RESOURCES_FILE = path.join(OUTPUT_DIR, 'seed-extra-resources.json');
const RUNTIME_FILE = path.join(OUTPUT_DIR, 'seed-runtime.json');
const CSP_FILE = path.join(OUTPUT_DIR, 'seed-csp.json');

/** Another seed's rendered window icon, when `@we/brand` has made one — WE's own is `build/icon.png`. */
function seedWindowIcon() {
  const dir = require('../../../scripts/seed.cjs').generatedDir(path.join(__dirname, '..'));
  const icon = dir && path.join(dir, 'icon.png');
  return icon && fs.existsSync(icon) ? icon : null;
}

function main() {
  console.log('🔧 Generating Electron seed configuration...\n');

  // Read seed file
  if (!fs.existsSync(SEED_FILE)) {
    console.error(`❌ Seed file not found: ${SEED_FILE}`);
    process.exit(1);
  }

  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));

  // Determine if we have apps
  const hasApps = seed.apps && seed.apps.length > 0;

  if (!hasApps) {
    console.log('ℹ️  No apps defined - native WE app mode (no embedded apps)\n');
  } else {
    console.log(`📦 Found ${seed.apps.length} apps in seed file:`);
    seed.apps.forEach((app, i) => {
      console.log(`   ${i + 1}. ${app.name} (${app.id})`);
    });
    console.log();
  }

  // Get base port from seed file or use default
  const BASE_PORT = seed.electron?.basePort || 8080;

  // Generate port mappings (only if there are apps)
  const portMap = {};
  if (hasApps) {
    seed.apps.forEach((app, index) => {
      portMap[app.id] = BASE_PORT + index;
    });

    console.log('🔌 Port assignments:');
    Object.entries(portMap).forEach(([id, port]) => {
      console.log(`   ${id}: ${port}`);
    });
    console.log();
  }

  // Generate extraResources configuration for apps
  const extraResources = hasApps
    ? seed.apps.map((app) => {
        // Resolve the dist path relative to workspace root
        const distPath = path.isAbsolute(app.paths.dist) ? app.paths.dist : path.join(WORKSPACE_ROOT, app.paths.dist);

        // Make it relative to we-electron directory for package.json
        const relativeFromElectron = path.relative(path.join(__dirname, '..'), distPath);

        return {
          from: relativeFromElectron,
          to: app.id, // Use app ID as the resource folder name
          filter: ['**/*'],
        };
      })
    : [];

  // Add static resources from seed file configuration
  const staticResources = [];

  // Add we-electron app dist if specified in seed
  if (seed.electron?.appDistPath) {
    staticResources.push({
      from: seed.electron.appDistPath,
      to: 'app/dist',
      filter: ['**/*'],
    });
  }

  // The AD4M executor, chosen where every caller chooses it: AD4M_EXECUTOR, the seed's own
  // `ad4m.executorPath`, or the pinned commit's cached download. See scripts/ad4m-executor.mjs.
  const executorPath = execFileSync(
    process.execPath,
    [path.join(WORKSPACE_ROOT, 'scripts/ad4m-executor.mjs'), '--path'],
    {
      encoding: 'utf8',
    },
  ).trim();
  staticResources.push({ from: executorPath, to: 'ad4m-executor' });

  // Merge static and generated resources
  const allExtraResources = [...staticResources, ...extraResources];

  console.log('📁 extraResources configuration:');
  allExtraResources.forEach((resource) => {
    console.log(`   ${resource.from} → ${resource.to}`);
  });
  console.log();

  // Ensure output directory exists
  if (!fs.existsSync(OUTPUT_DIR)) {
    fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  }

  // Write port map
  fs.writeFileSync(PORT_MAP_FILE, JSON.stringify(portMap, null, 2) + '\n', 'utf8');
  console.log(`✅ Port map written to: ${path.relative(process.cwd(), PORT_MAP_FILE)}`);

  // Write extraResources
  fs.writeFileSync(EXTRA_RESOURCES_FILE, JSON.stringify(allExtraResources, null, 2) + '\n', 'utf8');
  console.log(`✅ extraResources written to: ${path.relative(process.cwd(), EXTRA_RESOURCES_FILE)}`);

  // Write runtime settings. Separate from the port map because the main process needs these
  // before any window (or renderer, or seed loader) exists — it starts the executor first.
  const runtime = {
    // The seed's, on this build's universe: a staging app keeps its own executor data folder.
    ad4mDataPath: require('../../../scripts/seed.cjs').ad4mDataPathOf(seed),
    // The universe this build belongs to: its custody sidecar's folder and secret-store names.
    universe: require('../../../scripts/seed.cjs').universeOf(),
    // The port the packaged app serves its UI on, which is also its localStorage origin: one per
    // universe (production 9080, staging 9081, development 9082), so the copies on one machine do not
    // fight over it. Read by `launcherPort` in electron/main.js.
    launcherPort: require('../../../scripts/seed.cjs').launcherPortOf(),
    // A development run keeps its config (the account registry) under the product's name, which
    // is the packaged app's, so each universe's app has its own.
    productName: require('../../../scripts/seed.cjs').desktopOf(seed).productName,
    // Development only: another seed's window icon, as `@we/brand` rendered it. A packaged build
    // copies the same file in beside the executor (electron-builder.config.js), so the two agree.
    ...(seedWindowIcon() ? { windowIcon: seedWindowIcon() } : {}),
    // Carried through for **development** runs. Packaged builds get the binary copied in as an
    // extraResource above and read it from `resourcesPath`, but an unpackaged run has to find it in
    // the workspace — and until this was here it did so from a path hardcoded in `main.js`, so a
    // seed pointing `executorPath` at a different checkout was silently ignored and the app went on
    // running whichever executor happened to be built next door. Absolute, because the main process
    // resolves it relative to nothing it can rely on.
    ad4mExecutorPath: executorPath,
    // Development only, like the executor path: where each app's own dev server runs. The renderer
    // loads an app from there in development, so the main process has to trust the same address —
    // see `trustedOrigins` in electron/navigationPolicy.js.
    ...(hasApps ? { appDevServers: seed.apps.map((app) => app.paths.devServer).filter(Boolean) } : {}),
    // Development only, like the executor path: the main process hands the renderer the local
    // server link language build from this checkout, so it can be tried before the node's seed
    // ships one. See `get-dev-link-language-bundle` in main.js.
    ...(seed.ad4m?.repoPath
      ? {
          ad4mRepoPath: path.isAbsolute(seed.ad4m.repoPath)
            ? seed.ad4m.repoPath
            : path.join(WORKSPACE_ROOT, seed.ad4m.repoPath),
        }
      : {}),
  };
  fs.writeFileSync(RUNTIME_FILE, JSON.stringify(runtime, null, 2) + '\n', 'utf8');
  console.log(`✅ Runtime settings written to: ${path.relative(process.cwd(), RUNTIME_FILE)}`);
  console.log(`   AD4M data path: ${runtime.ad4mDataPath}`);
  if (runtime.ad4mExecutorPath) console.log(`   AD4M executor:  ${runtime.ad4mExecutorPath}`);

  // Generate Express server setup code (only if there are apps)
  const serverSetupCode = hasApps ? generateServerSetupCode(seed.apps, portMap) : generateEmptyServerSetupCode();
  const SERVER_SETUP_FILE = path.join(OUTPUT_DIR, 'seed-servers.js');

  fs.writeFileSync(SERVER_SETUP_FILE, serverSetupCode, 'utf8');
  console.log(`✅ Server setup code written to: ${path.relative(process.cwd(), SERVER_SETUP_FILE)}`);

  // Format generated files with Prettier to avoid noisy git diffs
  formatGeneratedFiles([PORT_MAP_FILE, EXTRA_RESOURCES_FILE, RUNTIME_FILE, SERVER_SETUP_FILE]);

  console.log('\n✨ Seed configuration generated successfully!');
  console.log('\n📝 Next steps:');
  console.log('   1. The extraResources in package.json build config will be read from seed-extra-resources.json');
  console.log('   2. Import setupSeedServers() from ./seed-servers.js in main.js and call it');
  console.log('   3. Build with: pnpm electron:build');
}

function formatGeneratedFiles(files) {
  try {
    const filePaths = files.map((f) => path.relative(WORKSPACE_ROOT, f)).join(' ');
    execSync(`npx prettier --write ${filePaths}`, { cwd: WORKSPACE_ROOT, stdio: 'ignore' });
    console.log('✅ Formatted generated files with Prettier');
  } catch {
    // Prettier not available or failed — not critical
    console.warn('⚠️  Could not format generated files with Prettier (non-critical)');
  }
}

function generateServerSetupCode(apps, portMap) {
  return `/**
 * Auto-generated Seed Server Setup
 * 
 * This file is generated by scripts/generate-seed-config.js
 * Do not edit manually - changes will be overwritten!
 * 
 * Sets up Express servers for each app defined in we-seed.json
 */

import { app } from 'electron';
import express from 'express';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Setup Express servers for all apps from seed configuration
 * 
 * In development: Serves from dist paths in workspace
 * In production: Serves from bundled resources
 * 
 * @returns {Array} Array of Express server instances
 */
export function setupSeedServers() {
  const servers = [];

${apps
  .map((appConfig) => {
    const port = portMap[appConfig.id];
    return `  // ${appConfig.name} (${appConfig.id})
  const ${appConfig.id}Dir = app.isPackaged
    ? join(process.resourcesPath, '${appConfig.id}')
    : join(__dirname, '..', '..', '..', '${appConfig.paths.dist}');

  if (existsSync(${appConfig.id}Dir)) {
    console.log('📦 Starting ${appConfig.name} server on http://localhost:${port}');
    console.log('   Serving from:', ${appConfig.id}Dir);

    const ${appConfig.id}App = express();
    ${appConfig.id}App.use(express.static(${appConfig.id}Dir, {
      setHeaders: (res) => {
        res.removeHeader('X-Frame-Options');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      },
    }));
    
    // Fallback to index.html for SPA routing
    ${appConfig.id}App.use((req, res) => {
      res.sendFile(join(${appConfig.id}Dir, 'index.html'));
    });
    
    const ${appConfig.id}Server = ${appConfig.id}App.listen(${port}, () => {
      console.log('   ✓ ${appConfig.name} server listening on port ${port}');
    });
    
    servers.push(${appConfig.id}Server);
  } else {
    console.warn('⚠️  ${appConfig.name} directory not found at:', ${appConfig.id}Dir);
  }
`;
  })
  .join('\n')}
  return servers;
}
`;
}

function generateEmptyServerSetupCode() {
  return `/**
 * Auto-generated Seed Server Setup
 * 
 * This file is generated by scripts/generate-seed-config.js
 * Do not edit manually - changes will be overwritten!
 * 
 * Empty setup - no embedded apps in native WE mode
 */

/**
 * Setup Express servers for all apps from seed configuration
 * 
 * @returns {Array} Empty array (no embedded apps)
 */
export function setupSeedServers() {
  // No embedded apps in native WE mode
  return [];
}
`;
}

/**
 * The Content-Security-Policy, built by `@we/csp` — the same builder the web and Tauri builds use —
 * from the seed's content sources, for main.js to set as a header. See `contentSecurityPolicy` there
 * for why it is built here rather than at runtime.
 */
async function writeContentSecurityPolicy() {
  const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
  const { buildContentSecurityPolicy } = await import('@we/csp');
  const policies = {
    production: buildContentSecurityPolicy({ host: 'electron', dev: false, seed }),
    development: buildContentSecurityPolicy({ host: 'electron', dev: true, seed }),
  };
  fs.writeFileSync(CSP_FILE, JSON.stringify(policies, null, 2) + '\n', 'utf8');
  console.log(`✅ Content-Security-Policy written to: ${path.relative(process.cwd(), CSP_FILE)}`);
}

// Run
main();
writeContentSecurityPolicy().catch((error) => {
  console.error(`❌ ${error.message}`);
  process.exit(1);
});
