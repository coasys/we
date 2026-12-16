#!/usr/bin/env node
// Does anything that claims to be framework-neutral reach for Solid — or, for the stores, for the
// browser?
//
// Two places make the first claim. `packages/app-shell/src/shared/` is the half of the shell that
// stores move into once they are written against `@we/reactivity`'s port instead of Solid, and a
// package whose package.json says `"we": { "neutral": true }` is one a host on another framework
// installs. A Solid import in either compiles, runs and passes every test under Solid, so nothing but
// a check notices — and the first to notice otherwise would be the second host.
//
// What counts as reaching for Solid, in an import, re-export, `import()` or `require`:
//
// - `solid-js` and its subpaths (`solid-js/store`, `solid-js/web`);
// - app-shell's `@solid/*` alias, and a relative path into a `frameworks/solid/` directory;
// - a workspace package that depends on solid-js (dependencies or peerDependencies), at its root or
//   any subpath, except the subpaths it lists in `"we": { "neutralExports": [...] }` — the way a
//   package with a neutral core and a Solid binding (`@we/design-utils` and its `/solid`) says which
//   is which.
//
// And a neutral package may not depend on solid-js, nor on a workspace package that depends on it
// without declaring which of its exports are neutral.
//
// A subpath a package lists in `neutralExports` is held to that claim too, file by file: every file
// the export reaches inside its package, through relative imports however indirectly — a type-only
// import included, since a file loaded for its types still names what it imports — may import
// nothing that reaches for Solid. Without this the list only excused the export's importers, and the
// files behind it were never read: a Solid import two hops from the entry passed. A problem names the
// chain from the entry to the file that imports Solid.
//
// Nothing is let through: every store and shared module was converted, so a Solid import under
// `shared/` now is a new one, and the binding it needs belongs in `frameworks/solid/` instead.
//
// The second claim is the stores' and the kernels' (`shared/stores/`, `shared/kernels/`): they run
// wherever the platform port is implemented, so they read no browser global — `window`, `document`,
// storage, `navigator`, the address and history, media queries, animation frames, DOM constructors.
// A store reading one runs in a browser and under jsdom, so again only a check notices. What counts
// is a reference to the global in a value position (`typeof window` included, a type annotation
// not), and `globalThis.<name>`; a name the file declares itself (a local `document`) is its own.
//
// Nor do they read the runtime's clock, timers or randomness: `setTimeout`, `setInterval` and their
// clears, `Date.now()`, a `new Date()` with no argument (which is a read of the clock), `performance`,
// `crypto.randomUUID()` and `crypto.getRandomValues()`. Every runtime has them, but a store's time and
// ids are the host's to give, so two compositions in one process, or a test, each control their own:
// they come from `platform.timers`, `platform.now()`, `platform.elapsed()` and `platform.randomId()`.
// `queueMicrotask` and promises are left alone; they order work rather than time it.
//
// Both rules hold for every file the stores and kernels run, not only their own: every module under
// `shared/` one of them loads, followed through relative imports and app-shell's `@shared/*` alias,
// however indirectly. A load that TypeScript erases (`import type`, or an import of types only) is
// not followed. The walk stops at `BOUNDARIES` — the platform port's browser implementations, and
// the module host services — each named below with the reason it may read the browser. The rest of
// `shared/` (the boot code the stores do not load) is not held to this.
//
// The backend contract's runtime (`@we/backend-shared`, and `@we/query` under it) is held to the same
// clock, timer and id rule, file by file, since every store's reads and writes pass through it: the
// live pool's grace and retry timers are the composition's, handed in as `timers`. And it keeps no
// state at module level — a top-level `let` or `var`, or an empty `Map`, `Set`, `WeakMap` or `WeakSet`
// made there — because two compositions in one process (two windows' worth of stores, or two tests)
// would share it, which is the bug a per-instance pool exists to prevent. A `Set` built from a fixed
// list is a constant and is left alone. The few files that do either on purpose are named in
// `RUNTIME_EXCEPTIONS`, each with its reason.
//
// And the platform port itself (`shared/platform/port.ts`) hands a store no DOM object: no member
// returns one, takes one, or hands one to a callback — what a store means is asked as an intent
// (`reveal(id)`, `applyTheme(theme)`), so a host with no DOM can answer it. A name the port's
// signatures write is looked up by TypeScript, and one declared in the DOM's library is refused,
// except inside `PlatformEvents`: an input event's payload is the one DOM type the port may carry.
//
// Run: pnpm check:neutral-stores

