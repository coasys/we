/**
 * The conformance surface: load committed vectors, or re-record them in memory for comparison.
 *
 * `loadVectors` reads the committed JSON files — the same files a renderer in another
 * language reads (docs/spec/template/conformance.md has the format). `recordAll` re-derives them from the live implementation, which
 * is what `tests/vectors.test.ts` compares against: a committed vector that drifted from the code
 * fails there with the case id.
 *
 * `navigation.json`, `render.json` and `safety.json` are the exceptions (and `rdf.json`, whose JSON-LD
 * processor is asynchronous, compared in `tests/rdf.test.ts`): their cases mount real Solid on jsdom (a
 * RouteStore over jsdom's history; the renderer itself), so in-memory recording only exists inside
 * the `solid` vitest project — `tests/navigation.test.tsx` and `tests/render.test.tsx` compare, and
 * the `tests/record-*.test.tsx` pair write.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  recordExpressions,
  recordFunctionCatalogs,
  recordFunctions,
  recordPanels,
  recordPaths,
  recordQueryCompile,
  recordStyle,
  recordValidate,
} from './record';
import { recordSurface } from './surface';

export const VECTOR_FILES = [
  'expressions.json',
  'functions.json',
  'paths.json',
  'query-compile.json',
  'function-catalogs.json',
  'style.json',
  'validate.json',
  'panels.json',
  'navigation.json',
  'render.json',
  'safety.json',
  'rdf.json',
  'surface.json',
  'authorship.json',
] as const;

export const TOKEN_THEMES = ['light', 'dark', 'black', 'retro', 'cyberpunk', 'glow'] as const;

export type VectorFile = (typeof VECTOR_FILES)[number];
export type TokenTheme = (typeof TOKEN_THEMES)[number];

export interface Vectors {
  expressions: unknown;
  functions: unknown;
  paths: unknown;
  'query-compile': unknown;
  'function-catalogs': unknown;
  style: unknown;
  validate: unknown;
  panels: unknown;
  navigation: unknown;
  render: unknown;
  safety: unknown;
  rdf: unknown;
  surface: unknown;
}

/** Read one committed vector file (or a token table) relative to the vectors directory. */
export function loadVectorFile(vectorsDir: string, name: string): unknown {
  return JSON.parse(readFileSync(join(vectorsDir, name), 'utf8'));
}

export function loadTokenTable(vectorsDir: string, theme: TokenTheme): { theme: string; vars: Record<string, string> } {
  return loadVectorFile(vectorsDir, join('tokens', `${theme}.json`)) as { theme: string; vars: Record<string, string> };
}

/** Everything except navigation, render, safety and rdf — see the module note for why. */
export function recordAll(): Omit<Vectors, 'navigation' | 'render' | 'safety' | 'rdf'> {
  return {
    expressions: recordExpressions(),
    functions: recordFunctions(),
    paths: recordPaths(),
    'query-compile': recordQueryCompile(),
    'function-catalogs': recordFunctionCatalogs(),
    style: recordStyle(),
    validate: recordValidate(),
    panels: recordPanels(),
    surface: recordSurface(),
  };
}

export { EXPRESSION_CASES, EXPRESSION_ENVS } from './cases/expressions';
export { FUNCTION_CASES } from './cases/functions';
export { FUNCTION_CATALOG_CASES, type FunctionCatalogCase } from './cases/functionCatalogs';
export { NAVIGATION_CASES, type NavigationScriptCase } from './cases/navigation';
export { PATH_CASES } from './cases/paths';
export { PANEL_CASES, type PanelCase } from './cases/panels';
export { RENDER_CASES, type RenderCase, type RenderStep } from './cases/render';
export { SAFETY_CASES } from './cases/safety';
export { VALIDATE_CASES, type ValidateCase } from './cases/validate';
export { QUERY_CASES } from './cases/queryCompile';
export { STYLE_CASES, THEME_NAMES } from './cases/style';
export { decodeValue, encodeValue, type EncodedValue } from './encode';
export { envFor } from './evalEnv';
export { fromNQuads, recordRdf, TEMPLATE_CONTEXT_PATH, toNQuads } from './rdf';
export { RDF_CASES } from './cases/rdf';
export { resolveStyleCase, substituteVars, type TokenTable } from './styleResolve';
export { recordStyle } from './record';
export { recordSurface, type SurfaceFile, type SurfaceMember } from './surface';
