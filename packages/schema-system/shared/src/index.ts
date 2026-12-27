export type {
  ComponentRegistry,
  RenderProps,
  RendererOutput,
  SchemaNode,
  SchemaProp,
  Subject,
  SubjectType,
  ViewDraws,
  TemplateMeta,
  TemplateThumbnailBox,
  PanelFrame,
  TemplatePanel,
  TemplateSchema,
  TemplateSource,
  RouteParamsBinding,
  LeaveGuard,
  HeldLeaveGuard,
  LeaveGuardsBinding,
  ThemeOverrides,
  ThemeRole,
  RouteSchema,
  TransitionConfig,
  TransitionEffect,
  ExpressionToken,
  InvokeToken,
  IfToken,
  QueryToken,
  QueryDescriptor,
  OperatorToken,
  LocalStateField,
  QueryStateField,
  SetLocalToken,
  TouchToken,
  ResetLocalToken,
  ToggleLocalToken,
  ValidationRule,
  RequiredRule,
  MinLengthRule,
  MaxLengthRule,
  MinRule,
  MaxRule,
  PatternRule,
  MatchRule,
} from './types';

export type {
  ContextData,
  ContextFragment,
  PrimitiveEntry,
  ComponentEntry,
  PropEntry,
  EntityEntry,
  EntityFieldEntry,
  EntityRelationEntry,
  StoreEntry,
  StateMemberMeta,
  TokenCategory,
  PluginCatalog,
  PluginPlacement,
  PluginEntry,
  ModuleCatalogEntry,
  ForeignElementEntry,
  OperationEntry,
} from './contextTypes';

// What a host provides a template beyond records, queries and operations — see `contracts/contracts.ts`.
export {
  HOST_CONTRACTS,
  catalogsNamedBy,
  elementCatalogsNamedBy,
  declaredModules,
  NEUTRAL_NAMESPACES,
  CONTRACT_ELEMENTS,
  CONTRACT_MEMBERS,
  CONTRACT_NAMESPACES,
  contractMemberNamed,
  contractOf,
  mergeNameSources,
  NAME_KINDS,
  recordTypeNeeds,
  recordTypesNamedBy,
  requiredNames,
  unlistedNames,
  withRequiredNames,
  withRequirements,
  keptRequirements,
  WE_APP_CONTRACT_OF,
  WE_APP_CONTRACTS,
  WE_APP_NAMESPACES,
  WE_APP_ROOT,
  weAppContractOf,
  weAppUses,
  LOADING,
  READ_STATUS_PROPERTIES,
  READ_STATUS_SHAPE,
  READ_STATUS_SUFFIX,
  READY,
  statusName,
} from './contracts';
export type {
  NameKind,
  NameSources,
  RecordTypeNeed,
  UnlistedNames,
  RecordTypeSources,
  NamedRecordTypes,
  RequiredNames,
  HostContract,
  NamedCatalogs,
  ContractArg,
  ContractElement,
  ContractEvent,
  ContractFreshness,
  ContractMember,
  WeAppContract,
  WeAppUse,
  ReadState,
  ReadStatus,
} from './contracts';

// The renderer's own `formatJson`, which store code that lays out the same text calls too.
export { formatJson } from './rendererFunctions';
// The rule that turns connections into one tree, which the renderer's `spanningForest()` calls.
export { spanningForest } from './spanningForest';
export type { SpanningForest } from './spanningForest';

// Functions a host lends to expressions, in named, versioned catalogs — see `catalogs/functions.ts`.
export { CATALOG_OF_FUNCTION, FUNCTION_CATALOG_OF, FUNCTION_CATALOGS, renderFunctionCatalogSpec } from './catalogs';
export type { CatalogFunction, CatalogFunctionOption, FunctionCatalog } from './catalogs';

