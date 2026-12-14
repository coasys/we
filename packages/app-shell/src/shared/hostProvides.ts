/**
 * What this host provides a template, by kind, each id at its version: what a template's
 * `meta.requires` is compared with before it is installed (`requiresProblems`).
 *
 * Contracts, function catalogs and host parts are versioned in `@we/schema-shared`, so another host
 * advertises its own. Modules are this deployment's, at the version each declares (`0.0.0` for one
 * that declares none). Element catalogs: the core catalog at the version its generated document
 * carries, and whatever extension catalogs the caller adds.
 */
import {
  CORE_CATALOG_VERSION,
  FUNCTION_CATALOGS,
  HOST_CONTRACTS,
  HOST_PARTS,
  type HostProvides,
} from '@we/schema-shared';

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
    catalogs: new Map([['core', CORE_CATALOG_VERSION], ...catalogs]),
    // Sign-in is met at every depth: the host's form (`host.signIn.form`), the described steps
    // (`session.signIn`) and the fixed members. Every other contract only at `redraw`.
    depths: new Map([['session', ['whole', 'steps', 'redraw'] as const]]),
  };
}