import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import ts from 'typescript';

const ROOT = resolve(import.meta.dirname, '..');
const SHARED = 'packages/app-shell/src/shared';
/** Where no browser global may be read: what the platform port is for. */
const PLATFORM_NEUTRAL = [`${SHARED}/stores`, `${SHARED}/kernels`];
/**
 * Where the walk from the stores stops, and why: files a store loads that are the host's side of a
 * seam rather than a store's, so they may read the browser, and what they load is not followed.
 */
const BOUNDARIES = new Map([
  [`${SHARED}/platform/browser.ts`, 'the platform port in a browser'],
  [`${SHARED}/platform/desktop.ts`, 'the platform port in a desktop window'],
  [
    `${SHARED}/registries/moduleHostServices.ts`,
    // A store only publishes into it (`provideModuleHostServices`, `notifyCopiedIn`); what it reads of the browser is
    // what a module borrows through a kernel — its media devices, the live view's pointer and marks —
    // and those carry DOM objects (a MediaStream) the platform port is not allowed to.
    'the kernels a module borrows from the host, which hand out media streams',
  ],
]);
/** The backend contract's runtime: held to the clock, timer and id rule, and to no module-level state. */
const BACKEND_RUNTIME = ['packages/backend-system/shared/src', 'packages/query/src'];
/**
 * What a backend runtime file may do of the above, as `file` → `what` → why. `what` is the name the
 * check reports (`setTimeout`, `Date.now`, `state: sink`).
 */
const RUNTIME_EXCEPTIONS = new Map([
  [
    'packages/backend-system/shared/src/presence.ts',
    new Map([
      ['Date.now', 'the heartbeat takes `now` as an option, and only falls back to the clock when given none'],
      ['setTimeout', 'the heartbeat takes `setTimer` as an option, and only falls back when given none'],
      ['clearTimeout', 'the heartbeat takes `clearTimer` as an option, and only falls back when given none'],
      ['crypto.randomUUID', 'the heartbeat takes `client` as an option, and only falls back when given none'],
    ]),
  ],
  [
    'packages/backend-system/shared/src/interpretationRelay.ts',
    new Map([['Date.now', 'the relay takes `now` as an option, and only falls back to the clock when given none']]),
  ],
  [
    'packages/backend-system/shared/src/trace.ts',
    new Map([
      [
        'state: sink',
        'one trace sink for the process: the host installs it to watch every hop, whichever composition made it',
      ],
    ]),
  ],
  [
    'packages/backend-system/shared/src/jsonValue.ts',
    new Map([['state: reportedUnparsable', 'warns once per field for the process; what it holds changes no answer']]),
  ],
]);
/** app-shell's own path aliases (its tsconfig's `paths`), as a prefix and the directory it names. */
const ALIASES = [['@shared/', SHARED]];
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

const pkgFiles = execSync(
  `find packages apps -name package.json -not -path '*/node_modules/*' -not -path '*/target/*' -not -path '*/dist/*'`,
  { cwd: ROOT, encoding: 'utf8' },
)
  .trim()
  .split('\n');

const packages = new Map();
for (const file of pkgFiles) {
  const pkg = JSON.parse(readFileSync(join(ROOT, file), 'utf8'));
  if (!pkg.name) continue;
  const runtime = { ...pkg.dependencies, ...pkg.peerDependencies };
  packages.set(pkg.name, {
    name: pkg.name,
    dir: dirname(file),
    runtime: Object.keys(runtime),
    usesSolid: 'solid-js' in runtime,
    neutral: pkg.we?.neutral === true,
    neutralExports: new Set(pkg.we?.neutralExports ?? []),
    exports: pkg.exports ?? {},
  });
}

/** Why `specifier`, imported from `file`, is Solid — or null when it is not. */
function solidReason(specifier, file) {
  if (/^solid-js(\/|$)/.test(specifier)) return 'solid-js';
  if (specifier.startsWith('@solid/')) return "app-shell's Solid half";
  if (specifier.startsWith('.')) {
    const target = relative(ROOT, resolve(ROOT, dirname(file), specifier));
    return /(^|\/)frameworks\/solid(\/|$)/.test(target) ? "app-shell's Solid half" : null;
  }
  const match = /^(@[^/]+\/[^/]+|[^@][^/]*)(\/.*)?$/.exec(specifier);
  const pkg = match && packages.get(match[1]);
  if (!pkg?.usesSolid) return null;
  const subpath = `.${match[2] ?? ''}`;
  return pkg.neutralExports.has(subpath) ? null : `${pkg.name} depends on solid-js`;
}

