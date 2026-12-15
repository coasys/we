import type { CompareRule } from './compare.mjs';

export interface PolicyVectorCase {
  policy: string;
  request: string;
  who: string;
  expected: Record<string, unknown> | null;
}

export interface PolicyVectors {
  $schema: string;
  family: 'policy';
  version: string;
  spec: { name: string; version: string };
  about: string;
  compare: CompareRule;
  policies: Record<string, unknown>;
  requests: Record<string, Record<string, unknown>>;
  who: Record<string, { person: string | null; member: boolean; roles: string[] }>;
  cases: PolicyVectorCase[];
}

export interface PolicyVectorResult extends PolicyVectorCase {
  actual: unknown;
  difference: string | null;
}

/** The contract an implementation of the judgement meets. */
export type Judge = (policy: unknown, request: unknown, who: unknown) => unknown;

export const POLICY_VECTORS: URL;
export function readPolicyVectors(file?: URL | string): PolicyVectors;
export function runPolicyVectors(vectors: PolicyVectors, judge: Judge): Promise<PolicyVectorResult[]>;
export function recordPolicyVectors(vectors: PolicyVectors, judge: Judge): Promise<PolicyVectors>;
export function printPolicyVectors(vectors: PolicyVectors): string;
