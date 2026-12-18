#!/usr/bin/env node

/**
 * WE Seed File Validator
 *
 * Validates the we-seed.json configuration file for correctness.
 * Checks JSON syntax, required fields, and path existence.
 *
 * Usage: pnpm validate:seed
 */

const fs = require('fs');
const path = require('path');

const WORKSPACE_ROOT = path.resolve(__dirname, '..');
// The seed this run is for: `WE_SEED`, or WE's own `we-seed.json`. See `scripts/seed.cjs`.
const SEED_FILE = require('./seed.cjs').seedPath();

/** An https URL that is only an origin: a host, maybe a port; no credentials, path, query or fragment. */
function isHttpsOrigin(value) {
  if (typeof value !== 'string' || /\s/.test(value) || /[?#]/.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !!url.hostname &&
      !url.username &&
      !url.password &&
      (url.pathname === '/' || url.pathname === '') &&
      !value.slice('https://'.length).includes('/')
    );
  } catch {
    return false;
  }
}

let errors = [];
let warnings = [];

function error(message) {
  errors.push(message);
  console.error(`❌ ${message}`);
}

function warn(message) {
  warnings.push(message);
  console.warn(`⚠️  ${message}`);
}

function info(message) {
  console.log(`ℹ️  ${message}`);
}

function success(message) {
  console.log(`✅ ${message}`);
}

/** `<section>.icon`, when set: an SVG that exists, relative to the repository root. */
function checkIcon(section, icon) {
  if (typeof icon !== 'string') return;
  if (!icon.endsWith('.svg')) error(`${section}.icon must be an SVG file, got: ${icon}`);
  else if (!fs.existsSync(path.resolve(WORKSPACE_ROOT, icon)))
    error(`${section}.icon not found: ${icon} (relative to the repository root)`);
}

