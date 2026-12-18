/**
 * The recorder: run every case through the real implementation and write `vectors/*.json`.
 *
 * Everything except `navigation.json` is recorded here — navigation needs the mounted RouteStore
 * over a jsdom history, which is a vitest-solid-project job: `pnpm record` runs this file and then
 * `tests/record-navigation.test.tsx`. `style.json` additionally needs the browser-recorded token
 * tables (`pnpm record:tokens` first); a missing table records the case with the `var()` text left
 * unresolved rather than failing, so a partial regeneration stays possible.
 *
 * Output is one JSON object per file, `JSON.stringify(obj, null, 2)` — deterministic because the
 * cases are ordered arrays and `encode` preserves authored key order.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The calendar host sources read the process timezone for `month` parsing and `isToday` — a vector
// recorded behind UTC would differ from one recorded on it. Pin UTC so the recorder and the tests
// agree wherever they run; the vitest configs pin it for the test side the same way.
process.env.TZ = 'UTC';
// The month labels read the default locale, which the runtime fixes as it starts, so it cannot be
// set here: `pnpm record` sets it (LC_ALL=en-GB) before this runs, and the vitest configs set it for
// the test side.

import {
  evaluateExpression,
  type Expr,
  getFunction,
  isCoreFunction,
  parseExpression,
  printExpression,
  walkExpr,
} from '@we/expressions';

import { resolvePlacement } from '../../../app-shell/src/shared/kernels/dockLayout.ts';
import { activePanels } from '../../../app-shell/src/shared/panelScope.ts';
import { hostSourceBag } from '../../../app-shell/src/shared/sources/index.ts';
import {
  asBuiltIn,
  buildValidationContext,
  bundleNameSources,
  type ContextData,
  contextData,
  hostNames,
  isRelativePath,
  mergeNameSources,
  type ModuleCatalogEntry,
  pruneUnresolvedWhere,
  resolvePath,
  resolveQueryProp,
  scopeIsAnchored,
  validateSchema,
  withBundle,
  withOperations,
  withRequiredNames,
} from '../../shared/src/index.ts';
import { recordAuthorship } from './authorship';
import { EXPRESSION_CASES, EXPRESSION_ENVS } from './cases/expressions';
import { FUNCTION_CATALOG_CASES } from './cases/functionCatalogs';
import { FUNCTION_CASES } from './cases/functions';
import { PANEL_CASES } from './cases/panels';
import { PATH_CASES } from './cases/paths';
import { QUERY_CASES } from './cases/queryCompile';
import { STYLE_CASES } from './cases/style';
import { VALIDATE_CASES, type ValidateCase } from './cases/validate';
import { decodeValue, encodeValue } from './encode';
import { envFor } from './evalEnv';
import { recordRdf } from './rdf';
import { resolveStyleCase, type TokenTable } from './styleResolve';
import { recordSurface } from './surface';

const HERE = dirname(fileURLToPath(import.meta.url));
const VECTORS = join(HERE, '..', 'vectors');

function write(name: string, data: unknown): void {
  writeFileSync(join(VECTORS, name), JSON.stringify(data, null, 2) + '\n');
  console.info(`wrote vectors/${name}`);
}

function tokenTable(theme: string): TokenTable {
  try {
    const file = JSON.parse(readFileSync(join(VECTORS, 'tokens', `${theme}.json`), 'utf8')) as {
      vars: TokenTable;
    };
    return file.vars;
  } catch {
    console.warn(`tokens/${theme}.json missing — var() values recorded unresolved (run record:tokens)`);
    return {};
  }
}

/** `note` for cases that do not author one — what the id pins, for the reader and the failure. */
const EXPR_NOTES: [RegExp, string][] = [
  [/^print\./, 'the printer: parse(source) → printExpression reproduces this string'],
  [/^op\./, 'an operator or grammar rule, pinned against a stub env'],
  [/^eval\./, 'evaluation over the named env'],
  [/^env\./, 'a buildEnvironment root rule, under a callback context'],
  [/^bundle\.037$/, 'an expression the bundle no longer holds, kept so its id still names it, over the stock env'],
  [/^bundle\./, 'an expression lifted verbatim from bundles/coasys.bundle.json, over the stock env'],
];
const noteFor = (id: string, table: [RegExp, string][], fallback: string) =>
  table.find(([re]) => re.test(id))?.[1] ?? fallback;

