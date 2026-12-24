/**
 * The backend contract.
 *
 * Everything about **getting data in and out, or talking to peers** — and nothing that knows what a
 * `SchemaNode` is. The adapters under `backend-system/` implement these; the shell and the modules
 * consume them.
 *
 * Split out of `@we/schema-shared`, which had accreted five unrelated concerns into 9,000 LOC that
 * every module peer-depended on in full — `@we/module-call` needed four exports and pulled the whole
 * schema engine, indexer and validator to get them.
 *
 * This package imports nothing from the schema side, which is the property worth preserving: ports
 * and query are the base layer, and a backend should never need to know how a template renders.
 */

export type {
  DatasetHandle,
  EntityClass,
  MutationApi,
  DataSource,
  RendererDataBindings,
  RendererStores,
} from './dataSource';
export { RENDERER_BINDING_NAMES } from './dataSource';

export { createInMemoryEphemeralPort, InMemoryBus, inMemoryEphemeralCapabilities, planEphemeral } from './ephemeral';
export type {
  EphemeralCapabilities,
  EphemeralChannel,
  EphemeralScope,
  EphemeralPort,
  EphemeralRequirements,
  EphemeralGap,
  EphemeralPlan,
  PublishResult,
} from './ephemeral';

export {
  applyFocusDepth,
  activitiesOfType,
  callRosters,
  createHeartbeatPresence,
  derivePeers,
  isPresenceFarewell,
  mergeClients,
  peerTone,
  peersInDataset,
  peersMatching,
  sortByPresence,
  DEFAULT_HEARTBEAT_INTERVAL,
  DEFAULT_THRESHOLDS,
} from './presence';
export type {
  Activity,
  Availability,
  Focus,
  FocusDepth,
  HeartbeatOptions,
  Liveness,
  LivenessThresholds,
  MediaSettings,
  Peer,
  PresenceTone,
  PresenceChannel,
  PresenceSource,
  PresenceState,
} from './presence';

export { setTraceSink, trace, tracing } from './trace';
export type { TraceSink } from './trace';

export {
  blockableEntities,
  CONTAINMENT_PREDICATE,
  inCategory,
  interpretableEntities,
  getEntity,
  getProperty,
  getRelation,
  isIriPrefix,
  modelManifestSchema,
  OPERATION_CATEGORIES,
  OPERATION_VERBS,
  operationDefinitionSchema,
  operationsSchema,
  resolvesPolymorphically,
  stepVerb,
  validateManifest,
} from './manifest';
export type {
  CallStep,
  CheckStep,
  CreateStep,
  DeleteInverse,
  DeleteStep,
  FindStep,
  ForEachStep,
  LinkStep,
  OneOfEntry,
  OperationCategory,
  OperationAgreement,
  OperationDefinition,
  OperationExpression,
  OperationParam,
  OperationParamType,
  OperationScope,
  OperationStep,
  OperationValue,
  OperationVerb,
  SetRelationStep,
  UnlinkStep,
  UpdateStep,
  EntityManifest,
  EntitySchema,
  PropertySchema,
  RelationSchema,
  ScalarType,
  Cardinality,
  ManifestError,
} from './manifest';
export {
  allFields,
  bundleNamespace,
  classIri,
  CORE_RECORD_NAMESPACE,
  fieldIri,
  manifestIris,
  moduleNamespace,
  namespaceOf,
  operationIri,
  workflowIri,
} from './recordIris';
export type { IriOptions, ManifestIris } from './recordIris';
export {
  blank,
  canonicalDouble,
  canonicalJson,
  closedOptions,
  iri,
  literal,
  propertyAnnotations,
  propertyDatatype,
  rdfList,
  REC,
  recordIri,
  RECORDS_NAMESPACE,
  recordTriples,
  recordTypeTriples,
  relationAnnotations,
  TERM,
  toNQuads,
  typeAnnotations,
  valueTerm,
} from './recordRdf';
export type { RecordInput, Term, Triple } from './recordRdf';

/**
 * How one record names another that lives in a different dataset — the address a gathered item, an
 * embed and a deep link all hold. Here rather than in an adapter because an address only one
 * backend can write is not an address.
 */
export {
  datasetIdOf,
  datasetKey,
  HERE,
  datasetKindOf,
  formatAgentRef,
  formatRef,
  isPortableRef,
  parseRef,
  sameRef,
} from './recordRef';
export type { DatasetKind, RecordRef } from './recordRef';

