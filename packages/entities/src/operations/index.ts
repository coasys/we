/**
 * Declared operations: compound writes as data, run by one runner over the record contract.
 *
 * The format is the manifest's (`operations` in `@we/backend-shared`); this is what reads it — the
 * static checks, the effect summary, the registry the host fills by namespace, and the runner.
 */
export {
  isOperationError,
  OperationError,
  type OperationErrorClass,
  type OperationErrorInit,
  type PreconditionErrorCode,
  type StaticErrorCode,
} from './errors';
export {
  describeEffects,
  describeOperation,
  operationCatalog,
  type OperationCatalogEntry,
  operationWrites,
} from './catalog';
export { type EffectOptions, effectSummary, type OperationEffects, type OperationEffectVerb } from './effects';
export { callSegment, deriveIdentityId, deriveRecordId, domainSegment, identityText, keySegment } from './ids';
export { identityIdOf, settledIdentityDomain } from './identity';
export {
  categoryMembers,
  getOperation,
  identityOf,
  listNamespaces,
  listOperations,
  operationsVersion,
  registeredEntities,
  registeredOperations,
  registerOperations,
  unregisterOperations,
} from './registry';
export {
  coalesceInverse,
  type EntitiesInView,
  type GuardedWrite,
  INVERSE_FIELD_BUDGET,
  type Inverse,
  type InverseGroup,
  inverseValue,
  notLeafReason,
  sameInverseValue,
} from './inverse';
export { revertInverse, type RevertOptions, type RevertResult } from './revert';
export {
  checkArgs,
  COMPLETION_NAMES,
  epochMillis,
  type RunCompletion,
  type OperationView,
  runOperation,
  type RunOperationOptions,
  type RunWithInverse,
  serialKey,
} from './run';
export {
  onSpeculationMiss,
  type Speculation,
  type SpeculationMiss,
  type SpeculationOptions,
  speculateOperation,
  speculateRevert,
} from './speculate';
export {
  callsOf,
  completionProblems,
  type OperationIssue,
  splitName,
  validateOperations,
  type ValidateOperationsOptions,
} from './validate';
export { PROTECTED_ENTITIES } from './values';
export {
  type AgreementAnswer,
  type AgreementInvocation,
  answerOf,
  invokeWithAgreement,
  needsAgreement,
} from './agreement';