/**
 * Whether a case is in the core subset an operation is written in (the operations spec's
 * expressions.md): the grammar and the core functions over names bound to plain data. So a case of
 * the grammar, evaluation or the printer, over no env or an env of plain names only, calling no
 * function outside the core library. A case reading a store, a local or a callback value, or calling
 * a host's function, is the template language's alone.
 */
function isCoreCase(id: string, envName: string | undefined, ast: Expr | undefined): boolean {
  if (!/^(op|eval|print)\./.test(id)) return false;
  const spec = envName ? EXPRESSION_ENVS[envName] : undefined;
  if (spec && (spec.stores || spec.local)) return false;
  let core = true;
  if (ast)
    walkExpr(ast, (node) => {
      if (node.kind === 'call' && !isCoreFunction(node.callee)) core = false;
    });
  return core;
}

export function recordExpressions() {
  return {
    version: 1,
    envs: EXPRESSION_ENVS,
    cases: EXPRESSION_CASES.map((c) => {
      const env = envFor(c.env ? EXPRESSION_ENVS[c.env] : {});
      const base = {
        id: c.id,
        note: noteFor(c.id, EXPR_NOTES, `expression case ${c.id}`),
        source: c.source,
        ...(c.env ? { env: c.env } : {}),
      };
      let ast;
      try {
        ast = parseExpression(c.source);
      } catch (error) {
        const e = error as Error & { span?: number[] };
        return {
          ...base,
          core: isCoreCase(c.id, c.env, undefined),
          error: 'syntax',
          message: e.message,
          span: e.span ?? null,
        };
      }
      return {
        ...base,
        core: isCoreCase(c.id, c.env, ast),
        result: encodeValue(evaluateExpression(ast, env)),
        print: printExpression(ast),
      };
    }),
  };
}

export function recordFunctions() {
  return {
    version: 1,
    cases: FUNCTION_CASES.map((c) => {
      const spec = getFunction(c.name);
      const args = c.args.map(decodeValue);
      const context = (c.context ? decodeValue(c.context) : {}) as Record<string, unknown>;
      let result: unknown;
      try {
        result = spec ? spec.impl(args, { context, stores: {} }) : undefined;
      } catch (error) {
        result = { $error: String((error as Error).message) };
      }
      return {
        id: c.id,
        note: `the ${c.name} built-in${c.context ? ' with $localMeta context' : ''}`,
        fn: c.name,
        // A core function called with no form context: what an operation can call, as it would.
        core: isCoreFunction(c.name) && !c.context,
        args: c.args,
        ...(c.context ? { context: c.context } : {}),
        result: encodeValue(result),
      };
    }),
  };
}

export function recordPaths() {
  return {
    version: 1,
    cases: PATH_CASES.map((c) => ({
      id: c.id,
      note: `resolvePath(${JSON.stringify(c.to)}) and isRelativePath on the same input`,
      to: c.to,
      current: c.current,
      base: c.base,
      result: resolvePath(c.to, c.current, c.base),
      relative: isRelativePath(c.to.trim()),
    })),
  };
}

export function recordQueryCompile() {
  return {
    version: 1,
    cases: QUERY_CASES.map((c) => {
      switch (c.op) {
        case 'query':
          return {
            id: c.id,
            note: 'resolveQueryProp: a $query object becomes a query descriptor',
            op: c.op,
            query: c.query,
            descriptor: encodeValue(resolveQueryProp({ $query: decodeValue(c.query!) })),
          };
        case 'where':
          return {
            id: c.id,
            note: 'pruneUnresolvedWhere: unresolved holes widen, they never narrow',
            op: c.op,
            where: c.where,
            pruned: encodeValue(pruneUnresolvedWhere(decodeValue(c.where!) as Record<string, unknown>)),
          };
        case 'scope':
          return {
            id: c.id,
            note: 'scopeIsAnchored: absent/empty anchor widens; an empty anchor list is still anchored',
            op: c.op,
            scope: c.scope,
            anchored: encodeValue(scopeIsAnchored(decodeValue(c.scope!))),
          };
      }
    }),
  };
}

