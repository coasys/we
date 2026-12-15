import type { CompareRule } from './compare.mjs';

/** One file of the operations set, as parsed: its header and its cases, beside whatever its kind holds. */
export interface OperationsFile {
  $schema: string;
  family: string;
  version: string;
  spec: { name: string; version: string };
  about: string;
  compare: CompareRule;
  cases: readonly object[];
}

export interface EffectGroups {
  default: string;
  width: readonly string[];
  entities: Record<string, string>;
}

export interface Summary {
  entities: Record<string, readonly string[]>;
  categories: Record<string, readonly string[]>;
  bulk?: boolean;
  destructive: boolean;
}

export interface Permission {
  group: string;
  chosen: string[];
  destructive: boolean;
  writes: boolean;
}

/**
 * What an implementation exports: the function each kind of file asks for. The arguments are the
 * file's own JSON; method syntax lets an implementation declare them in its own types.
 */
export interface OperationsImplementation {
  run?(file: unknown, c: unknown): unknown;
  check?(file: unknown, c: unknown): readonly string[] | Promise<readonly string[]>;
  summarise?(operation: unknown, calls: Record<string, unknown>): Summary | Promise<Summary>;
  deriveId?(c: unknown): string | Promise<string>;
  toNQuads?(document: unknown): unknown;
  fromNQuads?(nquads: string[]): unknown;
  effectNQuads?(name: string, operation: unknown, calls: Record<string, unknown>): unknown;
  drawn?(rows: unknown[]): string | null | Promise<string | null>;
}

export type CaseResult =
  | { id: string; expected: unknown; actual: unknown; difference: string | null; skipped?: undefined }
  | { id: string; skipped: string };

export const OPERATIONS_VECTORS: URL;
export const CONTRACT: Record<string, readonly string[]>;
export function operationsFiles(folder?: string): string[];
export function readOperationsFile(path: string | URL): OperationsFile;
export function kindOf(file: { $schema: unknown }): string;
export function permissionOf(summary: Summary, groups: EffectGroups): Permission;
export function runCase(file: OperationsFile, c: object, impl: OperationsImplementation): Promise<CaseResult>;
export function runOperationsFile(file: OperationsFile, impl: OperationsImplementation): Promise<CaseResult[]>;
