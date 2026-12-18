/**
 * Build-time generate script.
 *
 * 1. Discovers packages with a "context" field in package.json
 * 2. Calls the appropriate extractor for each discovered package
 * 3. Aggregates fragments into unified ContextData
 * 4. Assembles the full context reference
 * 5. Writes the AGENTS.md files and reference docs (for local AI agents; see `layout.ts`)
 * 6. Generates schemaContext.ts (for in-app AI)
 *
 * Run via: node --import tsx packages/ai-context/src/generate.ts
 * Or via: pnpm --filter @we/ai-context generate-context
 */

import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { operationCatalog, registerOperations } from '@we/entities';
import type { ContextData, ContextFragment, CoreCatalog, StoreEntry } from '@we/schema-shared';
import { buildCoreCatalog, FUNCTION_CATALOGS, listFunctions, nextCoreCatalog } from '@we/schema-shared';
import { format, resolveConfig } from 'prettier';

import { aggregateFragments } from './aggregate.js';
import { assembleReference, referenceSections } from './assembler.js';
import { contractNamespaces } from './contractNamespaces.js';
import {
  extractAmbientMembers,
  extractDestructiveMembers,
  type ExtractedStore,
  extractMemberGroups,
  extractProfileHomes,
  extractRegisteredComponents,
  extractStores,
  extractWiringMembers,
} from './extractors/appShell.js';
import { extractPrimitives } from './extractors/cem.js';
import { extractEntities } from './extractors/entities.js';
import { extractForeignElements } from './extractors/foreignElements.js';
import { extractModules } from './extractors/modules.js';
import { extractPluginCatalog } from './extractors/plugins.js';
import { extractTokens } from './extractors/tokens.js';
import { extractComponentProps } from './extractors/typescript.js';
import { designSystemProps } from './fragments/design-system-props.js';
import { panels } from './fragments/panels.js';
import { patterns } from './fragments/patterns.js';
import { recipes } from './fragments/recipes.js';
import { routing } from './fragments/routing.js';
import { rules } from './fragments/rules.js';
import { schemaOperators } from './fragments/schema-operators.js';
import { storePatterns } from './fragments/store-patterns.js';
import { actionsNeedingArgs, generateStoresText, storeEntries } from './fragments/stores.js';
import { layoutFiles } from './layout.js';
import type { ComponentEntry } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
// From src/generate.ts: up to ai-context/, up to packages/, up to repo root
const packageRoot = resolve(__dirname, '..');
const repoRoot = resolve(packageRoot, '../..');

/** Default source paths per context type (relative to the package directory) */
const DEFAULTS: Record<string, string> = {
  primitives: 'custom-elements.json',
  components: 'src',
  widgets: 'src',
  tokens: 'src',
  models: 'src',
  plugins: 'src/catalog.ts',
};

/**
 * Join the derived store shape to the hand-authored metadata, and say where the two disagree.
 *
 * The source decides *what exists* — a member absent here cannot be named in a schema, and one
 * present is allowed whether or not anybody has described it. The fragment decides *what it means*:
 * the prose in `fragments/stores.ts` and, more load-bearing, `StateMemberMeta`'s
 * `properties`/`model`, which is what lets the validator check one level into an expression's path.
 *
 * Both directions of drift are reported, because they fail differently. A member with no entry is
 * merely undocumented — the AI reference is thinner than it could be. A fragment entry for a member
 * that no longer exists is worse: it documents something that isn't there, and its metadata would
 * silently license an expression's path into nothing.
 */
