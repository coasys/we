#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { register } from 'node:module';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type { ContextData } from '../contextTypes.js';
import { CONTRACT_NAMESPACES, hostOnlyUses as hostOnlyUsesOf } from '../contracts/index.js';
import { expandDefinitions } from '../definitions.js';
import {
  asBuiltIn,
  asHostChrome,
  buildValidationContext,
  requiresIssues,
  validateSemantic,
  type ValidationContext,
  withHostOnlyBaseline,
  withHostOnlyReport,
  withOwnModule,
} from '../semanticValidation.js';
import type { SchemaNode } from '../types.js';
import { validateStructure } from '../validators.js';

// Validating a schema means importing it, which means resolving its asset imports — see assetHooks.
// Registered before any schema is imported below; it chains ahead of tsx's own hooks.
register('./assetHooks.mjs', import.meta.url);

// ── ANSI codes ─────────────────────────────────────────────────────

const red = '\x1b[31m';
const yellow = '\x1b[33m';
const blue = '\x1b[34m';
const green = '\x1b[32m';
const dim = '\x1b[2m';
const bold = '\x1b[1m';
const reset = '\x1b[0m';

// ── File discovery ─────────────────────────────────────────────────

/**
 * What to read, from the command line.
 *
 * - Files and directories: every `*.schema.ts` in them, validated and measured.
 * - `--pieces <dir>`: every TypeScript module in it besides — the pieces of WE's chrome that are
 *   schema without being named for it (the create-space modal, the design controls, the marketplace's
 *   routes), mounted by a slot or a shell view rather than imported by a `*.schema.ts`. Measured, not
 *   validated: most of what such a module exports is a fragment that reads the local state of the
 *   schema it is placed in, so judged on its own it reports names that are bound where it is drawn.
 *   What a `*.schema.ts` holds of it is validated there.
 * - `--bundles <dir>`: every `*.bundle.json` in it — an app as data, its app, sign-in screen, pages,
 *   space templates and sections — measured, not validated here. A bundle names its own operations
 *   under its own id, which only an install registers; whether a bundle is sound is the install's
 *   judgement (`judgeBundle`), which the app shell's tests run over every bundle checked in.
 * - `--bundle-judge <file>`: a module exporting the host's `preSessionIssues(bundle)`, the part of
 *   that judgement this run does make: each bundle's screens from before a session (`bootScreen` and
 *   `base`), at the fixed tier each is drawn with. Whatever it finds is an error. The tiers are the
 *   host's, so the judge is handed in rather than known here.
 * - `--host-built <file>`: a module exporting the chrome the host builds in code (a docked panel's
 *   frame, the slot registry's composition), measured last and not validated — see the module.
 * - `--report <file>`: also write every WE-host-only use, one row per schema and member, as
 *   tab-separated values.
 * - `--baseline <file>`: the WE-host-only uses each portable template is held to while it converts —
 *   see "The baseline" below.
 * - `--lower-baseline`: write that file again with every count lowered to what is used now. It never
 *   raises one. Run by hand, and the result committed; nothing else writes the file.
 * - `--every-member-named`: also fail on a store member a template could reach that none of what was
 *   read names. Only meaningful over everything WE ships, which is how `pnpm validate:schemas` runs it.
 */
interface Args {
  schemaPaths: string[];
  pieceDirs: string[];
  bundleDirs: string[];
  hostBuilt: string[];
  bundleJudge?: string;
  report?: string;
  baseline?: string;
  lowerBaseline: boolean;
  everyMemberNamed: boolean;
}