export {
  asBuiltIn,
  asHostChrome,
  buildValidationContext,
  hostNames,
  requiresIssues,
  validateSchema,
  validateSemantic,
  withBundle,
  withEntities,
  withNames,
  withOperations,
  controlShapedBoxes,
} from './semanticValidation';
export type { ValidationContext } from './semanticValidation';
export { validateStructure } from './validators';
export type { ValidationError, ValidationResult } from './validators';
export { NODE_OPERATORS } from './zodSchemas';
export { findMutations, isLengthMutation } from './mutations';
export {
  resolveProp,
  resolveProps,
  pruneUnresolvedWhere,
  scopeIsAnchored,
  resolveQueryProp,
  splitProps,
  deepUnwrap,
  noMemo,
  setLocalWarningSink,
} from './propResolvers';
export type { LocalFieldMeta, LocalMetaMap } from './propResolvers';
export { buildEnvironment, DEFERRED_ARG, isDeferredArg, setExpressionWarningSink } from './propResolvers/expression';
export * from '@we/expressions';
export { hasToken } from './predicates';
export { isTemplateElement, isUndefinedWeElement, refusedProp, TEMPLATE_HTML_ELEMENTS } from './templateElements';
export {
  captureGesture,
  claimGesture,
  CREDIT_MS,
  gestureTrackingInstalled,
  hasGesture,
  installGestureTracking,
  newGestureOwner,
  REFUSED,
  registerGestureOwner,
  runAsOwner,
  runWithGesture,
} from './gesture';
export type { GestureOwner, GestureToken } from './gesture';
// The core catalog as one versioned document — see `catalogs/core.ts`.
export {
  buildCoreCatalog,
  type CatalogChange,
  catalogChange,
  type CatalogElement,
  type CatalogProp,
  type CoreCatalog,
  nextCoreCatalog,
  UndeprecatedRemovalError,
} from './catalogs/core';
export { CORE_CATALOG_VERSION } from './generated/coreCatalog';
export { THEME_PARAMETER_NAMES } from './zodSchemas';
export { TRANSITION_AXES, TRANSITION_DIRECTIONS, TRANSITION_TYPES } from './types';
// A template's own words in more than one language — see `messages.ts`.
export {
  isMessageKey,
  type Message,
  type MessageScope,
  messageKeysCalled,
  type MessageTable,
  messagesProblems,
  PLURAL_FORMS,
  type PluralForm,
  type TemplateMessages,
  translate,
} from './messages';
// How every action ends — see `outcome.ts`.
export { type ActionOutcome, done, fromError, isOutcome, pending, refused, toOutcome } from './outcome';
export {
  type Authorship,
  type AuthorshipCheck,
  AUTHORSHIP_FIELD,
  type AuthorshipDigest,
  type AuthorshipLevel,
  canonicalJson,
  checkAuthorship,
  contentHash,
  contentOf,
  didKeyFromPublicKey,
  newSigner,
  publicKeyFromDidKey,
  signedBytes,
  type Signer,
  signerFromKeyPair,
  signerFromSeed,
  signWork,
} from './authorship';
export {
  CHILD_POSITIONS,
  type ChildPosition,
  type ChildPositionKind,
  childrenOf,
  forEachChild,
  NODE_PROPS,
  nodePropsOf,
  isSchemaChild,
  mapChildren,
  positionName,
  RENDERED_POSITIONS,
  replaceNodeInTree,
} from './treeUtils';
export {
  type CompactOptions,
  compactDefinitions,
  type CompactResult,
  type DefinitionUses,
  definitionHolding,
  definitionsOf,
  expandDefinitions,
  type OutlineEntry,
  outlineOf,
  REF_TYPE,
  type RefProps,
  splitUse,
  unresolvedRef,
  useCountOf,
} from './definitions';
export {
  applyThemeVars,
  clearThemeVars,
  fontFaceProblem,
  type FontFaceSetting,
  type DisplayPreferences,
  basePolarity,
  migrateOverrides,
  parseOverrides,
  readThemeSettings,
  reconcileSurfaces,
  registerNamedThemes,
  role,
  accessibilityShortfalls,
  goesBelowFloors,
  roleVar,
  rolesBelowFloors,
  previewDisplay,
  rangeForPolarity,
  setDisplayPreferences,
  setThemeLive,
  surfacesForPolarity,
  THEME_SCHEMA_VERSION,
  themeParametersToStyle,
  type ThemeSideName,
  themeSides,
  withThemeSide,
} from './themeStyles';
export { validateField } from './validation';
export { type FreeNames, freeNames } from './freeNames';
export {
  collectComponentTypes,
  copyWithNewIds,
  forEachNode,
  ensureNodeIds,
  stripNodeIds,
  findNodeById,
  mergeNode,
  insertChild,
  removeChild,
} from './indexer';
export type { FindNodeResult, PatchError } from './indexer';
export { deriveNodeIds, derivedNodeId, isNodeId, newNodeId, NODE_ID_LENGTH } from './nodeIdentity';
export { type PartFork, partForkChanged, partForkPrint } from './forkPrint';
export { HOST_PART_IDS, HOST_PARTS, type HostPartId, isHostPartId } from './hostPartIds';
export {
  caretRange,
  CONTRACT_DEPTHS,
  type ContractDepth,
  type HostProvides,
  isVersionRange,
  normalizeRequires,
  type NormalizedRequires,
  parseVersion,
  REQUIRE_KEYS,
  type RequireEntry,
  type Requirement,
  requiresProblems,
  satisfies,
  upgradeRequires,
  VERSIONED_REQUIRE_KEYS,
  type VersionedRequireKey,
  withRequirement,
  writesContracts,
  writesRequires,
} from './requiresShape';
export { templateThemeId, templateThemeIds } from './templateTheme';
export { parseRecordViewKey, type RecordViewCandidate, recordRouteBody, recordViewCandidates } from './recordViews';
export {
  ASSET_REF_PREFIX,
  assetFileName,
  assetProblems,
  assetRef,
  assetRefsIn,
  assetTypeOfExtension,
  base64Bytes,
  type BundleAsset,
  type BundleAssets,
  isAssetRef,
  isAssetType,
  MAX_ASSET_BYTES,
  MAX_ASSETS_BYTES,
  replaceAssetRefs,
} from './assets';
export {
  type Bundle,
  type BundleBrand,
  BRAND_WORDS,
  type BrandWords,
  BUNDLE_FORMAT,
  BUNDLE_FORMAT_VERSION,
  BUNDLE_FORMAT_VERSIONS,
  type BundleDisplay,
  bundleFormatVersionFor,
  bundleNameSources,
  bundleNamespace,
  bundleTypeIri,
  type BundleFormatVersion,
  bundlePieceId,
  type BundleProblem,
  type BundleRecordType,
  type BundleSlot,
  type BundleWorkflow,
  type BundleTheme,
  bundleThemes,
  readBundle,
  svgProblem,
} from './bundle';
export {
  EXAMPLE_FORMAT,
  type ExampleEntry,
  type ExampleLabels,
  type ExampleScreen,
  type ExampleSummary,
  summariseExample,
} from './example';
export { sampleDate, withSampleDates } from './sampleDates';
export {
  readTemplate,
  sameTemplateContent,
  TEMPLATE_SCHEMA_VERSION,
  TEMPLATE_SCHEMA_VERSIONS,
  templateVersionProblem,
} from './templateFormat';
export { isRelativePath, type LinkRoute, type PathBase, resolveHref, resolvePath } from './navigationPaths';
export {
  decodeLocalParam,
  encodeLocalParam,
  localParamText,
  localPersistKey,
  localPersistScope,
  localSyncSpec,
  type LocalSyncSpec,
  localWriteMirror,
  type LocalWriteMirror,
  resolveLocalInitial,
} from './localStateSync';
export { isTemplatePage } from './routeMatching';
export { type SpaceGate, spaceGateFor, type SpaceGateInput } from './spaceGate';
export {
  applyStarterRecords,
  defaultSpaceStarter,
  linkSpaceRelations,
  type RelationWrites,
  ROOT_REF,
  SPACE_COLLECTION_KIND,
  SPACE_REF,
  type SpaceStarter,
  type SpaceStarterRecord,
  splitStarter,
  STARTER_KEYS,
  type StarterContext,
  type StarterAdditions,
  starterMissingFrom,
  starterProblems,
  starterRecordKey,
  starterSettings,
  type StarterTarget,
  type StarterVocabulary,
  type StarterWriter,
  unreferencedIds,
} from './spaceStarter';
export {
  expandViewRoutes,
  hasViewsMarker,
  SPACE_ROUTE_DEPTH,
  SPACE_ROUTE_PATH,
  EDIT_SURFACE_ATTR,
  OWNER_ATTR,
  OWNER_NAME_ATTR,
  PART_ATTR,
  PART_NODE_ATTR,
  VIEW_BOUNDARY_ATTR,
  VIEW_BOUNDARY_NAME_ATTR,
  VIEWS_MARKER,
} from './viewRoutes';
export type { ResolvedView, ViewGate } from './viewRoutes';
/*
  Surface vocabulary, re-exported from the design system.

  The renderer mounts `$surface`, but what a surface *is* — the container name, the marker
  attributes, the variable the tier lands in — belongs to the design system, which is also what
  generates the `@container` rules that decide the tier. Re-exported here so `@we/schema-solid`
  reaches them through the package it already depends on, rather than growing an edge into the
  design system to agree with it about four string literals.
*/
export {
  readTier,
  SURFACE_ATTR,
  SURFACE_TIER_ATTR,
  surfaceStyles,
  buildLayoutStyles,
  TIER_VAR,
  tierSentinelStyles,
} from '@we/design-utils';
export { getComponentMeta } from './componentMeta';
export { contextData } from './generated/contextData';
export type { ComponentMeta, PropMeta, PropLayer } from './componentMeta';
export { findNodeChain, findScopeRef, getScopeAtNode, inferRefKind, scopeRefToToken } from './scope';
export type { ScopeGroup, ScopeOptions, ScopeRef, ScopeRefKind, ScopeValueType } from './scope';
export {
  classifyContent,
  contentAsText,
  emptyComparison,
  isBlankComparison,
  isUnaryOperator,
  MAX_CONDITION_DEPTH,
  parseCondition,
  parseValue,
  parseValueIf,
  serializeCondition,
  serializeValue,
  serializeValueIf,
  UNARY_OPERATORS,
} from './conditionModel';
export type {
  ComparisonOperator,
  ConditionComparison,
  ConditionExpr,
  ConditionGroup,
  ConditionOperand,
  ContentShape,
  FormStateToken,
  ValueIf,
} from './conditionModel';

// Reduced motion, as the renderer's timers ask it — the system's preference or the person's.
export { motionIsReduced } from '@we/tokens';
// What in a theme would do nothing once written — the theme schema refuses a theme that has any.
export { type ThemeNames, themeNames, type ThemeProblem, themeProblems } from '@we/themes/themeProblems';
export {
  collectViewSlots,
  describeDraws,
  drawsOf,
  expandViewSlots,
  type ExpandViewSlotsOptions,
  fitOf,
  refusedChoice,
  slotCandidates,
  slotOfViewId,
  slotOwnViews,
  slotParam,
  type SlotView,
  slotViewId,
  slotViewStarter,
  VIEW_SLOT,
  viewBody,
  type ViewSlotInfo,
  type ViewSlotProps,
} from './viewSlots';
export { familiesAt, type FamilyFit, familyFits, familyHint } from './familyFit';
