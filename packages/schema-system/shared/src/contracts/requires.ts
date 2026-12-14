import { type Expr, isExpressionToken, parseExpression, referencedPaths, walkExpr } from '@we/expressions';

import { CATALOG_OF_FUNCTION } from '../catalogs/functions';
import { normalizeRequires } from '../requiresShape';
import { forEachChild } from '../treeUtils';
import type { SchemaNode } from '../types';
import { CONTRACT_ELEMENTS, CONTRACT_NAMESPACES } from './lookup';
import { WE_APP_NAMESPACES, WE_APP_ROOT } from './weApp';

/**
 * The contracts, function catalogs and modules a template names, each with the first name that
 * reached it — what `meta.requires` is checked against.
 *
 * A contract is named by writing a member under its namespace (`viewState.openPanel` names
 * `view-state`), or by placing an element the contract brings (`CredentialField` names `session`). A function catalog is named by calling one of its functions, as `f(…)` or `x.f(…)`;
 * a core function or a renderer's own names nothing. A module is named by its store
 * (`modules.call.inCall`), a part of its (`{ type: '$part', props: { id: 'call.controls' } }`), a
 * panel placing it (`meta.panels` with `module`) or a call of a function it lends. The walk reads the
 * same places `weAppUses` does: expressions, `$invoke` and a query's dataset.
 */
export interface NamedCatalogs {
  /** By contract id, the first member named under its namespace. */
  contracts: Map<string, string>;
  /** By function catalog id, the first call of one of its functions. */
  functions: Map<string, string>;
  /** By module id, the first name that reached it. */
  modules: Map<string, string>;
}

/**
 * @param moduleFunctions The functions modules lend, by name, to the id of the module lending each.
 *   Without it a call of a module's function names nothing, as for a name nobody lends.
 */
export function catalogsNamedBy(schema: unknown, moduleFunctions?: ReadonlyMap<string, string>): NamedCatalogs {
  const contracts = new Map<string, string>();
  const functions = new Map<string, string>();
  const modules = new Map<string, string>();
  const call = (callee: string) => {
    const catalog = CATALOG_OF_FUNCTION.get(callee);
    if (catalog) {
      if (!functions.has(catalog.id)) functions.set(catalog.id, `${callee}()`);
      return;
    }
    const module = moduleFunctions?.get(callee);
    if (module && !modules.has(module)) modules.set(module, `${callee}()`);
  };
  const note = (path: string) => {
    const [root, first] = path.split('.');
    if (!root || !first) return;
    if (root === 'modules') {
      if (!modules.has(first)) modules.set(first, path);
      return;
    }
    // WE's own app contracts, one segment deeper: `weApp.<area>.<member>` names `we://app/<area>`.
    const weApp = root === WE_APP_ROOT ? WE_APP_NAMESPACES.get(`${root}.${first}`) : undefined;
    if (weApp) {
      if (!contracts.has(weApp.id)) contracts.set(weApp.id, path.split('.').slice(0, 3).join('.'));
      return;
    }
    const contract = CONTRACT_NAMESPACES.get(root);
    if (contract && !contracts.has(contract.id)) contracts.set(contract.id, `${root}.${first}`);
  };

  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const entry of value) walk(entry);
      return;
    }
    if (!value || typeof value !== 'object') return;
    const node = value as Record<string, unknown>;
    if (typeof node.$invoke === 'string') note(node.$invoke);
    if (isExpressionToken(node)) {
      try {
        const ast = parseExpression(node.$);
        for (const { root, path } of referencedPaths(ast)) {
          if (path.length > 0) note([root, ...path].join('.'));
        }
        walkExpr(ast, (expr: Expr) => {
          if (expr.kind === 'call') call(expr.callee);
        });
      } catch {
        // A syntax error is reported by the expression check.
      }
    }
    if (typeof node.entity === 'string' && typeof node.dataset === 'string') note(node.dataset);
    const brought = typeof node.type === 'string' ? CONTRACT_ELEMENTS.get(node.type) : undefined;
    if (brought && !contracts.has(brought.contract.id))
      contracts.set(brought.contract.id, `the ${brought.element.type} element`);
    if (node.type === '$part') {
      const id = (node.props as { id?: unknown } | undefined)?.id;
      // A host part (`host.sidebar`) is the host's own, never a module's.
      if (typeof id === 'string' && id.includes('.') && !id.startsWith('host.')) {
        const module = id.slice(0, id.indexOf('.'));
        if (!modules.has(module)) modules.set(module, `$part ${id}`);
      }
    }
    for (const entry of Object.values(node)) walk(entry);
  };
  walk(schema);

  const panels = (schema as { meta?: { panels?: unknown } } | null)?.meta?.panels;
  if (Array.isArray(panels))
    for (const panel of panels) {
      const module = (panel as { module?: unknown } | null)?.module;
      // `shell` is the host's own panel (the space's settings), named as a module is but not one.
      if (typeof module === 'string' && module !== 'shell' && !modules.has(module))
        modules.set(module, `the panel ${module}`);
    }

  return { contracts, functions, modules };
}

/**
 * The modules a template declares in `meta.requires`, split by what each list promises.
 *
 * `required` is `modules`: the template cannot work without them, so an install where one is absent
 * is refused and the module cannot be turned off while the template is on screen. `optional` is
 * `optionalModules`, less any also in `modules`: named, and done without where absent. A host that
 * judges an install or a switch reads `required` and nothing else.
 */
export function declaredModules(schema: unknown): { required: string[]; optional: string[] } {
  // Either format: a list of ids (1) or a map keyed by id (2). See `requiresShape.ts`.
  const { modules, optionalModules } = normalizeRequires(schema);
  const required = [...modules.keys()];
  const optional = [...optionalModules.keys()].filter((id) => !required.includes(id));
  return { required, optional };
}

/**
 * The element catalogs a template names, each with the first node that names it: `core` for a `we-`
 * element or a component, and an extension catalog for any other custom element, named by its
 * author's prefix (`sl-button` names `sl`). An element a contract brings names that contract instead. Native elements are the format's own, and `$`-types are
 * blocks, so neither names a catalog.
 */
export function elementCatalogsNamedBy(schema: unknown): Map<string, string> {
  const named = new Map<string, string>();
  // Node positions only, so a `type` inside a prop's value (an input's `datetime-local`, a gesture's
  // `drag-node`) is not read as an element.
  const visit = (node: SchemaNode): void => {
    const type = node.type;
    // An element a contract brings names the contract (`catalogsNamedBy`), not a catalog.
    if (typeof type === 'string' && !type.startsWith('$') && !CONTRACT_ELEMENTS.has(type)) {
      const catalog =
        type.startsWith('we-') || /^[A-Z]/.test(type) ? 'core' : type.includes('-') ? type.split('-')[0] : null;
      if (catalog && !named.has(catalog)) named.set(catalog, type);
    }
    forEachChild(node, visit);
  };
  if (schema && typeof schema === 'object' && !Array.isArray(schema)) visit(schema);
  return named;
}