function parseArgs(argv: string[]): Args {
  const parsed: Args = {
    schemaPaths: [],
    pieceDirs: [],
    bundleDirs: [],
    hostBuilt: [],
    lowerBaseline: false,
    everyMemberNamed: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = () => {
      const next = argv[++i];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      return next;
    };
    if (arg === '--pieces') parsed.pieceDirs.push(value());
    else if (arg === '--bundles') parsed.bundleDirs.push(value());
    else if (arg === '--host-built') parsed.hostBuilt.push(resolve(value()));
    else if (arg === '--bundle-judge') parsed.bundleJudge = resolve(value());
    else if (arg === '--report') parsed.report = value();
    else if (arg === '--baseline') parsed.baseline = resolve(value());
    else if (arg === '--lower-baseline') parsed.lowerBaseline = true;
    else if (arg === '--every-member-named') parsed.everyMemberNamed = true;
    else parsed.schemaPaths.push(arg);
  }
  return parsed;
}

async function findSchemaFiles(args: string[]): Promise<string[]> {
  // If specific files given, resolve them directly
  if (args.length > 0) {
    const files: string[] = [];
    for (const arg of args) {
      const resolved = resolve(arg);
      const s = await stat(resolved).catch(() => null);
      if (!s) {
        console.warn(`${yellow}⚠${reset} ${arg}: not found, skipping`);
        continue;
      }
      if (s.isFile() && resolved.endsWith('.schema.ts')) {
        files.push(resolved);
      } else if (s.isDirectory()) {
        files.push(...(await walkDir(resolved, isSchemaFile)));
      }
    }
    return [...new Set(files)].sort();
  }

  // Default: search from cwd recursively
  return (await walkDir(process.cwd(), isSchemaFile)).sort();
}

const isSchemaFile = (name: string) => name.endsWith('.schema.ts');

/** A module of WE's own, not its tests or declarations. */
const isPieceFile = (name: string) =>
  /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith('.d.ts');

