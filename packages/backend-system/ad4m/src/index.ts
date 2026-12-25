/**
 * The AD4M implementation of WE's backend contract.
 *
 * Everything that knows what a `PerspectiveProxy` is lives here: the query adapter and its
 * capability profile, the ephemeral port, agent identity, SDNA install, and the model registry.
 * Gathered from six files scattered through `app-shell/src/shared/`, where AD4M knowledge sat
 * beside host concerns and was consequently impossible to see the shape of.
 *
 * Dependencies point *inward* — this package is imported by the shell and imports nothing from it.
 * Where that edge previously ran backwards (`installSpaceSdna` reading the host's module registry)
 * the models are now passed in by the caller.
 */

export {
  ad4mCapabilities,
  ad4mRendererEntities,
  createAd4mDataBindings,
  createAd4mQueryAdapter,
  type Ad4mAdapterDeps,
  type Ad4mRendererEntities,
} from './ad4mAdapter';
export { ad4mEphemeralCapabilities, createAd4mEphemeralPort } from './ad4mEphemeralAdapter';
export * from './agentHelpers';
// Compat re-exports — the manifest-entry types now live in the contract, and the model registry
// lives with the model layer (@we/entities); consumers migrate an import at a time.
export type { EntityManifestEntry, EntityManifestProperty } from '@we/backend-shared';
export {
  getEntity,
  getEntityForDataset,
  getEntityPredicates,
  getEntityTargetClass,
  getRegisteredEntityNames,
  type EntityClass,
  registerDynamicEntities,
  registerEntity,
  unregisterEntity,
} from '@we/entities';
export {
  clearMissingMethodListeners,
  type MissingExecutorMethod,
  missingExecutorMethods,
  onMissingMethod,
  recordMissingMethod,
  resetMissingExecutorMethods,
} from './missingMethods';
export { type NeutralManifestResult, toNeutralManifest } from './neutralManifest';
export * from './interpretationHints';
export * from './perspectiveHelpers';
export * from './sdnaEntities';
export {
  buildEntityFromEntry,
  compileManifest,
  type CompileManifestOptions,
  CORE_VOCABULARY,
  manifestToEntries,
  moduleOfModel,
} from './manifestCompiler';
export {
  type Ad4mAgentSessionOptions,
  type Ad4mLifecycleOptions,
  createAd4mAgentSession,
  createAd4mDatasetLifecycle,
} from './lifecycleAdapter';
export { createAd4mModelAdmin } from './modelAdminAdapter';
export { createAd4mHostingAdmin, CUSTODY_BLOCK, explainHostingRefusal } from './hostingAdminAdapter';
export { serverSettingsFrom, serverSettingsWrite } from './hostingServerConfig';
export {
  isAgentKey,
  LEDGER_ADDRESS_HINT,
  LEDGER_CURRENCY,
  LEDGER_UNIT,
  meteredOperations,
  toLedgerEntry,
} from './hostingLedger';
export { type Ad4mRuntimeOptions, createAd4mRuntimeAdmin } from './runtimeAdminAdapter';
export {
  type Ad4mConnectionOptions,
  createAd4mBackendPorts,
  createAd4mProfileDirectory,
  createAd4mSchemaPort,
} from './backendPortsAdapter';
export { type Ad4mHttpConnection, createAd4mLanguageModelPort } from './languageModelPort';
export {
  type Ad4mCustodyCredential,
  type Ad4mCustodyHost,
  type Ad4mCustodyRecord,
  type Ad4mCustodyState,
  type Ad4mServerHost,
  type Ad4mServing,
  readCustody,
} from './identityPort';
export {
  type ConnectRemote,
  type KeySession,
  KeySessionError,
  type KeySessionRemote,
  type KeySessionRole,
  type KeySessionSigner,
  normalizeServerAddress,
  openKeySession,
  tryKeyLogin,
} from './keySession';
export { createAd4mHostPort, type HostPortDeps } from './hostPort';
// The device key's own session on a host: the key signs on this computer's executor, the host checks it.
export {
  executorSigner,
  KEY_SESSION_APP,
  keepRenewed,
  type KeySession as DeviceKeySession,
  type KeySessionAgent,
  type KeySessionApp as DeviceKeySessionApp,
  type KeySigner,
  loginWithDeviceKey,
  originOf,
  RENEW_BEFORE_MS,
  type Renewal,
  type RenewalClock,
  RETRY_MS,
  type SessionSignRequest,
  type SignedKeyStatement,
} from './deviceKeySession';
export { createAd4mPersonPort } from './personPort';
export {
  connectToLocalExecutor,
  createLocalAd4mConnector,
  type LocalExecutorConnection,
  readLocalAgent,
} from './localExecutor';
export { createAd4mTranscriptionPort } from './transcriptionAdapter';
export {
  AD4M_WORKFLOW_CAPABILITIES,
  createAd4mWorkflowPort,
  FLOW_NAMESPACE,
  fromShaclFlow,
  isEditable,
  toShaclFlow,
} from './workflowPort';
export {
  createAd4mInterpretationPort,
  type EmbeddingModelResolver,
  SEMANTIC_DEDUP_THRESHOLD,
  semanticDedupStrategy,
  runtimeSupportsAutoProcessing,
  runtimeSupportsInterpretation,
  transcriptScopeQuery,
} from './interpretationAdapter';
export {
  type Ad4mCapability,
  capabilitiesFromToken,
  createCapabilityCheck,
  holdsOperatorCredential,
} from './capabilities';
export {
  createAd4mCallPort,
  DEFAULT_CALL_CONFIG,
  type CallConfig,
  type CallConfigMode,
  type CallConfigIceServer,
} from './callPort';