function mergeStoreEntries(
  derived: ExtractedStore[],
  authored: StoreEntry[],
  wiring: Map<string, Set<string>>,
): StoreEntry[] {
  const byName = new Map(authored.map((s) => [s.name, s]));
  const undocumented: string[] = [];
  const stale: string[] = [];

  /*
    Host wiring leaves the list before anything else looks at it.

    `templateSurface.ts` is the one place that decides what a schema may name, and a member it
    classifies as wiring is absent from every bag. Listing it anyway — as the generator did, under
    `unknown` — told an author (and an LLM) that `sessionStore.token` and `templateStore.replaceTemplate`
    were vocabulary with a missing description, when the truth is that no template can reach them.
    Dropped here, the validator reports a reference to one as an unknown member, which is the accurate
    complaint.
  */
  for (const store of derived) {
    const hidden = wiring.get(store.name);
    if (!hidden) continue;
    for (const key of Object.keys(store.state)) if (hidden.has(key)) delete store.state[key];
    store.actions = store.actions.filter((action) => !hidden.has(action));
  }

  /*
    A hand-authored entry with no interface behind it is kept, not dropped.

    `model` is the case that matters: `record.create` / `.update` / `.delete` are bound by the
    template provider rather than declared as a store, so there is no `ModelStore` to read. Dropping
    anything the extractor cannot see would have made every `record.create` in every schema an unknown
    method — a generator quietly deleting vocabulary is worse than one that keeps too much.
  */
  const pseudo = authored.filter((s) => !derived.some((d) => d.name === s.name));
  if (pseudo.length) {
    console.log(`  Stores declared without an interface, kept as authored: ${pseudo.map((s) => s.name).join(', ')}`);
  }

  const merged = derived.map((store) => {
    const hand = byName.get(store.name);
    if (!hand) {
      undocumented.push(store.name);
      return store;
    }

    const state: StoreEntry['state'] = {};
    for (const [key, meta] of Object.entries(store.state)) {
      // Hand-authored metadata wins: it carries `properties`/`model`, which is the half that cannot
      // be derived. The derived coarse type is the fallback for anything newly added.
      state[key] = hand.state[key] ?? meta;
      if (!hand.state[key]) undocumented.push(`${store.name}.${key}`);
    }
    for (const key of Object.keys(hand.state)) {
      if (!(key in store.state)) stale.push(`${store.name}.${key}`);
    }
    for (const action of hand.actions) {
      if (!store.actions.includes(action)) stale.push(`${store.name}.${action}()`);
    }
    for (const action of store.actions) {
      if (!hand.actions.includes(action)) undocumented.push(`${store.name}.${action}()`);
    }

    return { name: store.name, state, actions: store.actions };
  });

  if (stale.length) {
    console.warn(`  ⚠ fragments/stores.ts describes members that no longer exist: ${stale.join(', ')}`);
    // A stale entry documents vocabulary that resolves to nothing — always wrong, so it fails
    // the build rather than scrolling past as a warning nobody acts on. (The undocumented
    // direction below stays informational: most of those are internal wiring.)
    process.exitCode = 1;
  }
  /*
    An undescribed member a template can *reach* fails the build.

    This used to be a count, on the reasoning that "nothing here can tell internal wiring from a
    template-facing member somebody forgot to write up". Something can, and it is already read three
    lines above: `templateSurface.ts` classifies every member, and `WIRING` is precisely "no schema
    can reach this". So the members already filtered out as wiring are the ones that were making the
    list unusable, and what is left is the set the architecture plan's rule is about — a member a
    template may name, with nothing telling its author what it means.

    The consequence of leaving it a count is on the record: three `ShapeStore` members regressed to
    `unknown` after the PR that reported "zero unknown remain", and the count went up by three and
    nobody looked.

    Listed rather than counted now, because a failure has to say what to do about it.
  */
  /*
    Counted, not listed — and deliberately not a failure.

    This measures members missing from `storeEntries`, which is a *merge input*: a member absent
    from it still renders with its description, because the descriptions are a separate table. So
    the number here is noise for the most part, and the real "undescribed" check is the one against
    that table — see `undescribedMembers`, which does fail the build.
  */
  if (undocumented.length) {
    console.log(`  ${undocumented.length} store members are absent from storeEntries (mostly internal).`);
  }

  return [...merged, ...pseudo];
}

/**
 * Discover packages with a "context" field in their package.json
 * and extract the appropriate context fragment for each.
 */
interface ContextConfig {
  type: string;
  src?: string;
}

/** The parts of a package.json this reads: its name, and a `context` entry when it has one with a type. */
function readContextConfig(pkg: unknown): { name?: string; context?: ContextConfig } {
  if (typeof pkg !== 'object' || pkg === null) return {};
  const { name, context } = pkg as { name?: unknown; context?: unknown };
  const out: { name?: string; context?: ContextConfig } = typeof name === 'string' ? { name } : {};
  if (typeof context === 'object' && context !== null) {
    const { type, src } = context as { type?: unknown; src?: unknown };
    if (typeof type === 'string' && type) out.context = { type, ...(typeof src === 'string' ? { src } : {}) };
  }
  return out;
}

