import type { CompareRule } from './compare.mjs';

export interface WorkflowVectorStep {
  do: string;
  expect: unknown;
  settles?: boolean;
  [argument: string]: unknown;
}

export interface WorkflowVectorCase {
  id: string;
  note: string;
  dataset: { entity: string; id: string; fields: Record<string, unknown>; relations?: Record<string, string[]> }[];
  steps: WorkflowVectorStep[];
}

export interface WorkflowVectors {
  $schema: string;
  family: string;
  version: string;
  spec: { name: string; version: string };
  about: string;
  compare: CompareRule;
  entities: Record<
    string,
    {
      properties: Record<string, { type: string; required?: boolean; default?: unknown }>;
      relations: Record<string, { target: string; cardinality: 'one' | 'many'; ordered?: boolean }>;
    }
  >;
  definitions: Record<string, unknown>;
  cases: WorkflowVectorCase[];
}

/** A session on one fresh dataset: each step performed as the invoker, answering what it came to. */
export interface WorkflowSession {
  step(step: Record<string, unknown>): unknown;
  close?(): unknown;
}

/** The contract an implementation meets for `workflows.json`. */
export interface WorkflowsImplementation {
  open(file: WorkflowVectors, c: WorkflowVectorCase): WorkflowSession | Promise<WorkflowSession>;
}

/** The header every file of the set carries. */
export interface VectorHeader {
  $schema: string;
  family: string;
  version: string;
  spec: { name: string; version: string };
  about: string;
  compare: CompareRule;
}

export type VoteValue = 'accept' | 'reject' | 'abstain';

export interface ConsensusGrant {
  role: string;
  agent: string;
  revoked?: boolean;
}

export interface ConsensusVectorCase {
  id: string;
  about: string;
  rule: Record<string, unknown>;
  grants: ConsensusGrant[];
  votes: { by: string; value: VoteValue }[];
  holds: boolean;
  movesAt: number | null;
}

export interface ConsensusVectors extends VectorHeader {
  cases: ConsensusVectorCase[];
}

/** The contract for `consensus.json`: whether `rule` holds over each voter's last vote (`votes`), given the grants. */
export type Holds = (
  rule: Record<string, unknown>,
  grants: ConsensusGrant[],
  votes: Record<string, VoteValue>,
) => boolean | Promise<boolean>;

/** What an ask in a completion case came to, in the contract's terms. */
export interface CompletionAnswer {
  outcome: string;
  held?: { by: 'policy' | 'operation'; error?: { class: string; code: string } };
  completed?: unknown;
}

export interface CompletionVectorCase {
  id: string;
  about: string;
  records: { key: string; title: string; mentions?: string[] }[];
  onComplete: { call: string; args?: Record<string, unknown> };
  count: number;
  deny?: string[];
  refusedAtInstall?: boolean;
  asks: (CompletionAnswer & { by: string })[];
  titles?: Record<string, string>;
  state?: string;
}

export interface CompletionVectors extends VectorHeader {
  entities: WorkflowVectors['entities'];
  namespace: string;
  operations: Record<string, unknown>;
  cases: CompletionVectorCase[];
}

/** The contract for `completion.json`. */
export type Complete = (
  file: CompletionVectors,
  c: CompletionVectorCase,
) =>
  | { asks: CompletionAnswer[]; titles: Record<string, string>; state: string | null }
  | { refusedAtInstall: true }
  | Promise<
      { asks: CompletionAnswer[]; titles: Record<string, string>; state: string | null } | { refusedAtInstall: true }
    >;

export interface CaseResult {
  id: string;
  expected: unknown;
  actual: unknown;
  difference: string | null;
}

export interface StepResult {
  index: number;
  do: string;
  expected: unknown;
  actual: unknown;
  difference: string | null;
}

export interface WorkflowCaseResult {
  id: string;
  steps: StepResult[];
  difference: string | null;
}

export const WORKFLOWS_FOLDER: URL;
export const WORKFLOW_VECTORS: URL;
export const CONSENSUS_VECTORS: URL;
export const COMPLETION_VECTORS: URL;
export const CONTRACT: { workflows: 'open'; consensus: 'holds'; completion: 'complete' };
export function workflowsFiles(folder?: string): string[];
export function kindOf(file: { $schema: string }): string;
export const READS: readonly string[];
export function readWorkflowVectors(file?: URL | string): WorkflowVectors;
export function readWorkflowVectors<T>(file: URL | string): T;
export function resolveStep(file: WorkflowVectors, step: WorkflowVectorStep): WorkflowVectorStep;
export function runWorkflowCase(
  file: WorkflowVectors,
  c: WorkflowVectorCase,
  impl: WorkflowsImplementation,
  opts?: { settle?: number },
): Promise<WorkflowCaseResult>;
export function runWorkflowVectors(
  file: WorkflowVectors,
  impl: WorkflowsImplementation,
  opts?: { settle?: number },
): Promise<WorkflowCaseResult[]>;
export function tallyOf(votes: ConsensusVectorCase['votes'], count?: number): Record<string, VoteValue>;
export function consensusOf(c: ConsensusVectorCase, holds: Holds): Promise<{ holds: boolean; movesAt: number | null }>;
export function runConsensusCase(
  file: ConsensusVectors,
  c: ConsensusVectorCase,
  impl: { holds: Holds },
): Promise<CaseResult>;
export function recordConsensusVectors(file: ConsensusVectors, holds: Holds): Promise<ConsensusVectors>;
export function completionExpected(c: CompletionVectorCase): unknown;
export function runCompletionCase(
  file: CompletionVectors,
  c: CompletionVectorCase,
  impl: { complete: Complete },
): Promise<CaseResult>;
export function runWorkflowsFile(
  file: VectorHeader & { cases: unknown[] },
  impl: Partial<WorkflowsImplementation & { holds: Holds; complete: Complete }>,
  opts?: { settle?: number },
): Promise<{ skipped: string } | { results: (CaseResult | WorkflowCaseResult)[] }>;