/*
  The query language is its own package, `@we/query`, and is imported from there: this package
  re-exports none of it. What stays here needs the contract or zod: the IR's structural schemas,
  validation against a manifest, and the union over model handles.
*/
export { queryIRSchema, filterSchema, validateQueryIR } from './queryIRSchema';
export type { IRError } from './queryIRSchema';
export { validateQueryAgainstManifest } from './queryValidation';
export { unionByFanOut, withIncludesOf } from './queryUnion';
export type { UnionPart } from './queryUnion';
export { resolveRead } from './resolveRead';
export { DEVELOPMENT_BUILD } from './devBuild';
export { createLivePool, frozenInDev, pooledReads } from './livePool';
export type { LivePool, LivePoolOptions, LivePoolTimers, LiveSource } from './livePool';
export { readAcross } from './queryAcross';
export type { AcrossPartSpec, AcrossRead, AcrossResult } from './queryAcross';
export type { ReadSources, ResolvedRead } from './resolveRead';
export type {
  AgentIdentity,
  AgentCredentials,
  AgentSessionPort,
  AgentSessionStatus,
  DatasetChangeHandlers,
  DatasetLifecyclePort,
  DatasetLog,
  DatasetLogLevel,
  DatasetLogLine,
  DatasetRef,
  DatasetStatus,
  DatasetSyncState,
  SharingOption,
} from './lifecycle';
export {
  AgentExistsError,
  BackendUnsupportedError,
  isAgentExists,
  isBackendUnsupported,
  isSessionTimeout,
  parseServerUrl,
  SessionTimeoutError,
} from './lifecycle';
export { manifestEntries } from './manifestEntry';
export type { EntityManifestEntry, EntityManifestProperty } from './manifestEntry';
export { NAME_CANDIDATES, nameFromProperties, namePropertyOf } from './recordName';
export type { NameableProperty } from './recordName';
export { ANONYMOUS_AGENT_NAME, displayName, isProfileEmpty } from './profileTypes';
export type { AgentProfileSummary, PublishProfileFields } from './profileTypes';
export { ModuleSchemasRefused } from './backendPorts';
export type {
  AuthorVerdict,
  BackendPorts,
  BackendPortsContext,
  DataBindingDeps,
  EntityHintState,
  ProfileDirectoryPort,
  RecordUpgrade,
  RecordUpgradePort,
  ReferencePort,
  Referrer,
  SchemaPort,
  SignerPort,
  UploadFile,
} from './backendPorts';
export type {
  AiCapability,
  AiDetectedEndpoint,
  AiDiscoveredModel,
  AiEndpoint,
  AiEndpointDraft,
  AiEndpointHealth,
  AiEndpointKind,
  AiModel,
  AiModelDraft,
  AiModelKind,
  AiModelStatus,
  AiModelStatusEvent,
  AiRecommendedModel,
  AiServerInstallLink,
  AiTask,
  LocalAiGpu,
  LocalAiHardware,
  LocalAiPlan,
  LocalAiPlannedModel,
  LocalAiPlannedRuntime,
  LocalAiPort,
  LocalAiProgress,
  LocalAiRuntimeStatus,
  LocalAiStatus,
  ModelAdminPort,
} from './modelAdmin';
export type {
  AuthorizedApp,
  ConsentRequest,
  ExecutorConfig,
  ExecutorLogFilter,
  ExecutorConfigEntry,
  ExecutorConfigWrite,
  ExecutorRestartRefused,
  InstalledLanguage,
  PeerRecords,
  RuntimeAdminPort,
  UnsupportedCapability,
} from './runtimeAdmin';
export type {
  HostingAdminPort,
  HostingBalance,
  HostingEndpoint,
  HostingHistory,
  HostingJoinResult,
  HostingLedgerEntry,
  HostingLedgerPort,
  HostingMeteredOperation,
  HostingRate,
  HostingServerSettings,
  HostingSnapshot,
  HostingUser,
  HostingModel,
  HostingPayoutConfig,
  HostingPayoutConfigPatch,
  HostingPayoutPhase,
  HostingPayoutPort,
  HostingPayoutRun,
  HostingPayoutStatus,
  HostingProbeOptions,
  HostingRefusal,
  HostingSetupFacts,
  HostingWallet,
} from './hosting';
export type { CreditAccount, CreditAccountReading, CreditRequestResult, CreditsPort } from './credits';
export type {
  CreateOptions,
  IncludeExtras,
  IncludeOf,
  NewRecord,
  ParentRef,
  ParentScope,
  RecordDataKeys,
  RecordInstance,
  EntityStatic,
  PropertyKeysOf,
  RelatedEntity,
  RelationKeysOf,
  TypedIncludeMap,
  TypedIncludeProjection,
  TypedEntityQuery,
  TypedOrder,
  TypedWhere,
  WriteProperties,
} from './recordContract';
export { isRecordExists, RECORD_BASE_FIELDS, RecordExistsError } from './recordContract';
export { JsonValueError, readJsonValue, writtenJsonValue } from './jsonValue';
export type {
  ConversationReply,
  ConversationRequest,
  ConversationTool,
  ConversationToolCall,
  ConversationTurn,
  LanguageModelPort,
  LanguageModelStatus,
} from './languageModel';
export type {
  AgentConversationMessage,
  AgentConversationRef,
  AgentConversationsPort,
  AgentConversationScope,
  AgentConversationSummary,
  AgentPort,
  AgentReplyStatus,
  AgentRunReply,
  AgentRunRequest,
  AgentStep,
  AgentTurn,
} from './agents';
export { AgentUnavailableError } from './agents';
export {
  allowedMoves,
  approvalsFor,
  asksForMore,
  completionOf,
  consensusOf,
  evidenceFor,
  needsConsensus,
  partHolders,
  resolveWho,
  isFinalState,
  isSlotRef,
  itemFor,
  roleHolders,
  SLOT_NAME,
  unwiredSlotOf,
  validateWorkflowDefinition,
} from './workflows';
export type {
  ApprovalsRequirement,
  CompletionCall,
  CompletionHeld,
  CompletionReceipt,
  WorkflowCapabilities,
  WorkflowDefinition,
  EvidenceRequirement,
  WorkflowItem,
  MoveOptions,
  MoveResult,
  OpenedRun,
  OpenOptions,
  OpenResult,
  WorkflowPort,
  Requirement,
  RequirementKind,
  AgentQuery,
  SlotRef,
  WorkflowState,
  Move,
  WorkflowSummary,
  Via,
  WorkflowTransition,
  WorkflowView,
  Proposal,
} from './workflows';
export type { ConsensusRule, HoldersOf, Tally, VoteValue, Who } from './consensus';
export { consensusHolds, isPlainCount, isWho, mapWho, ruleProblems, whosOf } from './consensus';
export {
  AGREED,
  agreementCovered,
  agreementProblems,
  agreementRule,
  agreementWorkflow,
  agreementWorkflowName,
  PROPOSED,
  ruleCovers,
} from './agreement';
export type { CallPort, CallSessionOptions } from './call';
export type { Letter, LetterboxCapabilities, LetterboxPort } from './letterbox';
export {
  executorReason,
  isNewerFormatError,
  MasterKeptError,
  NEWER_FORMAT_PREFIX,
  NO_IDENTITY_CAPABILITIES,
  THIS_COMPUTER_ID,
  UnlinkUncertainError,
} from './identity';
export { SELF_PERSONS } from './persons';
export {
  actionOf,
  allowedBy,
  describeRefusal,
  evaluate,
  isAction,
  BUNDLE_INSTALL,
  BUNDLE_UNINSTALL,
  classOfName,
  flowActionOf,
  GOVERNANCE_CLASSES,
  isFlowAction,
  isGovernanceAction,
  isGovernanceClass,
  isPolicyRefusal,
  needsRecord,
  permissionsFor,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  policyWarnings,
  readPolicy,
  validatePolicy,
  WIRING_EDIT,
} from './policy';
export type {
  ActionRequest,
  Actor,
  ActorFacts,
  Condition,
  FlowVerb,
  Permission,
  Policy,
  PolicyCatalogue,
  Refusal,
  WriteKind,
} from './policy';
export type { ShapeInput, ShapeStore, StoredShape } from './shapes';
export { shapeNamespace } from './shapes';
export type { PersonPort } from './persons';
export type {
  CloudHost,
  CustodyDeviceView,
  DeviceKeyView,
  DeviceNameView,
  DeviceRequestView,
  IdentityCapabilities,
  IdentityChange,
  IdentityChangeOutcome,
  IdentityCustodyView,
  IdentityPort,
  IdentityStatusView,
  KeyLogDevice,
  KeyLogEvent,
  KeyLogFork,
  KeyLogHead,
  KeyLogNewerFormat,
  KeyLogStoreBehind,
  KeyLogView,
  AddServerOutcome,
  ServingDeviceView,
  ServingSessionEnded,
  ServingView,
} from './identity';
export type {
  AdmissionOutcomeView,
  AdmissionRuleView,
  AdmittedMemberView,
  ApprovalRequestView,
  CredentialOfferView,
  CredentialRecordPort,
  CredentialStepView,
  CredentialVerdictView,
  CredentialView,
  GuardianFlowsPort,
  GuardianPort,
  GuardiansView,
  PendingChangeView,
  RecoveryProgressView,
} from './relationships';
export { isNotAdmitted, readHostRefusal } from './host';
export type {
  HostImportView,
  HostInfoView,
  HostInviteCreated,
  HostInviteView,
  HostLeaveView,
  HostPolicyPatch,
  HostPolicyView,
  HostPort,
  HostRefusal,
  HostSignup,
  HostTenantView,
  OperatorHostPort,
  TenantHostPort,
  TenantUsageView,
} from './host';
export type { TranscriptionRecord, TranscriptionPort, TranscriptionSetup, TranscriptionStream } from './transcription';
export type {
  InterpretationPort,
  InterpretationProposal,
  InterpretationRequest,
  InterpretationResult,
  InterpretationScope,
  TranscriptTurn,
  WatchRequest,
} from './interpretation';
export { transcriptLine, TURN_SOURCES, turnsOf } from './transcriptTurns';
export {
  byActivityInterest,
  INTERPRETATION_ACTIVITY_TTL_MS,
  isSettled,
  isStale,
  mergeActivity,
} from './interpretationActivity';
export type { InterpretationActivity, InterpretationLlmExchange, InterpretationPhase } from './interpretationActivity';
export { createInterpretationRelay, INTERPRETATION_ACTIVITY_CHANNEL } from './interpretationRelay';
export type { InterpretationRelay, RelayOptions } from './interpretationRelay';
export { didKeyFromPublicKey, publicKeyFromDidKey } from './didKey';