async function walkDir(dir: string, wanted: (name: string) => boolean): Promise<string[]> {
  const files: string[] = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      // Skip node_modules, dist, .git, target, and tests
      if (['node_modules', 'dist', '.git', 'target', '.turbo', 'tests'].includes(entry.name)) continue;
      files.push(...(await walkDir(fullPath, wanted)));
    } else if (entry.isFile() && wanted(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

async function findFiles(dirs: string[], wanted: (name: string) => boolean): Promise<string[]> {
  const files: string[] = [];
  for (const dir of dirs) {
    const resolved = resolve(dir);
    if (!(await stat(resolved).catch(() => null))?.isDirectory()) {
      console.warn(`${yellow}⚠${reset} ${dir}: not a directory, skipping`);
      continue;
    }
    files.push(...(await walkDir(resolved, wanted)));
  }
  return [...new Set(files)].sort();
}

// ── Schema import ──────────────────────────────────────────────────

/**
 * Every exported schema in a file, not just the first one found.
 *
 * Taking only the first left most of a fragment file unchecked, and which fragment got checked was
 * decided by declaration order: `RuntimeSettings.schema.ts` exports seven sections and validated
 * clean because the one at the top happens to use no tokens, while `LanguageSettings.schema.ts`
 * reported on its first export and never reached its second.
 */
async function importSchemas(
  filePath: string,
  { quiet = false }: { quiet?: boolean } = {},
): Promise<{ name: string; schema: unknown }[] | null> {
  try {
    const mod = (await import(pathToFileURL(filePath).href)) as Record<string, unknown>;

    const found = Object.entries(mod)
      .filter(([name]) => name !== 'default')
      .filter(([, value]) => typeof value === 'object' && value !== null && 'type' in value)
      .map(([name, schema]) => ({ name, schema }));

    // A piece module need not export a schema: most of a template package is helpers.
    if (found.length === 0 && !quiet) {
      console.warn(`${yellow}⚠${reset} ${relative(process.cwd(), filePath)}: no schema export found`);
    }
    return found;
  } catch (err) {
    // `null`, not `[]` — a schema that cannot be loaded is unvalidated, and reporting that as
    // nothing-to-see is how two of the default template's largest schemas went unchecked for as
    // long as they did: the run printed "no issues found" and exited 0 while skipping them.
    console.error(`${red}✗${reset} ${relative(process.cwd(), filePath)}: import failed — ${(err as Error).message}`);
    return null;
  }
}

// ── Main ───────────────────────────────────────────────────────────

const args = parseArgs(process.argv.slice(2));

// Find files
const schemaFiles = await findSchemaFiles(args.schemaPaths);
const pieceFiles = (await findFiles(args.pieceDirs, isPieceFile)).filter((file) => !schemaFiles.includes(file));
const bundleFiles = await findFiles(args.bundleDirs, (name) => name.endsWith('.bundle.json'));
const files = schemaFiles;
if (files.length === 0 && bundleFiles.length === 0 && args.hostBuilt.length === 0) {
  console.log(`${dim}No .schema.ts files found.${reset}`);
  process.exit(0);
}

// Build validation context from pre-built JSON (generated by @we/ai-context build)
// Walk up from cwd to find the monorepo root (contains pnpm-workspace.yaml)
function findRepoRoot(from: string): string {
  let dir = from;
  while (dir !== '/') {
    if (existsSync(resolve(dir, 'pnpm-workspace.yaml'))) return dir;
    dir = resolve(dir, '..');
  }
  return from;
}
const repoRoot = findRepoRoot(process.cwd());
const contextJsonPath = resolve(repoRoot, 'packages', 'ai-context', 'context.json');
let contextJson: string;
try {
  contextJson = await readFile(contextJsonPath, 'utf-8');
} catch {
  console.error(`${red}✗${reset} Cannot find context.json at ${contextJsonPath}`);
  console.error(`  Run "pnpm --filter @we/ai-context generate-context" first.`);
  process.exit(1);
}
// context.json is written by @we/ai-context's generator from the same ContextData type.
const contextData = JSON.parse(contextJson) as ContextData;
// Every schema is also told which store members it uses outside the host contracts — one line
// each, as advice: see `withHostOnlyReport`.
const validationContext = withHostOnlyReport(buildValidationContext(contextData));

/**
 * Which module a schema file belongs to, if any — the nearest `package.json` above it that is a
 * module package (`we.module` set, or named `@we/module-<id>`). A module's own chrome sees every
 * member of its store, so its files are judged with that module's member set open. See `withOwnModule`.
 */
function ownModuleOf(filePath: string): string | undefined {
  let dir = resolve(filePath, '..');
  while (dir !== '/' && dir !== repoRoot) {
    const pkgPath = resolve(dir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8')) as {
          name?: string;
          we?: { module?: boolean | { id?: string } };
        };
        const declared = typeof pkg.we?.module === 'object' ? pkg.we.module.id : undefined;
        if (declared) return declared;
        if (pkg.name?.startsWith('@we/module-') && pkg.name !== '@we/module-shared')
          return pkg.name.slice('@we/module-'.length);
        if (pkg.we?.module) return pkg.name?.replace(/^@[^/]+\//, '');
      } catch {
        // An unreadable package.json is somebody else's problem; the file is judged as a template.
      }
      return undefined;
    }
    dir = resolve(dir, '..');
  }
  return undefined;
}

/*
  The baseline.

  A template that writes `meta.requires.contracts` says it runs on any host with those contracts, so
  each WE-host-only use in it is an error. WE's own space and view templates must say so (below), and
  were written against WE's stores long before there were contracts; converting them is work done a
  member at a time. So each is held to a recorded count per member, per composed template — the tree
  validated, after its shapes are expanded and its kit fragments built — and the count moves one way:

  - above it, or a member it does not hold, is an error — a use added to a template meant to travel;
  - below it is an error too, until the lower count is recorded (`--lower-baseline`), in the change
    that lowered it, so a use converted away cannot quietly come back.

  A template is keyed by its id and where it is written: an export and its file, or a bundle's
  template id and the bundle. A member whose count reaches zero leaves its template's entry, and a
  template whose entry empties leaves the file.
*/
interface Baseline {
  version: 1;
  templates: Record<string, Record<string, number>>;
}

function readBaseline(path: string | undefined): Baseline {
  if (!path || !existsSync(path)) return { version: 1, templates: {} };
  return JSON.parse(readFileSync(path, 'utf-8')) as Baseline;
}

const baseline = readBaseline(args.baseline);
/** What `--lower-baseline` writes: each entry visited, lowered to what is used now. */
const lowered: Baseline['templates'] = {};
/** Every key a portable template answered to this run; any other in the file is stale. */
const visited = new Set<string>();

/**
 * The context a portable template is judged with, held to its entry in the baseline — lowered first,
 * when asked to, to what it uses now. Raising is never done here: a count can only come down.
 */
function heldTo(key: string, schema: unknown, context: ValidationContext): ValidationContext {
  visited.add(key);
  const recorded = baseline.templates[key] ?? {};
  let entry = recorded;
  if (args.lowerBaseline) {
    const uses = new Map(hostOnlyUsesOf(schema, context.storeMembers).map((use) => [use.member, use.count]));
    entry = Object.fromEntries(
      Object.entries(recorded)
        .map(([member, count]) => [member, Math.min(count, uses.get(member) ?? 0)] as const)
        .filter(([, count]) => count > 0),
    );
    if (Object.keys(entry).length) lowered[key] = entry;
  }
  return withHostOnlyBaseline(context, entry);
}

/** Whether a schema says it is portable: it writes `meta.requires.contracts`. */
function declaresPortable(schema: unknown): boolean {
  return (schema as { meta?: { requires?: { contracts?: unknown } } } | null)?.meta?.requires?.contracts !== undefined;
}

/** The template a schema composes to: its shapes expanded, as the renderer and the validator read it. */
function composed(schema: unknown): unknown {
  return schema && typeof schema === 'object' && 'meta' in schema ? expandDefinitions(schema as SchemaNode) : schema;
}

/**
 * Whether a schema is one of WE's own space or view templates, by where it is kept: a template (it
 * has `meta`, and is not an app) in the default, showcase or views package, or a view a module
 * contributes. Such a template must declare what it requires. The shell package, an app and a module's
 * own panels are WE's chrome and are exempt by position; a bundle's templates are judged with the
 * bundle, below.
 */
function isBuiltInTemplate(schema: unknown, filePath: string, own: string | undefined): boolean {
  const meta = (schema as { meta?: { role?: unknown } } | null)?.meta;
  if (!meta || meta.role === 'app') return false;
  const rel = relative(repoRoot, filePath);
  if (/^packages\/templates\/(default|showcase|views)\//.test(rel)) return true;
  return !!own && meta.role === 'view';
}

/** The host's own chrome: the shell's templates and the app shell's schemas. */
function isHostChrome(filePath: string): boolean {
  const rel = relative(repoRoot, filePath);
  return rel.startsWith('packages/templates/shell/') || rel.startsWith('packages/app-shell/src/shared/schemas/');
}

/**
 * Which kind of template a schema is, for the host-only figure. WE's own chrome — the shell's
 * templates and fragments (settings, the boot screen, the sidebar) and the app shell's schemas — is
 * `app`, whatever its `meta.role`: it is drawn by WE for WE, as an app-role template is. A module's
 * own panels are `module chrome`. Anything else is its `meta.role` (absent means shell), or, with no
 * `meta`, a `template fragment`, drawn inside whichever template uses it.
 */
function roleOf(schema: unknown, filePath: string, own: string | undefined): string {
  if (isHostChrome(filePath)) return 'app';
  if (own) return 'module chrome';
  const meta = (schema as { meta?: { role?: unknown } } | null)?.meta;
  if (meta) return typeof meta.role === 'string' ? meta.role : 'shell';
  return 'template fragment';
}

/** By member, the capability group the host grants it under: `spaceStore.firstScreenOpen` → `content`. */
const memberGroups = new Map<string, string>();
for (const store of contextData.storeEntries)
  for (const [member, group] of Object.entries(store.groups ?? {})) memberGroups.set(`${store.name}.${member}`, group);

/**
 * The measurement: every WE-host-only use, once, where it is written.
 *
 * One `seen` set for the whole run, so an object reached twice — a settings section the Settings page
 * embeds and its own panel draws, a fragment two pieces import — is counted at the first schema that
 * holds it and skipped after. Files are read in a fixed order (schemas, then pieces, then bundles,
 * each sorted), so which schema a shared fragment is counted under does not move between runs.
 */
interface Measured {
  /** Where it is written: a file relative to the repository, and for a bundle its piece. */
  file: string;
  /** The export, or the bundle piece. */
  name: string;
  role: string;
  uses: { member: string; count: number }[];
}
const measured: Measured[] = [];
const seen = new WeakSet<object>();
function measure(entry: Omit<Measured, 'uses'>, schema: unknown, members: ReadonlyMap<string, ReadonlySet<string>>) {
  const uses = hostOnlyUsesOf(schema, members, { seen }).map(({ member, count }) => ({ member, count }));
  if (uses.length) measured.push({ ...entry, uses });
}

// Validate each file
let totalErrors = 0;
let totalWarnings = 0;
let filesWithIssues = 0;
let schemasChecked = 0;
/** Schemas already validated: one a second file re-exports is not reported twice. */
const validated = new WeakSet<object>();

for (const filePath of files) {
  const schemas = await importSchemas(filePath);
  if (schemas === null) {
    totalErrors++;
    filesWithIssues++;
    continue;
  }
  const fresh = schemas.filter((result) => !validated.has(result.schema as object));
  if (fresh.length === 0) continue;

  const relPath = relative(process.cwd(), filePath);
  let fileHasIssues = false;

  for (const result of fresh) {
    validated.add(result.schema as object);
    schemasChecked++;
    // Run structural validation (auto-detects TemplateSchema vs SchemaNode)
    const structural = validateStructure(result.schema);

    // Run semantic validation (even if structural fails, to show all issues)
    const own = ownModuleOf(filePath);
    const builtIn = isBuiltInTemplate(result.schema, filePath, own);
    /*
      A view a module contributes is drawn in a space as any view is, so it is judged as one: against
      the module's public members and the space's confirmations, not as the module's own chrome.
    */
    const contributed = builtIn && !!own;
    let judged = own && !contributed ? withOwnModule(validationContext, own) : validationContext;
    // A module's own panels and the host's shell render as chrome — see `asHostChrome`.
    if ((own && !contributed) || isHostChrome(filePath)) judged = asHostChrome(judged);
    if (builtIn) judged = asBuiltIn(judged);
    const tree = composed(result.schema);
    if (declaresPortable(tree)) judged = heldTo(`${result.name}@${relative(repoRoot, filePath)}`, tree, judged);
    const semantic = validateSemantic(tree, judged);

    measure(
      { file: relative(repoRoot, filePath), name: result.name, role: roleOf(result.schema, filePath, own) },
      result.schema,
      validationContext.storeMembers,
    );

    const allErrors = [...structural.errors, ...semantic.errors];
    const notes = allErrors.filter((e) => e.severity === 'info');
    const issues = allErrors.filter((e) => e.severity !== 'info');
    if (allErrors.length === 0) continue;

    const errors = issues.filter((e) => e.severity === 'error');
    const warnings = issues.filter((e) => e.severity === 'warning');
    totalErrors += errors.length;
    totalWarnings += warnings.length;
    if (issues.length > 0) fileHasIssues = true;

    const counts = [
      errors.length > 0 ? `${red}${errors.length} error${errors.length > 1 ? 's' : ''}${reset}` : '',
      warnings.length > 0 ? `${yellow}${warnings.length} warning${warnings.length > 1 ? 's' : ''}${reset}` : '',
      notes.length > 0 ? `${blue}host-only${reset}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    console.log(`\n${bold}${relPath}${reset} ${dim}(${result.name})${reset} — ${counts}`);

    for (const err of [...issues, ...notes]) {
      const icon =
        err.severity === 'error'
          ? `${red}✗${reset}`
          : err.severity === 'warning'
            ? `${yellow}⚠${reset}`
            : `${blue}ℹ${reset}`;
      const pathStr = err.path ? `${dim}${err.path}${reset} ` : '';
      const text = err.severity === 'info' ? `${dim}${err.message}${reset}` : err.message;
      console.log(`  ${icon} ${pathStr}${text}`);
    }
  }

  if (fileHasIssues) filesWithIssues++;
  else console.log(`${green}✓${reset} ${dim}${relPath}${reset} ${dim}(${fresh.length})${reset}`);
}

// The pieces, then what the host builds in code, measured: what the schemas above already hold is skipped by `seen`.
for (const filePath of [...pieceFiles, ...args.hostBuilt]) {
  const schemas = await importSchemas(filePath, { quiet: true });
  if (schemas === null) {
    totalErrors++;
    continue;
  }
  for (const result of schemas)
    measure(
      { file: relative(repoRoot, filePath), name: result.name, role: roleOf(result.schema, filePath, undefined) },
      result.schema,
      validationContext.storeMembers,
    );
}

/** The host's judgement of a bundle's screens from before a session — `--bundle-judge`. */
type PreSessionIssues = (bundle: unknown) => { part: string; problem: string }[];

let preSessionIssues: PreSessionIssues | undefined;
if (args.bundleJudge) {
  try {
    const mod = (await import(pathToFileURL(args.bundleJudge).href)) as { preSessionIssues?: PreSessionIssues };
    if (!mod.preSessionIssues) throw new Error('it exports no preSessionIssues');
    preSessionIssues = mod.preSessionIssues;
  } catch (err) {
    // A judge that cannot be loaded leaves every screen unjudged: that is a failed run, not a pass.
    console.error(`${red}✗${reset} ${relative(process.cwd(), args.bundleJudge)}: ${(err as Error).message}`);
    totalErrors++;
  }
}

/*
  The bundles, measured. Each piece is counted at the role it is drawn in: an app, its sign-in screen,
  its screens before a session and its pages as a bundle's app — the chrome of somebody else's app, which is neither WE's own nor a
  space's — and its space templates and sections as the shells and views they are.
*/
for (const bundleFile of bundleFiles) {
  const relPath = relative(repoRoot, bundleFile);
  let bundle: {
    id?: string;
    name?: string;
    app?: unknown;
    bootScreen?: unknown;
    base?: unknown;
    pages?: { id?: string }[];
    templates?: { id?: string; meta?: { role?: unknown } }[];
  };
  try {
    bundle = JSON.parse(await readFile(bundleFile, 'utf-8')) as typeof bundle;
  } catch (err) {
    console.error(`${red}✗${reset} ${relPath}: unreadable — ${(err as Error).message}`);
    totalErrors++;
    continue;
  }
  const members = validationContext.storeMembers;
  if (bundle.app) measure({ file: relPath, name: 'app', role: 'bundle app' }, bundle.app, members);
  if (bundle.bootScreen) measure({ file: relPath, name: 'bootScreen', role: 'bundle app' }, bundle.bootScreen, members);
  if (bundle.base) measure({ file: relPath, name: 'base', role: 'bundle app' }, bundle.base, members);
  for (const page of bundle.pages ?? [])
    measure({ file: relPath, name: `pages/${page.id ?? '?'}`, role: 'bundle app' }, page, members);
  let bundleHasIssues = false;
  const screenIssues = preSessionIssues?.(bundle) ?? [];
  for (const part of new Set(screenIssues.map((issue) => issue.part))) {
    const problems = screenIssues.filter((issue) => issue.part === part);
    bundleHasIssues = true;
    totalErrors += problems.length;
    console.log(
      `\n${bold}${relPath}${reset} ${dim}(${part})${reset} — ${red}${problems.length} error${problems.length > 1 ? 's' : ''}${reset}`,
    );
    for (const { problem } of problems) console.log(`  ${red}✗${reset} ${problem}`);
  }
  for (const template of bundle.templates ?? []) {
    measure(
      {
        file: relPath,
        name: `templates/${template.id ?? '?'}`,
        role: template.meta?.role === 'view' ? 'view' : 'shell',
      },
      template,
      members,
    );
    /*
      A space template or section a bundle carries is one of WE's own space templates when the bundle
      is WE's: it must declare what it requires, and is held to the baseline where it does. Only what
      it declares is judged here; the rest is the install's (see above).
    */
    const tree = composed(template);
    const key = `${template.id ?? '?'}@${relPath}`;
    const judged = asBuiltIn(declaresPortable(tree) ? heldTo(key, tree, validationContext) : validationContext);
    const issues = requiresIssues(tree, judged).filter((issue) => issue.severity === 'error');
    if (!issues.length) continue;
    bundleHasIssues = true;
    totalErrors += issues.length;
    console.log(
      `\n${bold}${relPath}${reset} ${dim}(templates/${template.id ?? '?'})${reset} — ${red}${issues.length} error${issues.length > 1 ? 's' : ''}${reset}`,
    );
    for (const issue of issues)
      console.log(`  ${red}✗${reset} ${issue.path ? `${dim}${issue.path}${reset} ` : ''}${issue.message}`);
  }
  if (bundleHasIssues) filesWithIssues++;
  else console.log(`${green}✓${reset} ${dim}${relPath}${reset} ${dim}(measured)${reset}`);
}

/*
  An entry no portable template answered to: the template was renamed, moved, removed, or stopped
  declaring itself portable. Its uses went with it, so the baseline is lower than it says.
*/
if (args.baseline && !args.lowerBaseline)
  for (const key of Object.keys(baseline.templates))
    if (!visited.has(key)) {
      totalErrors++;
      console.log(
        `\n${red}✗${reset} ${relative(process.cwd(), args.baseline)}: "${key}" names no portable template now: lowered; run \`pnpm validate:schemas --lower-baseline\` and commit it.`,
      );
    }

/*
  Every member named. A store member outside the host contracts is in the template bag for a
  template to name; one that nothing WE ships names is surface with no reader — public API kept
  only by accident, and for a destructive action, a way in for a template nobody meant to have it.
  So over everything WE ships, each must be named somewhere: by a template, a piece, a bundle or
  what the host builds. One that is not either goes, or becomes wiring that host code alone drives.
  Contract members are exempt — they are promised to templates outside this repository — and so is
  the record pseudo-store, which `record.*` handlers reach.
*/
if (args.everyMemberNamed) {
  const named = new Set(measured.flatMap((entry) => entry.uses.map((use) => use.member)));
  const unnamed = contextData.storeEntries
    .filter((store) => store.name !== 'record' && !CONTRACT_NAMESPACES.has(store.name))
    .flatMap((store) => [...Object.keys(store.state), ...store.actions].map((member) => `${store.name}.${member}`))
    .filter((member) => !named.has(member))
    .sort();
  if (unnamed.length) {
    totalErrors++;
    console.log(
      `\n${red}✗${reset} ${unnamed.length} store member${unnamed.length === 1 ? '' : 's'} a template could reach that nothing WE ships names — delete each, or make it wiring in templateSurface.ts:`,
    );
    for (const member of unnamed) console.log(`  ${member}`);
  }
}

if (args.lowerBaseline) {
  if (!args.baseline) {
    console.error(`${red}✗${reset} --lower-baseline needs --baseline <file>`);
    process.exit(1);
  }
  const sorted = (entry: Record<string, number>) =>
    Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const templates = Object.fromEntries(
    Object.keys(lowered)
      .sort()
      .map((key) => [key, sorted(lowered[key])]),
  );
  writeFileSync(args.baseline, `${JSON.stringify({ version: 1, templates }, null, 2)}\n`);
  console.log(`${blue}ℹ${reset} Baseline lowered and written to ${relative(process.cwd(), args.baseline)}`);
}

// Summary
console.log('');
if (totalErrors === 0 && totalWarnings === 0) {
  console.log(
    `${green}✓ ${schemasChecked} schema${schemasChecked === 1 ? '' : 's'} validated — no issues found${reset}`,
  );
} else {
  const parts = [
    `${schemasChecked} schema${schemasChecked === 1 ? '' : 's'} checked`,
    `${filesWithIssues} with issues`,
  ];
  if (totalErrors > 0) parts.push(`${red}${totalErrors} error${totalErrors > 1 ? 's' : ''}${reset}`);
  if (totalWarnings > 0) parts.push(`${yellow}${totalWarnings} warning${totalWarnings > 1 ? 's' : ''}${reset}`);
  console.log(parts.join(', '));
}

/*
  The WE-host-only figure: in total, then by kind of template and the capability group of the
  members used. A space shell or a view is what a community shares, so its host-only uses are the
  ones that keep a shared template from running on another host; an app — WE's own chrome, or a
  bundle's — is expected to have many. Re-run with `pnpm validate:schemas`; the numbers are the
  baseline portable templates are measured against.
*/
const total = measured.reduce((sum, entry) => sum + entry.uses.reduce((n, use) => n + use.count, 0), 0);
const distinct = new Set(measured.flatMap((entry) => entry.uses.map((use) => use.member)));
const measuredFiles = new Set(measured.map((entry) => entry.file));
if (total > 0) {
  console.log(
    `${blue}ℹ${reset} ${total} WE-host-only store use${total === 1 ? '' : 's'} of ${distinct.size} member${distinct.size === 1 ? '' : 's'} in ${measuredFiles.size} file${measuredFiles.size === 1 ? '' : 's'}: members outside every host contract, which work only in WE`,
  );
  const ROLE_ORDER = ['shell', 'view', 'page', 'template fragment', 'bundle app', 'app', 'module chrome'];
  const rank = (role: string) => (ROLE_ORDER.includes(role) ? ROLE_ORDER.indexOf(role) : ROLE_ORDER.length);
  const byRole = new Map<
    string,
    { uses: number; schemas: number; members: Set<string>; groups: Map<string, number> }
  >();
  for (const entry of measured) {
    const tally = byRole.get(entry.role) ?? { uses: 0, schemas: 0, members: new Set(), groups: new Map() };
    tally.schemas++;
    for (const use of entry.uses) {
      tally.uses += use.count;
      tally.members.add(use.member);
      const group = memberGroups.get(use.member) ?? 'unclassified';
      tally.groups.set(group, (tally.groups.get(group) ?? 0) + use.count);
    }
    byRole.set(entry.role, tally);
  }
  console.log(
    `${blue}ℹ${reset} WE-host-only uses by template role (uses, members, schemas), then by capability group:`,
  );
  for (const [role, tally] of [...byRole].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))) {
    const groups = [...tally.groups]
      .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
      .map(([group, count]) => `${group} ${count}`)
      .join(', ');
    console.log(
      `  ${bold}${role}${reset} ${tally.uses} uses of ${tally.members.size} members in ${tally.schemas} schema${tally.schemas === 1 ? '' : 's'}${dim} — ${groups}${reset}`,
    );
  }
}

if (args.report) {
  const rows = measured.flatMap((entry) =>
    entry.uses.map((use) =>
      [entry.file, entry.name, entry.role, use.member, memberGroups.get(use.member) ?? 'unclassified', use.count].join(
        '\t',
      ),
    ),
  );
  writeFileSync(
    resolve(args.report),
    `${['file', 'schema', 'role', 'member', 'group', 'count'].join('\t')}\n${rows.join('\n')}\n`,
  );
  console.log(`${blue}ℹ${reset} ${rows.length} rows written to ${args.report}`);
}

// Exit non-zero on errors (warnings are ok)
if (totalErrors > 0) {
  process.exit(1);
}