/**
 * Every module `file` names — imports, `import type`, re-exports, `import()` and `require` — as
 * TypeScript's own pre-processor reads them, so a comment or a string about Solid is not an import.
 */
function solidImports(file) {
  const { importedFiles } = ts.preProcessFile(readFileSync(join(ROOT, file), 'utf8'), true, true);
  const found = [];
  for (const { fileName: specifier } of importedFiles) {
    const reason = solidReason(specifier, file);
    if (reason) found.push(`'${specifier}' (${reason})`);
  }
  return found;
}

const listFiles = (dir) =>
  existsSync(join(ROOT, dir))
    ? execSync(`find ${JSON.stringify(dir)} -type f -not -path '*/node_modules/*' -not -path '*/dist/*'`, {
        cwd: ROOT,
        encoding: 'utf8',
      })
        .trim()
        .split('\n')
        .filter((f) => SOURCE.test(f))
        .sort()
    : [];

/** The browser's globals a store or kernel reaches through the platform port instead. */
const BROWSER_GLOBALS = new Set([
  'window',
  'self',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
  'location',
  'history',
  'screen',
  'innerWidth',
  'innerHeight',
  'matchMedia',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'requestIdleCallback',
  'getComputedStyle',
  'CSS',
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
  'alert',
  'confirm',
  'ResizeObserver',
  'MutationObserver',
  'IntersectionObserver',
  'DOMParser',
  'FileReader',
  'Image',
  'Node',
  'Element',
  'HTMLElement',
  'Event',
  'CustomEvent',
  'KeyboardEvent',
  'MouseEvent',
  'PointerEvent',
  'PopStateEvent',
]);

/** Whether `id` names something rather than reads it: a declaration, a property, an import's name. */
function isName(id) {
  const parent = id.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === id) return true;
  if (ts.isQualifiedName(parent) && parent.right === id) return true;
  if (ts.isBindingElement(parent) && parent.propertyName === id) return true;
  if (ts.isLabeledStatement(parent) || ts.isBreakOrContinueStatement(parent)) return true;
  return (
    'name' in parent &&
    parent.name === id &&
    !ts.isShorthandPropertyAssignment(parent) &&
    !ts.isPropertyAccessExpression(parent)
  );
}

/** Whether `node` sits in a type, where a browser type (`KeyboardEvent`) costs nothing at run time. */
function inType(node) {
  for (let at = node.parent; at && !ts.isSourceFile(at); at = at.parent) {
    // A type query (`ReturnType<typeof setTimeout>`) is a type node too; `typeof x` in code is not.
    if (ts.isTypeNode(at)) return true;
    if (ts.isInterfaceDeclaration(at) || ts.isTypeAliasDeclaration(at)) return true;
    if (ts.isHeritageClause(at) && at.token === ts.SyntaxKind.ImplementsKeyword) return true;
  }
  return false;
}

/** Every name the file declares — a local `document`, a parameter named `history` — which are its own. */
function declaredNames(source) {
  const names = new Set();
  const bind = (name) => {
    if (ts.isIdentifier(name)) names.add(name.text);
    else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name);
  };
  const visit = (node) => {
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
      node.name &&
      !ts.isBindingElement(node)
    )
      bind(node.name);
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) names.add(node.name.text);
    else if (ts.isImportSpecifier(node) || ts.isNamespaceImport(node)) names.add(node.name.text);
    else if (ts.isImportClause(node) && node.name) names.add(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}

