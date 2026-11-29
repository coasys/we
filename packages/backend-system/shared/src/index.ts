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
  QueryOptions,
  EntityClass,
  MutationApi,
  DataSource,
  QueryAdapter,
  RendererDataBindings,
  RendererStores,
} from './dataSource';
export { RENDERER_BINDING_NAMES } from './dataSource';
export { combineLiveQueries, createLiveQuery, mapLiveQuery } from './liveQuery';
export type { LiveQuery, Page as LivePage, Snapshot } from './liveQuery';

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
  DeleteStep,
  FindStep,
  ForEachStep,
  LinkStep,
  OneOfEntry,
  OperationCategory,
  OperationDefinition,
  OperationExpression,
  OperationParam,
  OperationParamType,
  OperationScope,
  OperationStep,
  OperationValue,
  OperationVerb,
  SetRelationStep,
  UpdateStep,
  EntityManifest,
  EntitySchema,
  PropertySchema,
  RelationSchema,
  ScalarType,
  Cardinality,
  ManifestError,
} from './manifest';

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

export { queryIRSchema, filterSchema, validateQueryIR } from './queryIR';
export { validateQueryAgainstManifest } from './queryValidation';
export { planQuery } from './queryCapabilities';
export type { AdapterCapabilities, AggregateFn, Disposition, CapabilityGap, QueryPlan } from './queryCapabilities';
export { compileQuery, irToFlatQuery } from './queryCompiler';
export type { FlatQuery, CompileResult } from './queryCompiler';
export { routeQuery } from './queryRouting';
export { combineEntityRows, entityNamesOf, unionByFanOut } from './queryUnion';
export type { EntityRows, UnionPart } from './queryUnion';
export type { QueryDiagnostic, QueryRouting } from './queryRouting';
export { executeQueryIR } from './queryEngine';
export { compareValue, filterMatches, isAbsent, matchesWhere } from './whereMatch';
export { rangeCompare, isRangeOp, RANGE_OPS } from './rangeCompare';
export type { RangeOp } from './rangeCompare';
export type { Row, InMemoryDataset, InMemoryRelation } from './queryEngine';
export type {
  QueryIR,
  Filter,
  Op,
  Scalar,
  SortKey,
  Page,
  IncludeSpec,
  IncludeMap,
  Aggregation,
  Scope,
  IRError,
} from './queryIR';
export type {
  AgentIdentity,
  AgentCredentials,
  AgentSessionPort,
  AgentSessionStatus,
  DatasetChangeHandlers,
  DatasetLifecyclePort,
  DatasetRef,
  SharingOption,
} from './lifecycle';
export { AgentExistsError, isAgentExists, isSessionTimeout, parseServerUrl, SessionTimeoutError } from './lifecycle';
export { manifestEntries } from './manifestEntry';
export type { EntityManifestEntry, EntityManifestProperty } from './manifestEntry';
export { NAME_CANDIDATES, nameFromProperties, namePropertyOf } from './recordName';
export type { NameableProperty } from './recordName';
export { ANONYMOUS_AGENT_NAME, displayName, isProfileEmpty } from './profileTypes';
export type { AgentProfileSummary, PublishProfileFields } from './profileTypes';
export { ModuleSchemasRefused } from './backendPorts';
export type {
  BackendPorts,
  BackendPortsContext,
  DataBindingDeps,
  EntityHintState,
  ProfileDirectoryPort,
  ReferencePort,
  SchemaPort,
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
  ExecutorConfigEntry,
  ExecutorConfigWrite,
  InstalledLanguage,
  PeerRecords,
  RuntimeAdminPort,
  UnsupportedCapability,
} from './runtimeAdmin';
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
export { isRecordExists, RECORD_BASE_FIELDS, RECORD_TYPE_KEY, RecordExistsError, recordTypeOf } from './recordContract';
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
  evidenceFor,
  isFinalState,
  itemFor,
  validateWorkflowDefinition,
} from './workflows';
export type {
  ApprovalsRequirement,
  WorkflowCapabilities,
  WorkflowDefinition,
  EvidenceRequirement,
  WorkflowItem,
  MoveOptions,
  MoveResult,
  WorkflowPort,
  Requirement,
  RequirementKind,
  AgentQuery,
  WorkflowState,
  Move,
  WorkflowSummary,
  Via,
  WorkflowTransition,
  WorkflowView,
  Proposal,
} from './workflows';
export type { CallPort, CallSessionOptions } from './call';
export { NO_IDENTITY_CAPABILITIES, UnlinkUncertainError } from './identity';
export { BOT_ACTIONS, BotGrantConflict, isBotGrantConflict } from './bots';
export type {
  BotAction,
  BotActivityView,
  BotGrantInput,
  BotGrantState,
  BotGrantView,
  BotKeyVerdict,
  BotKeyView,
  BotLogPage,
  BotPort,
  BotView,
  CreatedBotView,
} from './bots';
export { SELF_PERSONS } from './persons';
export {
  actionOf,
  describeRefusal,
  evaluate,
  isAction,
  isPolicyRefusal,
  needsRecord,
  permissionsFor,
  POLICY_EDIT,
  POLICY_FORMAT,
  PolicyRefusal,
  policyWarnings,
  readPolicy,
  validatePolicy,
} from './policy';
export type {
  ActionRequest,
  Actor,
  ActorFacts,
  Condition,
  Permission,
  Policy,
  PolicyCatalogue,
  Refusal,
  WriteKind,
} from './policy';
export type { ShapeInput, ShapeStore, StoredShape } from './shapes';
export type { PersonPort } from './persons';
export type {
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
  KeyLogStoreBehind,
  KeyLogView,
} from './identity';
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