/**
 * Run `work` with the clock reading `now`: `Date.now()` and a `Date` made with no arguments answer
 * that instant, and every other `Date` is unchanged. For a case whose answer depends on today.
 */
function atInstant<T>(now: string | undefined, work: () => T): T {
  if (!now) return work();
  const RealDate = Date;
  const fixed = new RealDate(now).getTime();
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(fixed);
      else super(...(args as [string]));
    }
    static now() {
      return fixed;
    }
  }
  globalThis.Date = FixedDate as DateConstructor;
  try {
    return work();
  } finally {
    globalThis.Date = RealDate;
  }
}

export function recordFunctionCatalogs() {
  const plain = hostSourceBag();
  return {
    version: 1,
    cases: FUNCTION_CATALOG_CASES.map((c) => {
      const note = `${c.name}, from the ${c.catalog} catalog`;
      if (c.retired) return { id: c.id, note, retired: c.retired };
      const { persons, languages, messages } = c.host ?? {};
      const bag =
        persons || languages
          ? hostSourceBag({
              personOf: (did) => persons?.[did] ?? did,
              ...(languages ? { languages: () => languages } : {}),
            })
          : plain;
      const fn = bag[c.name];
      // The tables come from the place of the call, as a renderer lends them, not from the host.
      const site = messages ? { messages: messages as never } : undefined;
      let result: unknown;
      try {
        result = fn ? atInstant(c.now, () => fn(decodeValue(c.options), site)) : undefined;
      } catch (error) {
        result = { $error: String((error as Error).message) };
      }
      return {
        id: c.id,
        note,
        catalog: c.catalog,
        fn: c.name,
        options: c.options,
        ...(c.now ? { now: c.now } : {}),
        ...(c.host ? { host: c.host } : {}),
        result: encodeValue(result),
      };
    }),
  };
}

export function recordStyle() {
  return {
    version: 1,
    cases: STYLE_CASES.map((c) => {
      const vars = tokenTable(c.theme);
      const { style, resolved } = resolveStyleCase(c.props, c.direction ?? 'row', vars);
      return {
        id: c.id,
        note: styleNote(c),
        props: c.props,
        theme: c.theme,
        direction: c.direction ?? 'row',
        style: encodeValue(style),
        resolved: encodeValue(resolved),
      };
    }),
  };
}

function styleNote(c: { id: string; theme: string }): string {
  if (c.id.startsWith('token.')) return `a bundle token value resolved under the ${c.theme} theme`;
  if (c.id.startsWith('var.')) return `a bundle-authored raw var() passthrough, resolved under the ${c.theme} theme`;
  if (c.id.startsWith('combo.')) return `a multi-prop interaction under the ${c.theme} theme`;
  return 'a raw CSS value; var()s substituted from the dark token table';
}

/**
 * A validator's path as the segments it names, keys as text and list positions as numbers — so a
 * path compares the same however an implementation spells it (`children.0` and `.children[0]`).
 */
function pathSegments(path: string): (string | number)[] {
  return path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((part) => part !== '')
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part));
}

/** The catalog with more modules in it, each lending the functions named and nothing else. */
function withModules(catalog: ContextData, modules: { id: string; functions: string[] }[]): ContextData {
  const entry = (id: string, functions: string[]): ModuleCatalogEntry => ({
    id,
    name: id,
    scope: 'space',
    requires: {},
    capabilities: [],
    members: [],
    parts: [],
    panels: [],
    launchers: [],
    settings: [],
    activities: {},
    components: [],
    functions: functions.map((name) => ({ name, options: [], answers: 'unknown', doc: '', example: `${name}()` })),
    views: [],
    blocks: [],
    entities: [],
  });
  return { ...catalog, modules: [...(catalog.modules ?? []), ...modules.map((m) => entry(m.id, m.functions))] };
}