const exportedBy = (name: string | undefined, entries: ComponentEntry[]) =>
  entries.map((entry) => ({ ...entry, package: name }));

async function discoverFragments(): Promise<ContextFragment[]> {
  const fragments: ContextFragment[] = [];

  // Scan all workspace packages recursively (excludes node_modules).
  // Sort so directory numbering (1-tokens, 3-primitives, 4-components, 5-widgets)
  // controls output order — components before widgets.
  const pkgPaths = globSync('packages/**/package.json', {
    cwd: repoRoot,
    exclude: (p) => p.includes('node_modules'),
  }).sort();

  for (const rel of pkgPaths) {
    const abs = resolve(repoRoot, rel);
    const pkg = readContextConfig(JSON.parse(readFileSync(abs, 'utf-8')));
    const config = pkg.context;
    if (!config) continue;

    const pkgDir = dirname(abs);
    const src = resolve(pkgDir, config.src ?? DEFAULTS[config.type]);

    console.log(`  Discovered: ${pkg.name ?? rel} (type: ${config.type})`);

    switch (config.type) {
      case 'primitives':
        fragments.push({ primitives: extractPrimitives(src) });
        break;
      case 'components':
        fragments.push({ components: exportedBy(pkg.name, extractComponentProps(src, 'components')) });
        break;
      case 'widgets':
        fragments.push({ components: exportedBy(pkg.name, extractComponentProps(src, 'widgets')) });
        break;
      case 'tokens':
        fragments.push({ tokens: extractTokens(src) });
        break;
      case 'models':
        fragments.push({ models: await extractEntities(src) });
        break;
      case 'plugins':
        fragments.push({ pluginCatalogs: await extractPluginCatalog(src) });
        break;
      default:
        console.warn(`  Warning: unknown context type "${config.type}" in ${rel}`);
    }
  }

  return fragments;
}

/**
 * Formats generated content with the repo's Prettier config before writing.
 * Raw JSON.stringify output doesn't collapse short arrays onto one line the
 * way Prettier does, so re-running the generator with no source changes
 * would otherwise produce a diff against the Prettier-formatted version
 * already on disk.
 */
async function writeFormatted(filepath: string, content: string): Promise<void> {
  const config = await resolveConfig(filepath);
  const formatted = await format(content, { ...config, filepath });
  writeFileSync(filepath, formatted, 'utf-8');
}