function main() {
  console.log('🔍 Validating we-seed.json...\n');

  // Check file exists
  if (!fs.existsSync(SEED_FILE)) {
    error(`Seed file not found: ${SEED_FILE}`);
    process.exit(1);
  }

  // Parse JSON
  let seed;
  try {
    seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    success('Valid JSON syntax');
  } catch (err) {
    error(`Invalid JSON: ${err.message}`);
    process.exit(1);
  }

  // Validate structure
  console.log('\n📋 Checking required fields...');

  if (!seed.project) {
    error('Missing required field: project');
  } else {
    success('project defined');
  }

  if (!seed.ad4m) {
    error('Missing required field: ad4m');
  } else {
    if (seed.ad4m.executorPath) {
      info(`ad4m.executorPath names a build of its own; without it the pinned executor runs`);
    }

    if (!seed.ad4m.repoPath) {
      warn('Missing ad4m.repoPath - Tauri Cargo.toml generation will fail');
    } else {
      success('ad4m.repoPath defined');
    }

    // Always report the effective path. Pointing it away from the default is a data migration,
    // not a preference — an existing agent does not follow, and a desktop build would come up
    // empty with no error. Cheaper to notice here than after losing a day's spaces.
    const dataPath = seed.ad4m.dataPath || '~/.ad4m';
    if (!seed.ad4m.dataPath) {
      success('ad4m.dataPath not set - defaulting to ~/.ad4m (shared with the ADAM launcher)');
    } else if (dataPath === '~/.ad4m') {
      success('ad4m.dataPath is ~/.ad4m (shared with the ADAM launcher)');
    } else {
      warn(
        `ad4m.dataPath is ${dataPath}, not the default ~/.ad4m — desktop builds will use a ` +
          `separate agent store. An agent already in ~/.ad4m will NOT be visible there.`,
      );
    }

    // The URL is baked into every space published through it, so a typo is permanent for that
    // space: its members would sync against nothing.
    if (seed.ad4m.linkServerUrl) {
      if (!/^https?:\/\/[^\s/]+/.test(seed.ad4m.linkServerUrl)) {
        error(`ad4m.linkServerUrl must be an http(s) URL, got: ${seed.ad4m.linkServerUrl}`);
      } else {
        success(`ad4m.linkServerUrl is ${seed.ad4m.linkServerUrl} (server link language offered for shared spaces)`);
      }
    }
  }

  // The host list reads `<platformApiUrl>/v1/index/hosts`, so the value is an origin and nothing more.
  if (seed.platformApiUrl !== undefined) {
    if (!isHttpsOrigin(seed.platformApiUrl)) {
      error(`platformApiUrl must be an https origin with no path, got: ${seed.platformApiUrl}`);
    } else {
      success(`platformApiUrl is ${seed.platformApiUrl} (the host list reads the hosting index there)`);
    }
  }

  if (seed.hostingIndex !== undefined) {
    const index = seed.hostingIndex;
    if (typeof index !== 'object' || index === null || Array.isArray(index)) {
      error('Invalid field: hostingIndex (must be an object of development, staging and production addresses)');
    } else {
      // The addresses themselves are checked below, by `seedSources` (`@we/csp`): the same rule
      // the app's index client applies.
      for (const network of Object.keys(index)) {
        if (!['development', 'staging', 'production'].includes(network)) {
          error(`hostingIndex.${network}: the networks are development, staging and production`);
        }
      }
    }
  }

  if (
    seed.hostingIndexUnit !== undefined &&
    (typeof seed.hostingIndexUnit !== 'string' || !seed.hostingIndexUnit.trim())
  ) {
    error('Invalid field: hostingIndexUnit (must be a non-empty string, such as "HF")');
  }

  if (seed.desktop !== undefined) {
    const desktop = seed.desktop;
    if (typeof desktop !== 'object' || desktop === null || Array.isArray(desktop)) {
      error('Invalid field: desktop (must be an object of productName, appId, tauriId and icon)');
    } else {
      for (const key of ['productName', 'appId', 'tauriId', 'icon']) {
        if (desktop[key] !== undefined && (typeof desktop[key] !== 'string' || !desktop[key].trim())) {
          error(`desktop.${key} must be a non-empty string`);
        }
      }
      // An identifier is what the OS installs by, so it has to look like one.
      for (const key of ['appId', 'tauriId']) {
        if (typeof desktop[key] === 'string' && !/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/i.test(desktop[key])) {
          error(`desktop.${key} must be a reverse-domain identifier such as io.example.app, got: ${desktop[key]}`);
        }
      }
      checkIcon('desktop', desktop.icon);
      if (desktop.productName && seed.ad4m && !seed.ad4m.dataPath) {
        warn(
          `desktop.productName is ${desktop.productName} but ad4m.dataPath is unset, so it shares WE's ~/.ad4m — ` +
            'set its own unless the two builds should share one executor database',
        );
      }
    }
  }

  if (seed.mobile !== undefined) {
    const mobile = seed.mobile;
    if (typeof mobile !== 'object' || mobile === null || Array.isArray(mobile)) {
      error('Invalid field: mobile (must be an object of productName, appId and icon)');
    } else {
      for (const key of ['productName', 'appId', 'icon']) {
        if (mobile[key] !== undefined && (typeof mobile[key] !== 'string' || !mobile[key].trim())) {
          error(`mobile.${key} must be a non-empty string`);
        }
      }
      // Android's rule for an application id: two or more parts, each starting with a letter.
      if (typeof mobile.appId === 'string' && !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/i.test(mobile.appId)) {
        error(`mobile.appId must be an Android application id such as io.example.app, got: ${mobile.appId}`);
      }
      checkIcon('mobile', mobile.icon);
    }
  }

  if (!seed.apps || !Array.isArray(seed.apps)) {
    error('Missing or invalid field: apps (must be array)');
  } else if (seed.apps.length === 0) {
    info('No apps defined - native WE app mode (template switching enabled)');
    success('Apps array is valid (empty for native mode)');
  } else {
    success(`Found ${seed.apps.length} app(s)`);
  }

  // Validate modules — the list `generate-modules` bundles from.
  console.log('\n🧩 Validating modules...');
  if (seed.modules === undefined) {
    info('No modules declared - the build ships none');
  } else if (!Array.isArray(seed.modules)) {
    error('Invalid field: modules (must be an array of ids or { id, package?, enabled? } entries)');
  } else {
    const moduleIds = new Set();
    seed.modules.forEach((entry, index) => {
      const module = typeof entry === 'string' ? { id: entry } : entry;
      if (!module || typeof module.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(module.id)) {
        error(
          `  Module ${index + 1}: needs an id of lower-case letters, digits and dashes (got ${JSON.stringify(entry)})`,
        );
        return;
      }
      if (moduleIds.has(module.id)) error(`  Module ${index + 1}: Duplicate module id '${module.id}'`);
      moduleIds.add(module.id);
      if (module.package !== undefined && typeof module.package !== 'string') {
        error(`  Module '${module.id}': package must be a string`);
      }
      if (module.enabled !== undefined && typeof module.enabled !== 'boolean') {
        error(`  Module '${module.id}': enabled must be a boolean`);
      }
      const pkg = module.package || `@we/module-${module.id}`;
      const installed = fs.existsSync(path.join(__dirname, '..', 'packages', 'app-shell', 'node_modules', pkg));
      if (!installed) {
        warn(
          `  Module '${module.id}': package ${pkg} is not installed for @we/app-shell — the build will fail until it is`,
        );
      }
    });
    if (seed.modules.length) success(`Found ${seed.modules.length} module(s): ${[...moduleIds].join(', ')}`);
  }

  // Validate elements — custom elements from libraries the build defines and templates may name.
  if (seed.elements !== undefined) {
    console.log('\n🧱 Validating elements...');
    if (!Array.isArray(seed.elements)) {
      error('Invalid field: elements (must be an array of { package, define?, tags?, manifest? } entries)');
    } else {
      const tags = new Set();
      seed.elements.forEach((entry, index) => {
        if (!entry || typeof entry.package !== 'string' || !entry.package) {
          error(`  Elements ${index + 1}: needs a package`);
          return;
        }
        for (const key of ['define', 'tags']) {
          if (
            entry[key] !== undefined &&
            !(Array.isArray(entry[key]) && entry[key].every((v) => typeof v === 'string'))
          ) {
            error(`  Elements '${entry.package}': ${key} must be a list of strings`);
          }
        }
        for (const tag of entry.tags ?? []) {
          if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(tag))
            error(`  Elements '${entry.package}': "${tag}" is not a custom-element name`);
          else if (tag.startsWith('we-')) error(`  Elements '${entry.package}': "${tag}" is in WE's own namespace`);
          else if (tags.has(tag)) error(`  Elements '${entry.package}': "${tag}" is named twice`);
          tags.add(tag);
        }
        const installed = fs.existsSync(
          path.join(__dirname, '..', 'packages', 'app-shell', 'node_modules', entry.package),
        );
        if (!installed) {
          warn(`  Elements '${entry.package}': not installed for @we/app-shell — the build will fail until it is`);
        }
      });
      if (seed.elements.length) success(`Found ${seed.elements.length} element package(s)`);
    }
  }

  // Validate each app
  console.log('\n📦 Validating apps...');

  const appIds = new Set();
  const appPorts = new Set();

  seed.apps.forEach((app, index) => {
    console.log(`\n  App ${index + 1}: ${app.name || '<unnamed>'}`);

    if (!app.id) {
      error(`  App ${index + 1}: Missing required field 'id'`);
    } else {
      if (appIds.has(app.id)) {
        error(`  App ${index + 1}: Duplicate app id '${app.id}'`);
      }
      appIds.add(app.id);
      info(`  ID: ${app.id}`);
    }

    // What the app itself requires of an entry. It stops at the first seed it cannot use, before any
    // feature module registers, so one incomplete app here would leave the deployment without calls,
    // notes or the globe. See `validateSeedForLauncher` in packages/app-shell/src/shared/integrationComposer.ts.
    for (const field of ['name', 'icon']) {
      if (typeof app[field] !== 'string' || !app[field].trim()) {
        error(`  App ${index + 1}: Missing required field '${field}'`);
      }
    }
    if (!Array.isArray(app.capabilities)) {
      error(`  App ${index + 1}: Missing required field 'capabilities' (a list, which may be empty)`);
    }

    if (!app.paths) {
      error(`  App ${index + 1}: Missing required field 'paths'`);
    } else {
      if (!app.paths.projectRoot) {
        error(`  App ${index + 1}: Missing required field 'paths.projectRoot'`);
      }

      if (!app.paths.dist) {
        error(`  App ${index + 1}: Missing required field 'paths.dist'`);
      } else {
        info(`  Dist path: ${app.paths.dist}`);
      }

      if (app.paths.devServer && app.paths.devServer.port) {
        if (appPorts.has(app.paths.devServer.port)) {
          error(`  App ${index + 1}: Duplicate dev server port ${app.paths.devServer.port}`);
        }
        appPorts.add(app.paths.devServer.port);
      }
    }
  });

  // Check paths exist
  console.log('\n📁 Checking paths...');

  if (seed.ad4m && seed.ad4m.executorPath) {
    const executorPath = path.isAbsolute(seed.ad4m.executorPath)
      ? seed.ad4m.executorPath
      : path.resolve(WORKSPACE_ROOT, seed.ad4m.executorPath);

    if (fs.existsSync(executorPath)) {
      success(`AD4M executor found at ${seed.ad4m.executorPath}`);
    } else {
      warn(`AD4M executor not found at ${seed.ad4m.executorPath}`);
      info('  Build it there, or remove ad4m.executorPath to run the pinned one (pnpm ad4m:executor)');
    }
  }

  if (seed.ad4m && seed.ad4m.repoPath) {
    const repoPath = path.isAbsolute(seed.ad4m.repoPath)
      ? seed.ad4m.repoPath
      : path.resolve(WORKSPACE_ROOT, seed.ad4m.repoPath);

    if (fs.existsSync(repoPath)) {
      success(`AD4M repo found at ${seed.ad4m.repoPath}`);
    } else {
      warn(`AD4M repo not found at ${seed.ad4m.repoPath} - only the Tauri build needs it`);
    }
  }

  seed.apps.forEach((app) => {
    if (app.paths && app.paths.dist) {
      const distPath = path.isAbsolute(app.paths.dist) ? app.paths.dist : path.resolve(WORKSPACE_ROOT, app.paths.dist);

      if (fs.existsSync(distPath)) {
        success(`${app.name} dist found at ${app.paths.dist}`);
      } else {
        warn(`${app.name} dist not found at ${app.paths.dist}`);
        if (app.commands && app.commands.build) {
          info(`  Build with: cd ${app.paths.projectRoot} && ${app.commands.build}`);
        }
      }
    }
  });

  validateSpaceStarter(seed);
  validateBundles(seed);
  validateExamples(seed);

  /*
    Content sources: the same check the build makes, so a bad entry fails here first.

    Imported by path rather than as a dependency of the root. A workspace dependency on the root
    project moves the root's `prepare` — which builds `@we/cli` — after that package in pnpm's
    install order, and every package linked before it is left without a `we-build` binary, so a
    fresh install (CI's) cannot build anything.
  */
  return import(require('url').pathToFileURL(path.join(WORKSPACE_ROOT, 'packages/csp/src/index.js')).href)
    .then(({ seedSources }) => {
      try {
        seedSources(seed);
        if (seed.contentSecurity) success('contentSecurity sources are valid origins');
        if (seed.hostingIndex) success('hostingIndex addresses are valid');
      } catch (e) {
        error(e.message);
      }
    })
    .then(summarise);
}