/** A validate case's bundle as the names it declares, at the bundle's IRIs. */
function bundleCaseNames(bundle: NonNullable<ValidateCase['bundle']>) {
  return bundleNameSources({
    id: bundle.id,
    recordTypes: (bundle.recordTypes ?? []).map((name) => ({ name, manifest: { version: '1', entities: {} } })),
    workflows: (bundle.workflows ?? []).map((name) => ({ name, entities: [], states: [], transitions: [] })),
    operations: Object.fromEntries((bundle.operations ?? []).map((name) => [name, { description: '', steps: [] }])),
  });
}

/** The three lists of a template's `meta.requires` once filled from its body. */
function filledLists(document: unknown, own: ReturnType<typeof bundleCaseNames>) {
  const filled = withRequiredNames(document, mergeNameSources(own, hostNames(contextData)));
  const requires = (filled as { meta?: { requires?: Record<string, unknown> } }).meta?.requires ?? {};
  return {
    recordTypes: requires.recordTypes ?? {},
    workflows: requires.workflows ?? {},
    operations: requires.operations ?? {},
  };
}

/**
 * The validator's verdicts, against WE's catalog — the one the cases' core vocabulary is listed in.
 * Only errors are recorded: a warning is advice, which a validator may word or withhold as it likes.
 */
export function recordValidate() {
  const catalog: ContextData = contextData;
  const context = buildValidationContext(catalog);
  return {
    version: 1,
    cases: VALIDATE_CASES.map((c) => {
      if (c.retired) return { id: c.id, note: c.note, retired: c.retired };
      let judged = c.modules ? buildValidationContext(withModules(catalog, c.modules)) : context;
      if (c.builtIn) judged = asBuiltIn(judged);
      const own = c.bundle ? bundleCaseNames(c.bundle) : undefined;
      // The bundle's names, and its operations as ones a template may call: an install registers them.
      if (own && c.bundle)
        judged = withOperations(
          withBundle(judged, own),
          (c.bundle.operations ?? []).map((name) => ({
            name: `${c.bundle!.id}.${name}`,
            description: '',
            params: {},
            returns: false,
            effects: { entities: {}, categories: {}, bulk: false, destructive: false },
          })),
        );
      const result = validateSchema(structuredClone(c.document), judged);
      const errors = result.errors
        .filter((e) => e.severity === 'error')
        .map((e) => ({ at: pathSegments(e.path), message: e.message }));
      const warnings = result.errors
        .filter((e) => e.severity === 'warning')
        .map((e) => ({ at: pathSegments(e.path), message: e.message }));
      return {
        id: c.id,
        note: c.note,
        document: c.document,
        ...(c.modules ? { modules: c.modules } : {}),
        ...(c.builtIn ? { builtIn: c.builtIn } : {}),
        ...(c.bundle ? { bundle: c.bundle } : {}),
        valid: errors.length === 0,
        errors,
        ...(c.warnings ? { warnings } : {}),
        // What a tool fills the lists with, from the body: the bundle's names, then the core catalog's.
        ...(own ? { filled: filledLists(c.document, own) } : {}),
      };
    }),
  };
}

/** Which declared panels are present, and where each one is, through the host's own resolution. */
export function recordPanels() {
  return {
    version: 1,
    cases: PANEL_CASES.map((c) => {
      if (c.op === 'active') {
        const present = activePanels(c.shell as never, c.view as never, c.segments, (c.app ?? []) as never);
        return { ...c, present: present.map((p) => ({ id: p.id, ...(p.title ? { title: p.title } : {}) })) };
      }
      const placement = resolvePlacement({
        disposition: c.disposition as never,
        declared: c.declared,
        request: c.request as never,
        viewport: c.viewport,
      });
      return { ...c, placement: encodeValue(placement) };
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  write('expressions.json', recordExpressions());
  write('functions.json', recordFunctions());
  write('paths.json', recordPaths());
  write('query-compile.json', recordQueryCompile());
  write('function-catalogs.json', recordFunctionCatalogs());
  write('style.json', recordStyle());
  write('validate.json', recordValidate());
  write('panels.json', recordPanels());
  write('surface.json', recordSurface());
  write('rdf.json', await recordRdf());
  write('authorship.json', await recordAuthorship());
}
