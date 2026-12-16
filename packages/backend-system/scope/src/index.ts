/**
 * @we/backend-scope — WE's backend contract spoken as ad4m-spec signal trees.
 *
 * Every port here is an implementation of `@we/backend-shared`'s `BackendPorts` that communicates
 * with a `Scope` purely through `send(signalTree)` / `on(handle, listener)`: instances are EMIT
 * CREATE/UPDATE/DELETE statements, reads are ASK PATTERN trees + the shared query engine over
 * hydrated tables, schemas are EMIT SHAPE defs read back through DESCRIBE, ephemeral channels are
 * SIGNAL trees, and the lifecycle is the home scope's `ASK /SCOPE` + `CREATE(SCOPE)` / `JOIN` /
 * `LEAVE` vocabulary. There is no AD4M import anywhere in the package: switch the `Scope` the
 * options hand in — `memory-scope`'s or `adapter-ad4m`'s — and the same ports run against either.
 *
 * What the signals cannot say is refused or carried per MAPPING.md — nothing is silently faked.
 */
export { createScopeBackendPorts, createScopeLifecycle, type ScopeBackendOptions } from './lifecycle';
export { compileEntities, type EntityRuntime } from './entities';
export { createScopeSchemaPort, type ShapePayload } from './schemaPort';
export { createScopeEphemeralPort } from './ephemeral';
export { createScopeReferencePort } from './references';
export { scopeQueryAdapter, scopeCapabilities } from './queryAdapter';
export {
  type ScopeDataset,
  type SpecRegistry,
  registerSpecs,
  engineRelations,
  encodeField,
  decodeField,
  patternFor,
  decodeMatch,
  hydrateTables,
  tablesNow,
  createOp,
  updateOp,
  deleteOp,
  emitOps,
  watchDataset,
  commit,
  makeScopeTransactionRunner,
  type StagedWrite,
} from './scopeData';
export { createScopeBackendPortsForAd4mClient, scopeOptionsForAd4mClient, type ScopeAd4mOptions } from './ad4mClient';
export { createScopeWorkflowPort, SCOPE_WORKFLOW_CAPABILITIES } from './workflows';
// Experiment (SEMTREE-VIEW.md): a semtree VIEW compiled to a WE template, and the Moss poll demo.
export { compileSemtreeView, parseViewAsk, type CompiledView } from './semtreeView';
export { POLL_SHAPE, POLL_MANIFEST, POLLS_VIEW, startMossPollGroup } from './pollsDemo';
