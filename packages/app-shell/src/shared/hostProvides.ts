/**
 * What this host provides a template, by kind, each id at its version: what a template's
 * `meta.requires` is compared with before it is installed (`requiresProblems`).
 *
 * Contracts, function catalogs and host parts are versioned in `@we/schema-shared`, so another host
 * advertises its own. Modules are this deployment's, at the version each declares (`0.0.0` for one
 * that declares none). No element catalog is advertised yet, so a template that lists one is refused
 * until the catalog is published.
 */
import { FUNCTION_CATALOGS, HOST_CONTRACTS, HOST_PARTS, type HostProvides } from '@we/schema-shared';

export interface ProvidedModule {
  id: string;
  version?: string;
}

export function hostProvides(
  modules: readonly ProvidedModule[],
  catalogs: ReadonlyMap<string, string> = new Map(),
): HostProvides {
  return {
    contracts: new Map(HOST_CONTRACTS.map((contract) => [contract.id, contract.version])),
    functions: new Map(FUNCTION_CATALOGS.map((catalog) => [catalog.id, catalog.version])),
    modules: new Map(modules.map((module) => [module.id, module.version ?? '0.0.0'])),
    parts: new Map(Object.entries(HOST_PARTS).map(([id, part]) => [id, part.version])),
    catalogs,
  };
}
