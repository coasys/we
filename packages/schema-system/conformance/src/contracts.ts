/**
 * The host-contract vector file: what it holds, and the step from a case to a vector and back.
 *
 * The cases are written in `cases/contracts.ts`; what each produces is recorded on WE's own stores by
 * `tests/record-contracts.test.tsx`, and `tests/contracts.test.tsx` runs every vector from the file
 * again and fails when WE no longer produces what it says.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  ContractCaseInput,
  ContractOutcome,
  ContractWorld,
} from '../../../app-shell/tests/support/contractHost.ts';
import type { ContractCase } from './cases/contracts';

export const CONTRACT_VECTORS_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'vectors', 'contracts.json');

/** One vector: a case's input and what the host produced for it. */
export type ContractVector = ContractCase & ContractOutcome;

export interface ContractVectorFile {
  version: 1;
  /** Each contract the cases test, at the version they were recorded against. */
  contracts: Record<string, string>;
  /** The worlds the cases start from, by name. */
  worlds: Record<string, ContractWorld>;
  /** The record types the worlds hold, with their properties. */
  entities: Record<string, { properties: Record<string, unknown> }>;
  cases: ContractVector[];
}

/** A case and its outcome as the file lists them: the input first, in a fixed order. */
export function contractVectorOf(c: ContractCase, outcome: ContractOutcome): ContractVector {
  const { id, contract, note, world, address, history, setup, peer, observe, backend, action, args } = c;
  return {
    id,
    contract,
    note,
    world,
    address,
    ...(history ? { history } : {}),
    ...(setup ? { setup } : {}),
    ...(peer ? { peer } : {}),
    observe,
    ...(backend ? { backend } : {}),
    ...(action ? { action, args: args ?? [] } : {}),
    ...outcome,
  };
}

/** What a vector asks of a host, without what it recorded. */
export function contractVectorInput(vector: ContractVector): ContractCase {
  const {
    state: _state,
    before: _before,
    during: _during,
    after: _after,
    answer: _answer,
    events: _events,
    ...input
  } = vector as ContractVector & {
    state?: unknown;
    before?: unknown;
    during?: unknown;
    after?: unknown;
    answer?: unknown;
    events?: unknown;
  };
  return input;
}

/** What a vector recorded, without what it asks. */
export function contractVectorOutcome(vector: ContractVector): ContractOutcome {
  const v = vector as Partial<Record<'state' | 'before' | 'during' | 'after' | 'answer' | 'events', unknown>>;
  return (
    'state' in v
      ? { state: v.state }
      : {
          before: v.before,
          ...('during' in v ? { during: v.during } : {}),
          after: v.after,
          ...('answer' in v ? { answer: v.answer } : {}),
          events: v.events,
        }
  ) as ContractOutcome;
}

/** A case as a host runs it, its world looked up by name. */
export function contractRun(c: ContractCase, worlds: Record<string, ContractWorld>): ContractCaseInput {
  const world = worlds[c.world];
  if (!world) throw new Error(`${c.id} starts from a world named "${c.world}", which the file does not hold`);
  return { ...c, world };
}

export function readContractVectors(): ContractVectorFile {
  return JSON.parse(readFileSync(CONTRACT_VECTORS_FILE, 'utf8')) as ContractVectorFile;
}

export type { ContractCaseInput };