async function main() {
  console.log('Generating AI context...');

  // Discover and extract context from all workspace packages
  const fragments = await discoverFragments();
  const contextData = aggregateFragments(fragments);
  // Every member the stores section renders as `unknown`; the build fails on any, at the end.
  const undescribedMembers: string[] = [];

  // Names come from the source, meaning comes from the fragment. See `extractors/appShell.ts`.
  // Then the contract members move to their namespaces, which is the only place the bag puts them.
  const surfaceFile = resolve(repoRoot, 'packages/app-shell/src/shared/registries/templateSurface.ts');
  contextData.storeEntries = contractNamespaces(
    mergeStoreEntries(
      extractStores([resolve(repoRoot, 'packages/app-shell/src/shared/stores')]),
      storeEntries,
      extractWiringMembers(surfaceFile),
    ),
    extractProfileHomes(surfaceFile),
  );
  // Which actions may run with nobody asking — the rest need a press. See `MemberSpec.ambient`.
  const ambient = extractAmbientMembers(
    resolve(repoRoot, 'packages/app-shell/src/shared/registries/templateSurface.ts'),
  );
  // And which the host confirms itself before a space template's call runs. See `MemberSpec.destructive`.
  const destructive = extractDestructiveMembers(
    resolve(repoRoot, 'packages/app-shell/src/shared/registries/templateSurface.ts'),
  );
  /*
    The group each member is granted under, which the schema CLI sorts a template's uses of WE's app
    contracts by. A WE app contract's member has its home store's group; a neutral contract's members
    carry theirs in the contract itself.
  */
  const groups = extractMemberGroups(resolve(repoRoot, 'packages/app-shell/src/shared/registries/templateSurface.ts'));
  for (const store of contextData.storeEntries) {
    const byMember = groups.get(store.name);
    if (byMember && !store.homes) {
      const own = [...Object.keys(store.state), ...store.actions].filter((member) => byMember.has(member));
      if (own.length) store.groups = Object.fromEntries(own.sort().map((member) => [member, byMember.get(member)!]));
    } else if (store.homes && store.name.startsWith('weApp.')) {
      const own = Object.entries(store.homes)
        .map(([member, home]) => [member, groups.get(home)?.get(member)] as const)
        .filter((pair): pair is readonly [string, string] => pair[1] !== undefined)
        .sort(([a], [b]) => a.localeCompare(b));
      if (own.length) store.groups = Object.fromEntries(own);
    }
    // A namespace's member is classified where its store holds it.
    const home = (action: string) => store.homes?.[action] ?? store.name;
    store.ambient = store.actions.filter((action) => ambient.get(home(action))?.has(action));
    if (!store.ambient.length) delete store.ambient;
    store.destructive = store.actions.filter((action) => destructive.get(home(action))?.has(action));
    if (!store.destructive.length) delete store.destructive;
    // Which need arguments — what the validator warns about when an `$invoke` passes none.
    const needed = new Set(actionsNeedingArgs(store.name));
    const needsArgs = store.actions.filter((action) => needed.has(action));
    if (needsArgs.length) store.needsArgs = needsArgs;
  }

  /*
    Components the host registers that the design-system packages don't document — shell chrome,
    lazy-loaded marketplace cards, a module's contributed widget. Listed so the validator doesn't
    report them as unknown, and derived from the registry rather than remembered: it is the single
    source for what a template may name, and a hand-copied subset of it drifted twice.
  */
  /*
    Two registries exist: `componentRegistry` is what a template's tree renders against, and
    `chromeComponentRegistry` is its superset for host-owned schema (the app's own panels — the AI
    chat lives there). The validator's vocabulary is the UNION: the app template itself is
    validated and legitimately names chrome-only components. Which components a *space template*
    may mount is still decided at render time by the registry its tree draws from — a template
    writing a chrome-only name renders nothing, same as any unregistered component.
  */
  const registryFile = resolve(repoRoot, 'packages/app-shell/src/frameworks/solid/registries/componentRegistry.tsx');
  const registered = [
    ...new Set([
      ...extractRegisteredComponents(registryFile, 'componentRegistry'),
      ...extractRegisteredComponents(registryFile, 'chromeComponentRegistry'),
    ]),
  ].sort();

  /*
    The modules this deployment ships, read off the definitions the seed names. Everything a schema
    may name of a module — its public store members, parts, panels, settings, activities, components,
    functions, views, blocks and entities — reaches the reference and the validator from here, which
    is what turns `modules.transcribe.typo` from a silent nothing into an error with a suggestion.
  */
  contextData.modules = await extractModules(repoRoot, (definition) => {
    // A module's operations go in under its id, as the host registers them when it is active.
    const operations = definition.contributes?.entities?.manifest.operations;
    if (operations && Object.keys(operations).length)
      registerOperations(definition.manifest.id, operations as Parameters<typeof registerOperations>[1], {
        version: definition.contributes?.entities?.manifest.version,
      });
  });

  /*
    The declared operations — WE's own, registered by @we/entities on load, and the bundled
    modules' just above — read from the registry, so the reference and the validator list exactly
    what a template can invoke and say what each writes from its definition.
  */
  contextData.operations = operationCatalog();

  /*
    Custom elements from libraries the seed says this deployment bundles. Read from each package's
    own custom-elements manifest, so a chart or a rating a template names is documented beside the
    primitives and accepted by the validator — see `extractors/foreignElements.ts`.
  */
  contextData.foreignElements = extractForeignElements(repoRoot);

  /*
    A component is documented only if something mounts it.

    A package's `context` field documents everything it exports, and exporting is not registering.
    `@we/block-solid` exports every block's input half, its placeholder and its toolbar for the
    composer's own use; `@we/components` exports the media helpers its block displays are built
    from. None of those is in the registry, so all of them were documented as schema components,
    accepted by the validator — which reads this same list — and rendered as nothing. Twenty-one
    names, each a template an author or a model could write correctly by the reference and see
    fail silently: the failure the `CodeEditor` entry in the registry records fixing once, by hand.

    Filtered here rather than per package, because the registry is the only thing that knows, and a
    package cannot: whether a component is a schema word is the host's decision. What a module
    contributes counts as mounted, since the host registers it at boot.
  */
  const mountable = new Set([...registered, ...(contextData.modules ?? []).flatMap((m) => m.components ?? [])]);
  const unmounted = (contextData.components ?? []).filter((c) => !mountable.has(c.name)).map((c) => c.name);
  if (unmounted.length) {
    contextData.components = (contextData.components ?? []).filter((c) => mountable.has(c.name));
    console.log(`  Left out ${unmounted.length} exported components nothing registers: ${unmounted.join(', ')}`);
  }

  const documented = new Set([
    ...(contextData.primitives ?? []).map((p) => p.tagName),
    ...(contextData.components ?? []).map((c) => c.name),
  ]);
  contextData.shellComponents = registered.filter((name) => !documented.has(name));

  const context = {
    ...contextData,
    fragments: {
      // The library is generated from the registry, so the documented set and the callable set are
      // one list.
      // The function catalogs come from their definitions in @we/schema-shared, which the validator
      // reads too, so a call to one is accepted and a typo in one reported.
      schemaOperators: schemaOperators(
        listFunctions().map(({ name, category, params, doc, example }) => ({ name, category, params, doc, example })),
        FUNCTION_CATALOGS,
      ),
      designSystemProps,
      routing,
      panels,
      // Rebuilt from the merged entries rather than reusing the fragment's own text, so the prose in
      // the reference lists exactly the members the validator accepts.
      stores: generateStoresText(contextData.storeEntries ?? [], undescribedMembers),
      storePatterns,
      recipes,
      patterns,
      rules,
    },
  };

  // Schema-only reference — used for in-app AI (schemaContext.ts)
  const reference = assembleReference(context);

  // The files local agents read: a short root AGENTS.md and the reference split by the folder each
  // part describes. Codebase-only fragments join there, and never the in-app context below.
  for (const file of layoutFiles(referenceSections(context))) {
    const path = resolve(repoRoot, file.path);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.content, 'utf-8');
    console.log(`  Written: ${path}`);
  }

  // Generate schemaContext.ts (runtime constant for in-app AI)
  // Uses the schema-only `reference` — developer patterns are intentionally excluded here
  // because an AI editing JSON templates inside the app doesn't need codebase patterns.
  const schemaContextPath = resolve(packageRoot, 'src/schemaContext.ts');
  const schemaContextContent = [
    '// AUTO-GENERATED by packages/ai-context/src/generate.ts',
    '// Do not edit manually. Run: pnpm --filter @we/ai-context generate-context',
    '',
    `export const schemaContext = ${JSON.stringify(reference)};`,
    '',
  ].join('\n');
  writeFileSync(schemaContextPath, schemaContextContent, 'utf-8');
  console.log(`  Written: ${schemaContextPath}`);

  // Write assembled context JSON (structured data for schema validation CLI)
  // Only the ContextData fields — excludes fragments (AI prompt text, ~50KB)
  const contextJsonPath = resolve(packageRoot, 'context.json');
  const contextJson: ContextData = {
    primitives: context.primitives,
    // Without the heading and the shapes, which only the reference prints.
    components: context.components.map(({ name, description, deprecated, superclass, props, source }) => ({
      name,
      description,
      deprecated,
      superclass,
      props,
      source,
    })),
    models: context.models,
    tokens: context.tokens,
    storeEntries: context.storeEntries,
    shellComponents: context.shellComponents,
    modules: context.modules,
    foreignElements: context.foreignElements,
    operations: context.operations,
    /*
      What the validator checks plugin names against, and nothing more: every name with its category,
      and where each catalogue says names are written. The descriptions, options and examples reach
      the reference text above and would only weigh down the app bundle here.

      Missing until it was found that the globe's layer names, which a catalogue's `placements`
      were added to check, were checked in a unit test with a catalogue passed in by hand and nowhere
      else: neither this file nor `contextData.ts` carried a catalogue, so every template "validated".
    */
    pluginCatalogs: (context.pluginCatalogs ?? []).map(({ component, placements, plugins }) => ({
      component,
      ...(placements ? { placements } : {}),
      plugins: plugins.map(({ id, category }) => ({ id, category })),
    })),
  };
  await writeFormatted(contextJsonPath, JSON.stringify(contextJson, null, 2));
  console.log(`  Written: ${contextJsonPath}`);

  // Generate contextData.ts — the runtime component-metadata constant.
  //
  // Written into @we/schema-shared rather than this package, because it is runtime data consumed
  // beside `getComponentMeta` (schema validation, the editor's inspector) — this package's job is
  // generation, and nothing that runs in an app should need the doc generator in its dependency
  // graph. Same arrangement as the folder AGENTS.md files: this tool writes files other places own.
  const contextDataPath = resolve(packageRoot, '../schema-system/shared/src/generated/contextData.ts');
  const contextDataContent = [
    '// AUTO-GENERATED by packages/ai-context/src/generate.ts',
    '// Do not edit manually. Run: pnpm --filter @we/ai-context generate-context',
    `import type { ContextData } from '../contextTypes';`,
    '',
    `export const contextData: ContextData = ${JSON.stringify(contextJson)};`,
    '',
  ].join('\n');
  await writeFormatted(contextDataPath, contextDataContent);
  console.log(`  Written: ${contextDataPath}`);

  /*
    The design system's element names, on their own.

    The renderer needs only these, to tell a `we-*` element it can mount from one nobody defined,
    and it must not take the whole catalogue above into every app that renders a template to learn
    them.
  */
  const elementTagsPath = resolve(packageRoot, '../schema-system/shared/src/generated/designSystemElements.ts');
  const elementTagsContent = [
    '// AUTO-GENERATED by packages/ai-context/src/generate.ts',
    '// Do not edit manually. Run: pnpm --filter @we/ai-context generate-context',
    '',
    '/** Every element the design system defines, by tag. */',
    `export const DESIGN_SYSTEM_ELEMENTS: readonly string[] = ${JSON.stringify(
      [...new Set(contextJson.primitives.map((p) => p.tagName))].sort(),
    )};`,
    '',
  ].join('\n');
  await writeFormatted(elementTagsPath, elementTagsContent);
  console.log(`  Written: ${elementTagsPath}`);

  /*
    The props each component declares as holding a node: every prop its own types give as an element
    (`front?: JSX.Element`), other than `children`, which is the node's children.

    Read from the component's declaration because that is where the fact lives: a component that
    takes an element there draws whatever it is handed, so the renderer must hand it a drawn node,
    and every walk over a template must count the value as a child. Written beside the element tags,
    small, for the same reason — the renderer and every walk import it, and none of them should carry
    the catalogue to learn it.
  */
  const nodePropsPath = resolve(packageRoot, '../schema-system/shared/src/generated/componentNodeProps.ts');
  const componentNodeProps = Object.fromEntries(
    (contextJson.components ?? [])
      .map((c) => [
        c.name,
        c.props
          .filter((p) => p.name !== 'children' && /^JSX\.Element(\s*\|\s*undefined)?$/.test(p.type.trim()))
          .map((p) => p.name),
      ])
      .filter(([, names]) => names.length > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  ) as Record<string, string[]>;
  const nodePropsContent = [
    '// AUTO-GENERATED by packages/ai-context/src/generate.ts',
    '// Do not edit manually. Run: pnpm --filter @we/ai-context generate-context',
    '',
    '/** The props each component declares as holding a node, by component: the element-typed props of its declaration. */',
    `export const COMPONENT_NODE_PROPS: Readonly<Record<string, readonly string[]>> = ${JSON.stringify(componentNodeProps)};`,
    '',
  ].join('\n');
  await writeFormatted(nodePropsPath, nodePropsContent);
  console.log(`  Written: ${nodePropsPath}`);

  /*
    The same list, as JSON in the core catalog beside the template vectors: a renderer or validator
    in another language reads which props hold a node from here, since it cannot read a TS file.
    Written from the one value above, so the two cannot disagree; a test holds them to it anyway.
  */
  const catalogNodePropsPath = resolve(packageRoot, '../schema-system/conformance/catalog/node-props.json');
  mkdirSync(dirname(catalogNodePropsPath), { recursive: true });
  await writeFormatted(
    catalogNodePropsPath,
    JSON.stringify({
      catalog: 'core',
      version: 1,
      note: 'The props each component declares as holding a node, by component (nodes.md, "Node props"). Generated from each component’s declaration; do not edit.',
      nodeProps: componentNodeProps,
    }),
  );
  console.log(`  Written: ${catalogNodePropsPath}`);

  /*
    The core catalog as one versioned document, beside node props: every element and its props, the
    design-system props, token names, theme parameters and transitions. Its version is stepped from
    the committed document by what changed, never written by hand, and a removal that was not
    deprecated first stops the build here (see `catalogs/core.ts`).
  */
  const catalogCorePath = resolve(packageRoot, '../schema-system/conformance/catalog/core.json');
  let committedCore: CoreCatalog | null = null;
  try {
    committedCore = JSON.parse(readFileSync(catalogCorePath, 'utf8')) as CoreCatalog;
  } catch {
    committedCore = null;
  }
  const core = nextCoreCatalog(committedCore, buildCoreCatalog(contextJson, '1.0.0', componentNodeProps));
  if (committedCore && core.version !== committedCore.version)
    console.log(`  Core catalog: ${committedCore.version} → ${core.version}`);
  await writeFormatted(catalogCorePath, JSON.stringify(core));
  console.log(`  Written: ${catalogCorePath}`);
  // Its version as the host advertises it in `requires` checks, for code that cannot read the file.
  const coreVersionPath = resolve(packageRoot, '../schema-system/shared/src/generated/coreCatalog.ts');
  await writeFormatted(
    coreVersionPath,
    [
      '// Generated by @we/ai-context from `conformance/catalog/core.json`; do not edit.',
      '/** The core catalog version this build provides: what `requires.catalogs.core` is compared with. */',
      `export const CORE_CATALOG_VERSION = ${JSON.stringify(core.version)};`,
      '',
    ].join('\n'),
  );

  /*
    An example teaching a spelling the validator rejects fails the build.

    ## Why this is a check and not a review note

    Four audits have found this class. The reference's own rule says "a reference is always written
    `{ \"$\": \"item.name\" }`; the validator rejects the old string spelling", and the sections
    beneath it shipped `\"image\": \"$space.avatar\"`, `[\"$channel.name\"]` and a dozen more —
    documentation contradicting its own rule, in the text every AI-authored template copies from.
    An assistant following it is rejected and retries, burning continuations on the docs' own
    pattern.

    A regex over the finished reference rather than over the fragments, so it covers prose, examples
    and anything a generator interpolates — the three places it actually appeared.

    Matched only in a **value position**: an array element, or the right-hand side of a JSON key.
    The reference has to be able to name the mistake in order to forbid it — "a plain string in a
    prop is text too: `"$item.name"` renders those ten characters" is the rule, not a violation of
    it — and quoting it in a sentence is not a value position, so the two are told apart by where
    they sit rather than by an exception list.
  */
  const oldReferences = [...reference.matchAll(/(?<=[[,]\s*|"\s*:\s*)"(\$[a-z][A-Za-z0-9]*\.[A-Za-z0-9_.$]+)"/g)].map(
    (m) => m[1],
  );
  if (oldReferences.length) {
    console.error(
      `  ✗ the generated reference teaches the old string reference, which the validator rejects — ` +
        `write { "$": "…" } instead:\n     ${[...new Set(oldReferences)].join('\n     ')}`,
    );
    process.exitCode = 1;
  }

  /*
    A member a template can name with nothing saying what it means fails the build.

    Members that rendered as `unknown` — reachable from a schema, and with nothing saying what they
    do. The architecture plan's rule is that an undescribed member fails the build, and the
    generator's own count was the wrong measure of one: it counted members missing from
    `storeEntries`, a merge input, while what an author reads is the description table, whose misses
    render as the literal word `unknown` in the reference an LLM is handed. As a count, three
    `ShapeStore` members regressed to `unknown` after the PR that reported "zero unknown remain", and
    nobody looked. Wiring never reaches here — `mergeStoreEntries` drops it first — so everything on
    this list is vocabulary a template can name.

    Last, after everything is written, so a run that fails still leaves the reference regenerated —
    the fix is to describe the member, and having the file on disk is what lets you see what it
    currently says.
  */
  if (undescribedMembers.length) {
    console.error(
      `  ✗ reachable from a schema and undescribed — add each to the descriptions table in ` +
        `fragments/stores.ts:\n     ${undescribedMembers.join('\n     ')}`,
    );
    process.exitCode = 1;
  }

  console.log('Done.');
}

await main();