/** Where `file` reads a browser global, as `line: name`. */
function browserGlobals(file) {
  const source = parse(file);
  const own = declaredNames(source);
  const found = [];
  const report = (node, name) =>
    found.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${name}`);
  const visit = (node) => {
    if (
      ts.isIdentifier(node) &&
      BROWSER_GLOBALS.has(node.text) &&
      !own.has(node.text) &&
      !isName(node) &&
      !inType(node)
    )
      report(node, node.text);
    else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'globalThis' &&
      BROWSER_GLOBALS.has(node.name.text)
    )
      report(node, `globalThis.${node.name.text}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * The modules `file` loads at run time: imports, re-exports, `import()` and `require`, but not an
 * `import type` or an import whose every name is a type, which TypeScript erases.
 */
function valueImports(source) {
  const found = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const erased =
        clause &&
        (clause.isTypeOnly ||
          (!clause.name &&
            clause.namedBindings &&
            ts.isNamedImports(clause.namedBindings) &&
            clause.namedBindings.elements.length > 0 &&
            clause.namedBindings.elements.every((e) => e.isTypeOnly)));
      if (!erased) found.push(node.moduleSpecifier.text);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const erased =
        node.isTypeOnly ||
        (node.exportClause &&
          ts.isNamedExports(node.exportClause) &&
          node.exportClause.elements.length > 0 &&
          node.exportClause.elements.every((e) => e.isTypeOnly));
      if (!erased) found.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require')) &&
      node.arguments.length === 1 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      found.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The file under `SHARED` a specifier names, resolved as app-shell's bundler would — or null. */
function resolveShared(specifier, from) {
  let base = null;
  if (specifier.startsWith('.')) base = join(dirname(from), specifier);
  else {
    const alias = ALIASES.find(([prefix]) => specifier.startsWith(prefix));
    if (alias) base = join(alias[1], specifier.slice(alias[0].length));
  }
  if (!base || !base.startsWith(`${SHARED}/`)) return null;
  const stem = base.replace(/\.(js|mjs)$/, '');
  for (const candidate of [base, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`, `${stem}/index.tsx`]) {
    if (SOURCE.test(candidate) && existsSync(join(ROOT, candidate))) return candidate;
  }
  return null;
}

const parse = (file) => {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS;
  return ts.createSourceFile(file, readFileSync(join(ROOT, file), 'utf8'), ts.ScriptTarget.Latest, true, kind);
};

/**
 * Every file the stores and kernels run: theirs, and every file under `SHARED` one of them loads,
 * however indirectly — up to the `BOUNDARIES`, which are where the globals are meant to be read.
 */
function platformNeutralFiles() {
  const seen = new Set();
  const queue = PLATFORM_NEUTRAL.flatMap(listFiles);
  while (queue.length > 0) {
    const file = queue.pop();
    if (seen.has(file) || BOUNDARIES.has(file)) continue;
    seen.add(file);
    for (const specifier of valueImports(parse(file))) {
      const target = resolveShared(specifier, file);
      if (target && !seen.has(target)) queue.push(target);
    }
  }
  return [...seen].sort();
}

/** What a store takes from the platform port instead of the runtime: its time, its timers and its ids. */
const RUNTIME_GLOBALS = new Set(['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'performance']);

/** Where `file` reads the clock, a timer or a random id itself, as `line: what`. */
function runtimeGlobals(file) {
  const source = parse(file);
  const own = declaredNames(source);
  const found = [];
  const report = (node, name) =>
    found.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${name}`);
  const global = (node, name) =>
    (ts.isIdentifier(node) && node.text === name && !own.has(name)) ||
    (ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'globalThis' &&
      node.name.text === name);
  const visit = (node) => {
    if (
      ts.isIdentifier(node) &&
      RUNTIME_GLOBALS.has(node.text) &&
      !own.has(node.text) &&
      !isName(node) &&
      !inType(node)
    )
      report(node, node.text);
    else if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'globalThis' &&
      RUNTIME_GLOBALS.has(node.name.text)
    )
      report(node, `globalThis.${node.name.text}`);
    else if (ts.isPropertyAccessExpression(node) && node.name.text === 'now' && global(node.expression, 'Date'))
      report(node, 'Date.now');
    else if (ts.isNewExpression(node) && global(node.expression, 'Date') && (node.arguments ?? []).length === 0)
      report(node, 'new Date()');
    else if (
      ts.isPropertyAccessExpression(node) &&
      (node.name.text === 'randomUUID' || node.name.text === 'getRandomValues') &&
      global(node.expression, 'crypto')
    )
      report(node, `crypto.${node.name.text}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The collections that are state when made empty at module level. */
const STATE_COLLECTIONS = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

/** Where `file` keeps state at module level, as `line: state: name`. */
function moduleState(file) {
  const source = parse(file);
  const found = [];
  const report = (node, name) =>
    found.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: state: ${name}`);
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const list = statement.declarationList;
    const mutable = !(list.flags & ts.NodeFlags.Const);
    for (const declaration of list.declarations) {
      const name = declaration.name.getText(source);
      const init = declaration.initializer;
      const emptyCollection =
        init &&
        ts.isNewExpression(init) &&
        ts.isIdentifier(init.expression) &&
        STATE_COLLECTIONS.has(init.expression.text) &&
        (init.arguments ?? []).length === 0;
      if (mutable || emptyCollection) report(declaration, name);
    }
  }
  return found;
}

/** What `found` (`line: what`) leaves once the file's named exceptions are taken out. */
function unexcepted(file, found) {
  const allowed = RUNTIME_EXCEPTIONS.get(file);
  if (!allowed) return found;
  return found.filter((entry) => !allowed.has(entry.replace(/^\d+: /, '')));
}

/** The port whose signatures may carry no DOM object, and the one interface that may: event payloads. */
const PORT = `${SHARED}/platform/port.ts`;
const PORT_EVENTS = 'PlatformEvents';

/** Where the port's signatures name a type the DOM's library declares, as `line: Interface.member: Type`. */
function domTypesInPort(file) {
  const program = ts.createProgram([join(ROOT, file)], {
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    noResolve: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(join(ROOT, file));
  const found = [];
  const isDom = (node) => {
    const symbol = checker.getSymbolAtLocation(node.typeName);
    return (symbol?.declarations ?? []).some((d) => /lib\.dom(\.[\w.]+)?\.d\.ts$/.test(d.getSourceFile().fileName));
  };
  const visit = (node, owner) => {
    if (ts.isTypeReferenceNode(node) && isDom(node)) {
      const at = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push(`${at}: ${owner}: ${node.typeName.getText(source)}`);
    }
    ts.forEachChild(node, (child) => visit(child, owner));
  };
  for (const statement of source.statements) {
    if (!(ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))) continue;
    if (statement.name.text === PORT_EVENTS) continue;
    visit(statement, statement.name.text);
  }
  return found;
}

const problems = [];

const portDom = domTypesInPort(PORT);
if (portDom.length > 0) {
  problems.push(
    `${PORT} hands a store DOM objects (${portDom.join('; ')}). Ask for what the store means as an intent ` +
      `instead, so a host with no DOM can answer it; only ${PORT_EVENTS}' payloads may be DOM types.`,
  );
}

for (const file of listFiles(SHARED)) {
  const found = solidImports(file);
  if (found.length > 0) {
    problems.push(`${file} imports ${found.join(', ')}. Take reactivity from the ReactivityPort instead.`);
  }
}

const platformFiles = platformNeutralFiles();
for (const file of platformFiles) {
  const browser = browserGlobals(file);
  if (browser.length > 0) {
    problems.push(
      `${file} reads the browser's ${browser.join(', ')}. Take it from the platform port (\`platform\`) instead.`,
    );
  }
  const runtime = runtimeGlobals(file);
  if (runtime.length > 0) {
    problems.push(
      `${file} reads ${runtime.join(', ')} itself. Take it from the platform port ` +
        `(\`platform.timers\`, \`platform.now()\`, \`platform.randomId()\`) instead.`,
    );
  }
}

const backendFiles = BACKEND_RUNTIME.flatMap(listFiles).filter((f) => !/\.test\.[cm]?[jt]sx?$/.test(f));
for (const file of backendFiles) {
  const runtime = unexcepted(file, runtimeGlobals(file));
  if (runtime.length > 0) {
    problems.push(
      `${file} reads ${runtime.join(', ')} itself. Take it from whoever composes it (the backend's \`timers\`, ` +
        `a \`now\` or an id passed in) instead.`,
    );
  }
  const state = unexcepted(file, moduleState(file));
  if (state.length > 0) {
    problems.push(
      `${file} keeps ${state.join(', ')} at module level, which every composition in the process shares. ` +
        `Hold it in what the factory returns instead.`,
    );
  }
}
for (const [file, allowed] of RUNTIME_EXCEPTIONS) {
  const found = [...runtimeGlobals(file), ...moduleState(file)].map((e) => e.replace(/^\d+: /, ''));
  for (const what of allowed.keys()) {
    if (!found.includes(what))
      problems.push(`${file} is excused \`${what}\`, which it no longer does. Drop the exception.`);
  }
}

/**
 * The source file a package's export `subpath` is written in: its `development` entry where it names
 * one, else its `import` or `types` entry, read back from `dist/` to `src/` for a package that builds.
 */
function exportSource(pkg, subpath) {
  const entry = pkg.exports[subpath];
  const written = typeof entry === 'string' ? entry : (entry?.development ?? entry?.import ?? entry?.types);
  if (typeof written !== 'string') return null;
  const path = join(pkg.dir, written);
  const fromDist = path.replace(/(^|\/)dist\//, '$1src/').replace(/(\.d)?\.(js|mjs|ts)$/, '');
  for (const candidate of [path, `${fromDist}.ts`, `${fromDist}.tsx`, `${fromDist}/index.ts`]) {
    if (SOURCE.test(candidate) && !candidate.endsWith('.d.ts') && existsSync(join(ROOT, candidate))) return candidate;
  }
  return null;
}

/** The file inside `dir` a relative specifier names, resolved as the bundler would — or null. */
function resolveWithin(specifier, from, dir) {
  if (!specifier.startsWith('.')) return null;
  const base = join(dirname(from), specifier);
  if (!base.startsWith(`${dir}/`)) return null;
  const stem = base.replace(/\.(js|mjs)$/, '');
  for (const candidate of [base, `${stem}.ts`, `${stem}.tsx`, `${stem}/index.ts`, `${stem}/index.tsx`]) {
    if (SOURCE.test(candidate) && existsSync(join(ROOT, candidate))) return candidate;
  }
  return null;
}

/**
 * Every Solid import behind one neutral export: each file the export reaches inside its package, and
 * each import there that reaches for Solid, with the chain of files from the entry that leads to it.
 */
function solidBehindExport(pkg, subpath, read) {
  const entry = exportSource(pkg, subpath);
  if (!entry) return [`${pkg.name} lists '${subpath}' in neutralExports, and no source file for it was found.`];
  const found = [];
  const via = new Map([[entry, null]]);
  const queue = [entry];
  const chainTo = (file) => {
    const chain = [];
    for (let at = file; at; at = via.get(at)) chain.unshift(at);
    return chain;
  };
  while (queue.length > 0) {
    const file = queue.shift();
    read.add(file);
    const { importedFiles } = ts.preProcessFile(readFileSync(join(ROOT, file), 'utf8'), true, true);
    for (const { fileName: specifier } of importedFiles) {
      const reason = solidReason(specifier, file);
      if (reason) {
        found.push(
          `${pkg.name} lists '${subpath}' in neutralExports, and it reaches Solid: ` +
            `${chainTo(file).join(' → ')} imports '${specifier}' (${reason}).`,
        );
        continue;
      }
      const target = resolveWithin(specifier, file, pkg.dir);
      if (target && !via.has(target)) {
        via.set(target, file);
        queue.push(target);
      }
    }
  }
  return found;
}

const exportFiles = new Set();
const neutralExportCount = [...packages.values()].reduce((sum, pkg) => sum + pkg.neutralExports.size, 0);
for (const pkg of packages.values()) {
  for (const subpath of pkg.neutralExports) problems.push(...solidBehindExport(pkg, subpath, exportFiles));
}

const neutral = [...packages.values()].filter((p) => p.neutral);
for (const pkg of neutral) {
  for (const dep of pkg.runtime) {
    const target = packages.get(dep);
    if (dep === 'solid-js') {
      problems.push(`${pkg.name} is marked neutral and depends on solid-js.`);
    } else if (target?.usesSolid && target.neutralExports.size === 0) {
      problems.push(`${pkg.name} is marked neutral and depends on ${dep}, which depends on solid-js.`);
    }
  }
  for (const file of listFiles(join(pkg.dir, 'src'))) {
    const found = solidImports(file);
    if (found.length > 0) problems.push(`${file} (${pkg.name}, marked neutral) imports ${found.join(', ')}.`);
  }
}

if (problems.length > 0) {
  console.error(`check:neutral-stores — ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(
  `check:neutral-stores — ${SHARED}/, ${neutral.length} neutral packages and the ${exportFiles.size} files behind ${neutralExportCount} neutral exports are free of Solid, the ${platformFiles.length} files under ${SHARED}/ that its stores and kernels run read no browser global, clock, timer or random id of their own, the ${backendFiles.length} files of the backend contract's runtime read none and keep no module-level state, and the platform port hands out no DOM object.`,
);