/*
  The space starter: what every new space begins with.

  The same checks `starterProblems` makes in the app (packages/schema-system/shared/src/spaceStarter.ts),
  reading the manifest from its source files rather than importing it, so this script keeps running
  under plain node. A starter that would half-apply at a create press fails here instead.
*/
/** The space templates (not sections) the named bundles bring, by the id an install gives them. */
function bundleSpaceTemplates(ids) {
  if (!Array.isArray(ids)) return [];
  return ids.flatMap((id) => {
    try {
      const bundle = JSON.parse(fs.readFileSync(path.join(WORKSPACE_ROOT, 'bundles', `${id}.bundle.json`), 'utf8'));
      return (bundle.templates || []).filter((t) => t.meta?.role !== 'view').map((t) => `${id}--${t.id}`);
    } catch {
      return [];
    }
  });
}

function validateSpaceStarter(seed) {
  const starters = seed.spaceStarters;
  if (!starters) return;
  console.log('\n🌱 Checking the space starters...');
  if (!Array.isArray(starters)) {
    error('spaceStarters: must be a list, the first being what a new space gets');
    return;
  }

  const manifestDir = path.join(WORKSPACE_ROOT, 'packages/entities/src/manifest');
  const entityExists = (name) => fs.existsSync(path.join(manifestDir, `${name}.ts`));
  const spaceSource = fs.readFileSync(path.join(manifestDir, 'Space.ts'), 'utf8');
  const spaceFields = new Set(
    [...spaceSource.matchAll(/^\s{6}(\w+): \{\s*$|^\s{6}(\w+): \{ type:|^\s{6}(\w+): \{ target:/gm)].map(
      (m) => m[1] || m[2] || m[3],
    ),
  );
  const identity = new Set(['uuid', 'url', 'name', 'description', 'discovery', 'avatar', 'coverImage']);
  // The seed's own templates, and the space templates its bundles bring — under the id an install gives
  // them (`<bundle>--<template>`, as `bundlePieceId` writes it). A bundle that cannot be read is
  // reported by the bundle check; here it simply brings nothing.
  const templates = new Set([...(seed.templates || []), ...bundleSpaceTemplates(seed.bundles)]);
  const modules = new Set((seed.modules || []).map((m) => (typeof m === 'string' ? m : m.id)));
  // A string that is exactly `$<name>` is a reference; see packages/schema-system/shared/src/spaceStarter.ts.
  const refOf = (v) => (typeof v === 'string' ? (/^\$([A-Za-z_][\w-]*)$/.exec(v) || [])[1] || null : null);
  const refsIn = (v) => (Array.isArray(v) ? v : [v]).map(refOf).filter(Boolean);
  const isRefValue = (v) => refOf(v) !== null || (Array.isArray(v) && v.length > 0 && v.every((x) => refOf(x)));
  const placeholdersIn = (v) =>
    typeof v === 'string'
      ? [...v.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((m) => m[1])
      : Array.isArray(v)
        ? v.flatMap(placeholdersIn)
        : v && typeof v === 'object'
          ? Object.values(v).flatMap(placeholdersIn)
          : [];
  const knownPlaceholders = new Set(['space.name', 'space.description']);
  const ids = new Set();
  // STARTER_KEYS in @we/schema-shared's spaceStarter.ts, copied because this runs before any build;
  // app-shell's spaceStarter test fails when the two differ.
  const starterKeys = new Set([
    'id',
    'name',
    'description',
    'icon',
    'settings',
    'records',
    'landmarks',
    'policy',
    'input',
    'template',
  ]);

  starters.forEach((starter, n) => {
    const p = `spaceStarters[${n}]`;
    const before = errors.length;
    if (!starter.id) error(`${p}: needs an id`);
    else if (ids.has(starter.id)) error(`${p}.id is used twice: ${starter.id}`);
    ids.add(starter.id);
    // A key nothing reads is a starter that silently does less than it says.
    for (const key of Object.keys(starter)) {
      if (!starterKeys.has(key)) error(`${p}.${key} is not part of a starter (${[...starterKeys].join(', ')})`);
    }

    for (const key of Object.keys(starter.settings || {})) {
      if (identity.has(key)) error(`${p}.settings.${key} is the space's identity, not a setting`);
      else if (!spaceFields.has(key)) error(`${p}.settings.${key} is not a Space field`);
    }
    const template = (starter.settings || {}).defaultTemplateId;
    if (typeof template === 'string' && !templates.has(template)) {
      error(`${p}.settings.defaultTemplateId names a template the seed does not bundle: ${template}`);
    }
    if (starter.template !== undefined && !templates.has(starter.template)) {
      error(`${p}.template names a template the seed does not bundle: ${starter.template}`);
    }
    for (const id of (starter.settings || {}).enabledModules || []) {
      if (!modules.has(id)) error(`${p}.settings.enabledModules names a module the seed does not ship: ${id}`);
    }

    const defined = new Set(['root', 'space']);
    const stateSlugs = new Set(
      (starter.records || []).filter((r) => r.entity === 'TaskState').map((r) => String((r.fields || {}).slug || '')),
    );
    (starter.records || []).forEach((record, index) => {
      const at = `${p}.records[${index}]`;
      // A module's entity lives in its module, not the core manifest — say so rather than refuse it.
      if (!entityExists(record.entity)) warn(`${at}.entity is not a core entity: ${record.entity}`);
      if (record.in === null) {
        error(`${at}.in is null — leave it out for a record nothing contains`);
      } else if (record.in !== undefined) {
        const container = refOf(record.in);
        if (!container || container === 'space' || !defined.has(container)) {
          error(`${at}.in must name $root or an earlier record's $id: ${record.in}`);
        }
      }
      for (const [name, value] of Object.entries(record.fields || {})) {
        for (const ref of refsIn(value)) {
          if (!defined.has(ref)) error(`${at}.fields.${name} refers to $${ref}, which no earlier record defines`);
        }
        for (const key of placeholdersIn(value)) {
          if (!knownPlaceholders.has(key)) error(`${at}.fields.${name} has an unknown placeholder: {{${key}}}`);
        }
      }
      const fields = record.fields || {};
      if (
        record.entity === 'CollectionBlock' &&
        fields.kind === 'column' &&
        typeof fields.slug === 'string' &&
        fields.slug
      ) {
        if (!stateSlugs.has(fields.slug))
          error(`${at} is a column for a task state the starter does not define: ${fields.slug}`);
      }
      if (record.$id !== undefined) {
        if (defined.has(record.$id)) error(`${at}.$id is used twice: ${record.$id}`);
        defined.add(record.$id);
      }
    });
    for (const [name, value] of Object.entries(starter.settings || {})) {
      if (!isRefValue(value)) continue;
      for (const ref of refsIn(value)) {
        if (!defined.has(ref)) error(`${p}.settings.${name} refers to $${ref}, which no record defines`);
      }
    }
    for (const [name, ref] of Object.entries(starter.landmarks || {})) {
      const target = refOf(ref);
      if (!target || target === 'root' || target === 'space' || !defined.has(target))
        error(`${p}.landmarks.${name} must name a record's $id: ${ref}`);
    }
    if (starter.policy !== undefined && !['open', 'community'].includes(starter.policy))
      error(`${p}.policy must be "open" or "community": ${JSON.stringify(starter.policy)}`);
    if (errors.length === before) success(`space starter "${starter.id}" is valid`);
    /*
      What nothing contains, by entity. Right for vocabulary — found by type — and a forgotten `in`
      everywhere else: a post or a channel written without one exists and no view lists it. Printed
      rather than refused, so the format stays free of entity knowledge and a mistake still shows.
    */
    /*
      An `$id` exists so something can refer to the record; one nothing refers to suggests a
      connection that is not there. Harmless at a create press, so a warning rather than an error.
    */
    const referred = new Set();
    for (const record of starter.records || []) {
      refsIn(record.in).forEach((r) => referred.add(r));
      Object.values(record.fields || {}).forEach((v) => refsIn(v).forEach((r) => referred.add(r)));
    }
    Object.values(starter.settings || {}).forEach((v) => refsIn(v).forEach((r) => referred.add(r)));
    Object.values(starter.landmarks || {}).forEach((v) => refsIn(v).forEach((r) => referred.add(r)));
    (starter.records || []).forEach((record, index) => {
      if (record.$id && !referred.has(record.$id)) {
        warn(`${p}.records[${index}].$id "${record.$id}" is never referred to — leave it out`);
      }
    });

    const uncontained = {};
    for (const record of starter.records || []) {
      if (record.in === undefined) uncontained[record.entity] = (uncontained[record.entity] || 0) + 1;
    }
    const counts = Object.entries(uncontained).map(([entity, n]) => `${n} ${entity}`);
    if (counts.length) console.log(`   uncontained in "${starter.id}": ${counts.join(', ')}`);
  });
}

/*
  The bundles a deployment builds in: each id names `bundles/<id>.bundle.json`, which must be a bundle
  of a format this build reads (1, or 2 once it declares operations), under the id the seed gave it.
  What is inside — whether its templates draw, whether its record types and operations are valid — is
  checked by the app's tests, not here.
*/
function validateBundles(seed) {
  if (seed.bundles === undefined) return;
  console.log('\n📦 Checking bundles...');
  if (!Array.isArray(seed.bundles)) {
    error('bundles: must be a list of bundle ids');
    return;
  }
  for (const id of seed.bundles) {
    const file = path.join(WORKSPACE_ROOT, 'bundles', `${id}.bundle.json`);
    if (!fs.existsSync(file)) {
      error(`bundles: "${id}" names no file — expected bundles/${id}.bundle.json`);
      info('  WE\'s own are build output: run pnpm --filter "@we/template-cartridges..." build, or pnpm build, first');
      continue;
    }
    let bundle;
    try {
      bundle = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      error(`bundles/${id}.bundle.json is not valid JSON: ${err.message}`);
      continue;
    }
    if (bundle.format !== 'we-bundle' || ![1, 2, 3, 4].includes(bundle.formatVersion))
      error(`bundles/${id}.bundle.json is not a we-bundle 1, 2 or 3`);
    else if (bundle.id !== id) error(`bundles/${id}.bundle.json says its id is "${bundle.id}"`);
    else success(`bundle ${id} ${bundle.version}`);
  }
}

/*
  The examples a deployment offers in its library: each id names `bundles/examples/<id>.example.json`,
  written from a cartridge by the cartridges' bundle script.
*/
function validateExamples(seed) {
  if (seed.examples === undefined) return;
  console.log('\n🖼️  Checking examples...');
  if (!Array.isArray(seed.examples)) {
    error('examples: must be a list of example ids');
    return;
  }
  for (const id of seed.examples) {
    const file = path.join(WORKSPACE_ROOT, 'bundles', 'examples', `${id}.example.json`);
    if (!fs.existsSync(file)) {
      error(`examples: "${id}" names no file — expected bundles/examples/${id}.example.json`);
      info('  WE\'s own are build output: run pnpm --filter "@we/template-cartridges..." build, or pnpm build, first');
      continue;
    }
    let example;
    try {
      example = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      error(`bundles/examples/${id}.example.json is not valid JSON: ${err.message}`);
      continue;
    }
    if (example.format !== 'we-example') error(`bundles/examples/${id}.example.json is not a we-example`);
    else if (example.id !== id) error(`bundles/examples/${id}.example.json says its id is "${example.id}"`);
    else success(`example ${id}`);
  }
}

function summarise() {
  // Summary
  console.log('\n' + '='.repeat(50));

  if (errors.length > 0) {
    console.log(`\n❌ Validation failed with ${errors.length} error(s)`);
    if (warnings.length > 0) {
      console.log(`⚠️  ${warnings.length} warning(s)`);
    }
    process.exit(1);
  } else if (warnings.length > 0) {
    console.log(`\n⚠️  Validation passed with ${warnings.length} warning(s)`);
    console.log('You can proceed but some features may not work.');
    process.exit(0);
  } else {
    console.log('\n✅ Validation passed! Seed file is valid.');
    process.exit(0);
  }
}

// Run
main();
